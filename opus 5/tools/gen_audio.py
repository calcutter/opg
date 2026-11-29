#!/usr/bin/env python3
"""OPG audio generator -- synthesises every SFX and both music tracks from scratch.

    python3 tools/gen_audio.py            # everything
    python3 tools/gen_audio.py emerge ... # only the named keys

Output (driven entirely by the `audio` block of src/assets.manifest.json):

  public/assets/audio/<sfx>.wav    44100 Hz, mono, 16-bit PCM, peak ~-3 dBFS
  public/assets/audio/<music>.m4a  AAC   stereo 44100 Hz  (Safari / WKWebView)
  public/assets/audio/<music>.ogg  Vorbis stereo 44100 Hz  (everything else)

Everything is deterministic: every random source is a seeded numpy Generator keyed
off the asset name, so re-running produces byte-identical files.

Layout
  1. core helpers (time, rng, osc, noise)
  2. envelopes
  3. filters (time-domain SVF for sweeps, circular FFT filters for loops)
  4. non-linear fx, reverb, delay, chorus
  5. mixing + file writers
  6. building blocks (transients, thumps, metal, growl boxes, grains)
  7. SFX recipes
  8. music (grid, note tables, instruments, arrangement)
  9. main
"""

from __future__ import annotations

import json
import math
import os
import subprocess
import sys
import tempfile
import wave
import zlib

import numpy as np

SR = 44100
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MANIFEST = json.load(open(os.path.join(ROOT, "src", "assets.manifest.json")))
OUT = os.path.join(ROOT, "public", "assets", "audio")

MUSIC_BITRATE = "144k"
BPM = 84.0
SPB = SR * 60.0 / BPM          # 31500 samples per beat -- exact, so bars are integral
SPBAR = SPB * 4                # 126000 samples per 4/4 bar


# ---------------------------------------------------------------------------
# 1. core
# ---------------------------------------------------------------------------

def ns(dur: float) -> int:
    """Samples in `dur` seconds."""
    return max(1, int(round(dur * SR)))


def tt(dur: float) -> np.ndarray:
    return np.arange(ns(dur), dtype=np.float64) / SR


def rng(name: str) -> np.random.Generator:
    """Deterministic generator seeded by a string."""
    return np.random.default_rng(zlib.crc32(name.encode()) & 0xFFFFFFFF)


def ramp(dur: float, a: float, b: float, curve: float = 1.0) -> np.ndarray:
    """a -> b over dur; curve > 1 holds near a, curve < 1 snaps toward b."""
    x = np.linspace(0.0, 1.0, ns(dur))
    return a + (b - a) * x ** curve


def expramp(dur: float, a: float, b: float, tau: float) -> np.ndarray:
    """Exponential glide a -> b with time constant tau (good for pitch drops)."""
    k = np.exp(-tt(dur) / max(tau, 1e-5))
    return b + (a - b) * k


def _phase(freq, dur: float, ph0: float = 0.0) -> np.ndarray:
    n = ns(dur)
    f = np.full(n, float(freq)) if np.isscalar(freq) else np.asarray(freq, float)[:n]
    if len(f) < n:
        f = np.pad(f, (0, n - len(f)), mode="edge")
    return ph0 + np.cumsum(f) / SR


def sine(freq, dur: float, ph0: float = 0.0) -> np.ndarray:
    return np.sin(2 * np.pi * _phase(freq, dur, ph0))


def tri(freq, dur: float, ph0: float = 0.0) -> np.ndarray:
    p = _phase(freq, dur, ph0) % 1.0
    return 4 * np.abs(p - 0.5) - 1.0


def _nharm(freq, cap: int) -> int:
    f = float(freq) if np.isscalar(freq) else float(np.max(np.abs(freq)))
    return int(np.clip(int((SR * 0.45) / max(f, 1.0)), 1, cap))


def saw(freq, dur: float, ph0: float = 0.0, cap: int = 48) -> np.ndarray:
    """Band-limited saw (additive, so no aliasing even on fast sweeps)."""
    p = _phase(freq, dur, ph0)
    out = np.zeros(len(p))
    for k in range(1, _nharm(freq, cap) + 1):
        out += np.sin(2 * np.pi * k * p) / k
    return out * (2.0 / np.pi)


def square(freq, dur: float, ph0: float = 0.0, cap: int = 48) -> np.ndarray:
    p = _phase(freq, dur, ph0)
    out = np.zeros(len(p))
    for k in range(1, _nharm(freq, cap) + 1, 2):
        out += np.sin(2 * np.pi * k * p) / k
    return out * (4.0 / np.pi)


def pulse_train(freq, dur: float, width: float = 0.06, jitter: float = 0.0,
                r: np.random.Generator | None = None) -> np.ndarray:
    """Glottal-ish excitation: narrow raised-cosine pulses. Great growl source."""
    p = _phase(freq, dur, 0.0)
    frac = p % 1.0
    if jitter > 0 and r is not None:
        frac = (frac + r.normal(0, jitter, len(frac))) % 1.0
    out = np.where(frac < width, 0.5 - 0.5 * np.cos(2 * np.pi * frac / width), 0.0)
    return out - out.mean()


def noise(dur: float, r: np.random.Generator) -> np.ndarray:
    return r.normal(0.0, 1.0, ns(dur))


def tilt_noise(dur: float, r: np.random.Generator, slope: float = -1.0) -> np.ndarray:
    """Spectrally tilted noise: slope -1 = pink, -2 = brown, +1 = blue."""
    n = ns(dur)
    X = np.fft.rfft(r.normal(0, 1, n))
    f = np.fft.rfftfreq(n, 1 / SR)
    g = np.ones_like(f)
    g[1:] = (f[1:] / 1000.0) ** (slope / 2.0)
    g[0] = 0.0
    return np.fft.irfft(X * g, n)


def quantize_freq(f: float, dur: float) -> float:
    """Snap f so it completes a whole number of cycles in dur (for tiled drones)."""
    cyc = max(1.0, round(f * dur))
    return cyc / dur


# ---------------------------------------------------------------------------
# 2. envelopes
# ---------------------------------------------------------------------------

def seg(dur: float, points) -> np.ndarray:
    """Piecewise-linear envelope from (time, value) pairs."""
    t = tt(dur)
    xs = np.array([p[0] for p in points], float)
    ys = np.array([p[1] for p in points], float)
    return np.interp(t, xs, ys)


def ad(dur: float, atk: float, tau: float, shape: float = 1.0) -> np.ndarray:
    """Attack then exponential decay -- the workhorse percussive envelope."""
    t = tt(dur)
    a = np.clip(t / max(atk, 1e-5), 0, 1) ** shape
    return a * np.exp(-np.maximum(t - atk, 0) / max(tau, 1e-5))


def adsr(dur: float, atk: float, dec: float, sus: float, rel: float,
         level: float = 0.75) -> np.ndarray:
    t = tt(dur)
    env = np.zeros_like(t)
    rel_start = max(atk + dec + sus, dur - rel)
    m = t < atk
    env[m] = t[m] / max(atk, 1e-6)
    m = (t >= atk) & (t < atk + dec)
    env[m] = 1.0 + (level - 1.0) * (t[m] - atk) / max(dec, 1e-6)
    m = (t >= atk + dec) & (t < rel_start)
    env[m] = level
    m = t >= rel_start
    env[m] = level * np.clip(1.0 - (t[m] - rel_start) / max(dur - rel_start, 1e-6), 0, 1) ** 1.6
    return env


def swell(dur: float, peak: float = 0.5, power: float = 2.0) -> np.ndarray:
    """Smooth rise-and-fall; peak is the normalised position of the maximum."""
    x = np.linspace(0, 1, ns(dur))
    up = np.clip(x / max(peak, 1e-4), 0, 1)
    dn = np.clip((1 - x) / max(1 - peak, 1e-4), 0, 1)
    return (np.sin(np.pi * 0.5 * up) ** power) * (np.sin(np.pi * 0.5 * dn) ** (power * 0.8))


def lfo(dur: float, rate: float, depth: float = 1.0, ph: float = 0.0,
        loopdur: float | None = None) -> np.ndarray:
    """Unipolar 0..depth LFO. With loopdur the rate is snapped so it is periodic."""
    if loopdur:
        rate = quantize_freq(rate, loopdur)
    return depth * (0.5 + 0.5 * np.sin(2 * np.pi * (rate * tt(dur) + ph)))


# ---------------------------------------------------------------------------
# 3. filters
# ---------------------------------------------------------------------------

def _as_arr(v, n):
    if np.isscalar(v):
        return np.full(n, float(v))
    a = np.asarray(v, float)
    return a[:n] if len(a) >= n else np.pad(a, (0, n - len(a)), mode="edge")


def svf(x: np.ndarray, cutoff, q: float = 0.707, mode: str = "lp") -> np.ndarray:
    """Zavalishin TPT state-variable filter. cutoff may be an array (sweepable).

    Time-domain, so it is used on short buffers (SFX, single music notes).
    """
    n = len(x)
    fc = np.clip(_as_arr(cutoff, n), 12.0, SR * 0.47)
    g = np.tan(np.pi * fc / SR)
    k = 1.0 / max(q, 0.05)
    a1 = 1.0 / (1.0 + g * (g + k))
    a2 = g * a1
    a3 = g * a2
    out = np.empty(n)
    ic1 = ic2 = 0.0
    if mode == "lp":
        for i in range(n):
            v3 = x[i] - ic2
            v1 = a1[i] * ic1 + a2[i] * v3
            v2 = ic2 + a2[i] * ic1 + a3[i] * v3
            ic1 = 2 * v1 - ic1
            ic2 = 2 * v2 - ic2
            out[i] = v2
    elif mode == "hp":
        for i in range(n):
            v3 = x[i] - ic2
            v1 = a1[i] * ic1 + a2[i] * v3
            v2 = ic2 + a2[i] * ic1 + a3[i] * v3
            ic1 = 2 * v1 - ic1
            ic2 = 2 * v2 - ic2
            out[i] = x[i] - k * v1 - v2
    else:  # bp
        for i in range(n):
            v3 = x[i] - ic2
            v1 = a1[i] * ic1 + a2[i] * v3
            v2 = ic2 + a2[i] * ic1 + a3[i] * v3
            ic1 = 2 * v1 - ic1
            ic2 = 2 * v2 - ic2
            out[i] = v1
    return out


def lp(x, fc, q=0.707):
    return svf(x, fc, q, "lp")


def hp(x, fc, q=0.707):
    return svf(x, fc, q, "hp")


def bp(x, fc, q=2.0):
    return svf(x, fc, q, "bp")


def reson(x, fc, q=8.0, gain=1.0):
    """Resonant peak -- bandpass scaled so it reads as a struck resonance."""
    return gain * bp(x, fc, q)


def fft_filter(x: np.ndarray, kind: str, fc: float, order: int = 2,
               q: float = 1.0) -> np.ndarray:
    """Zero-phase circular filter. Circular == loop-safe, and it is fast on
    multi-million-sample buffers where the SVF loop would crawl."""
    n = len(x)
    X = np.fft.rfft(x)
    f = np.fft.rfftfreq(n, 1 / SR)
    r = f / max(fc, 1e-6)
    with np.errstate(divide="ignore", invalid="ignore"):
        if kind == "lp":
            H = 1.0 / np.sqrt(1.0 + r ** (2 * order))
        elif kind == "hp":
            H = np.where(r > 0, r ** order / np.sqrt(1.0 + r ** (2 * order)), 0.0)
        elif kind == "bp":
            wide = np.where(r > 0, r / np.sqrt(1.0 + r ** 2), 0.0)
            H = (wide ** order) / np.sqrt(1.0 + r ** (2 * order)) * (1.0 + q)
        elif kind == "tilt":
            H = np.where(r > 0, r ** (-order / 2.0), 0.0)
        else:
            raise ValueError(kind)
    H = np.nan_to_num(H)
    return np.fft.irfft(X * H, n)


def dcblock(x: np.ndarray) -> np.ndarray:
    """Remove DC and infrasonics without touching the loop seam (circular)."""
    return fft_filter(x - x.mean(), "hp", 22.0, order=2)


# ---------------------------------------------------------------------------
# 4. non-linear fx, reverb, delay, chorus
# ---------------------------------------------------------------------------

def softclip(x: np.ndarray, drive: float = 1.0) -> np.ndarray:
    return np.tanh(x * drive) / math.tanh(max(drive, 1e-3)) if drive > 0 else x


def shape(x: np.ndarray, amount: float = 0.5) -> np.ndarray:
    """Asymmetric waveshaper -- adds the even harmonics that read as 'gritty'."""
    y = np.tanh(x * (1 + 4 * amount)) + amount * 0.35 * np.tanh(x * 2.0) ** 2
    return y / (1.0 + amount * 0.35)


def bitcrush(x: np.ndarray, bits: int = 6, hold: int = 1) -> np.ndarray:
    if hold > 1:
        n = len(x)
        idx = (np.arange(n) // hold) * hold
        x = x[idx]
    lv = 2 ** (bits - 1)
    return np.round(x * lv) / lv


def _ir(dur: float, tau: float, r: np.random.Generator, damp: float = 4200.0,
        predelay: float = 0.012, taps=(0.011, 0.019, 0.031, 0.047)) -> np.ndarray:
    """Synth impulse response: damped noise cloud + a few early reflections."""
    n = ns(dur)
    t = np.arange(n) / SR
    tail = r.normal(0, 1, n) * np.exp(-t / max(tau, 1e-3))
    tail = fft_filter(tail, "lp", damp, 2)
    tail = fft_filter(tail, "hp", 140.0, 1)
    pre = ns(predelay)
    tail[:pre] *= np.linspace(0, 1, pre) ** 2
    for i, tp in enumerate(taps):
        k = ns(tp)
        if k < n:
            tail[k] += 0.55 * (0.7 ** i) * (1 if i % 2 == 0 else -1)
    tail /= np.max(np.abs(tail)) + 1e-9
    return tail


def reverb(x: np.ndarray, mix: float = 0.3, tau: float = 0.45, size: float = 1.2,
           damp: float = 4200.0, seed: str = "rev", circular: bool = False) -> np.ndarray:
    """Convolution reverb. circular=True wraps the tail so loops stay seamless."""
    r = rng(seed)
    ir = _ir(min(size, 3.0), tau, r, damp)
    n = len(x)
    if circular:
        pad = np.zeros(n)
        pad[: min(len(ir), n)] = ir[: min(len(ir), n)]
        wet = np.fft.irfft(np.fft.rfft(x) * np.fft.rfft(pad), n)
    else:
        m = 1 << int(np.ceil(np.log2(n + len(ir))))
        wet = np.fft.irfft(np.fft.rfft(x, m) * np.fft.rfft(ir, m), m)[:n]
    wet *= (np.max(np.abs(x)) + 1e-9) / (np.max(np.abs(wet)) + 1e-9)
    return (1 - mix) * x + mix * wet


def delay(x: np.ndarray, time: float, fb: float = 0.35, mix: float = 0.25,
          taps: int = 5, wrap: bool = False, damp: float = 5000.0) -> np.ndarray:
    n = len(x)
    wet = np.zeros(n)
    g = 1.0
    for i in range(1, taps + 1):
        g *= fb
        d = ns(time * i)
        if wrap:
            wet += g * np.roll(x, d % n)
        elif d < n:
            wet[d:] += g * x[: n - d]
    wet = fft_filter(wet, "lp", damp, 1)
    return (1 - mix * 0.4) * x + mix * wet


def chorus(x: np.ndarray, depth: float = 0.004, rate: float = 0.27, voices: int = 3,
           mix: float = 0.5, loopdur: float | None = None) -> np.ndarray:
    n = len(x)
    idx = np.arange(n, dtype=np.float64)
    out = x * (1 - mix * 0.5)
    for v in range(voices):
        rt = rate * (1.0 + 0.37 * v)
        if loopdur:
            rt = quantize_freq(rt, loopdur)
        mod = (depth * SR) * (1.0 + np.sin(2 * np.pi * (rt * idx / SR + v / voices)))
        out += (mix / voices) * np.interp((idx - mod) % n, idx, x)
    return out


def detune_stack(fn, freq: float, dur: float, cents=(-9, -3, 4, 11), **kw) -> np.ndarray:
    """Supersaw-ish stack: same osc at a handful of detunings."""
    out = np.zeros(ns(dur))
    for i, c in enumerate(cents):
        out += fn(freq * 2 ** (c / 1200.0), dur, ph0=i * 0.17, **kw)
    return out / len(cents)


# ---------------------------------------------------------------------------
# 5. mixing + writers
# ---------------------------------------------------------------------------

class Track:
    """Mono accumulator. `at` may exceed the buffer; `wrap` folds tails back to
    the head so loop content stays seamless."""

    def __init__(self, dur: float = None, n: int = None):
        self.n = n if n is not None else ns(dur)
        self.buf = np.zeros(self.n)

    def add(self, x: np.ndarray, at: float = 0.0, gain: float = 1.0,
            wrap: bool = False) -> "Track":
        i = int(round(at * SR))
        if wrap:
            i %= self.n
            if len(x) > self.n:
                k = len(x) // self.n + 1
                x = np.pad(x, (0, k * self.n - len(x))).reshape(k, self.n).sum(axis=0)
            end = i + len(x)
            if end <= self.n:
                self.buf[i:end] += gain * x
            else:
                a = self.n - i
                self.buf[i:] += gain * x[:a]
                self.buf[:end - self.n] += gain * x[a:]
        else:
            if i >= self.n:
                return self
            k = min(self.n - i, len(x))
            self.buf[i:i + k] += gain * x[:k]
        return self

    def out(self) -> np.ndarray:
        return self.buf


def norm(x: np.ndarray, db: float = -3.0) -> np.ndarray:
    pk = np.max(np.abs(x))
    return x * (10 ** (db / 20.0) / pk) if pk > 1e-9 else x


def _trim(x: np.ndarray, thresh_db: float = -62.0) -> np.ndarray:
    pk = np.max(np.abs(x))
    if pk < 1e-9:
        return x
    m = np.abs(x) > pk * 10 ** (thresh_db / 20.0)
    if not m.any():
        return x
    a = int(np.argmax(m))
    b = len(x) - int(np.argmax(m[::-1]))
    return x[a:b]


def fade(x: np.ndarray, fin: float = 0.003, fout: float = 0.012) -> np.ndarray:
    x = x.copy()
    a, b = min(ns(fin), len(x) // 2), min(ns(fout), len(x) // 2)
    if a > 1:
        x[:a] *= np.linspace(0, 1, a) ** 1.5
    if b > 1:
        x[-b:] *= np.linspace(1, 0, b) ** 1.5
    return x


def write_wav(path: str, x: np.ndarray, channels: int = 1) -> None:
    pcm = np.clip(x, -1.0, 1.0)
    data = (pcm * 32767.0).astype("<i2")
    with wave.open(path, "wb") as w:
        w.setnchannels(channels)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(data.tobytes())


def write_sfx(key: str, x: np.ndarray, dur: float, loop: bool = False) -> None:
    """Finish a one-shot or a loop and write the 16-bit mono WAV."""
    x = np.nan_to_num(np.asarray(x, float))
    x = dcblock(x)
    if loop:
        # Loop beds are synthesised circularly (periodic LFOs, circular FFT
        # filtering, wrapped grains), so the seam is already sample-continuous.
        # No end fades here -- they would punch a hole at the loop point.
        x = x[: ns(dur)]
        if len(x) < ns(dur):
            x = np.pad(x, (0, ns(dur) - len(x)))
    else:
        x = _trim(x)
        lim = ns(dur * 1.06)
        if len(x) > lim:
            x = fade(x[:lim], 0.0005, 0.02)
        x = fade(x, 0.0025, min(0.018, len(x) / SR * 0.2))
    x = softclip(x, 0.9) if np.max(np.abs(x)) > 1.0 else x
    write_wav(os.path.join(OUT, key + ".wav"), norm(x, -3.0))


def master(l: np.ndarray, r: np.ndarray) -> np.ndarray:
    """Stereo master bus: trim sub mud, gentle soft-clip limit, -1 dBFS peak."""
    st = []
    for ch in (l, r):
        ch = dcblock(np.nan_to_num(ch))
        ch = fft_filter(ch, "hp", 30.0, 2)
        st.append(ch)
    pk = max(np.max(np.abs(st[0])), np.max(np.abs(st[1]))) + 1e-9
    st = [softclip(c / pk * 1.15, 1.25) for c in st]
    pk = max(np.max(np.abs(st[0])), np.max(np.abs(st[1]))) + 1e-9
    g = 10 ** (-1.3 / 20.0) / pk
    inter = np.empty(len(st[0]) * 2)
    inter[0::2] = st[0] * g
    inter[1::2] = st[1] * g
    return inter


def write_music(key: str, l: np.ndarray, r: np.ndarray) -> None:
    inter = master(l, r)
    tmp = os.path.join(tempfile.gettempdir(), f"opg_{key}.wav")
    write_wav(tmp, inter, channels=2)
    m4a = os.path.join(OUT, key + ".m4a")
    ogg = os.path.join(OUT, key + ".ogg")
    run = lambda a: subprocess.run(a, check=True, stdout=subprocess.DEVNULL,
                                   stderr=subprocess.DEVNULL)
    run(["ffmpeg", "-y", "-i", tmp, "-c:a", "aac", "-b:a", MUSIC_BITRATE,
         "-ar", "44100", "-ac", "2", "-movflags", "+faststart", m4a])
    # ffmpeg here has no libvorbis, only the native encoder, whose rate tops
    # out around 110-195 kbps; -q:a 10 gets the most out of it.
    run(["ffmpeg", "-y", "-i", tmp, "-c:a", "vorbis", "-strict", "-2",
         "-q:a", "10", "-ar", "44100", "-ac", "2", ogg])
    os.remove(tmp)


# ---------------------------------------------------------------------------
# 6. building blocks
# ---------------------------------------------------------------------------

def click(r: np.random.Generator, dur: float = 0.012, fc: float = 5200.0,
          tau: float = 0.0016, bright: float = 1.0) -> np.ndarray:
    """Sharp transient: an impulse plus a very fast high noise burst."""
    x = noise(dur, r) * ad(dur, 0.00005, tau)
    x = hp(x, fc * 0.35, 0.8)
    x[0] += 1.2 * bright
    x = lp(x, 15000.0)
    return x


def nburst(r: np.random.Generator, dur: float, f0: float, f1: float, q: float = 1.4,
           tau: float = 0.05, atk: float = 0.0008, mode: str = "bp",
           slope: float = 0.0) -> np.ndarray:
    """Filtered noise burst with a swept cutoff -- the backbone of most impacts."""
    x = tilt_noise(dur, r, slope) if slope else noise(dur, r)
    fc = expramp(dur, f0, f1, max(tau, 0.01) * 0.8)
    return svf(x, fc, q, mode) * ad(dur, atk, tau)


def thump(dur: float, f0: float, f1: float, tau: float, atk: float = 0.001,
          drive: float = 0.0) -> np.ndarray:
    """Low body: sine with an exponential pitch drop."""
    y = sine(expramp(dur, f0, f1, tau * 0.7), dur) * ad(dur, atk, tau, 0.6)
    return shape(y, drive) if drive else y


def metal(dur: float, partials, tau: float, r: np.random.Generator | None = None,
          jitter: float = 0.0) -> np.ndarray:
    """Inharmonic struck-metal stack (clangs, bells, pings)."""
    out = np.zeros(ns(dur))
    for i, (f, a, dk) in enumerate(partials):
        if jitter and r is not None:
            f *= 1.0 + r.normal(0, jitter)
        out += a * sine(f, dur, ph0=0.11 * i) * ad(dur, 0.0004, tau * dk)
    return out / max(sum(p[1] for p in partials), 1e-9)


def formants(x: np.ndarray, spec, mix_dry: float = 0.08) -> np.ndarray:
    """Push a source through resonant peaks: spec = [(freq, q, gain), ...].
    freq may be an array for sweeping formants."""
    out = mix_dry * x
    for f, q, g in spec:
        out += g * bp(x, f, q)
    return out


def growl(dur: float, f0, spec, r: np.random.Generator, breath: float = 0.35,
          rattle: float = 0.0, rattle_hz: float = 22.0, jitter: float = 0.012,
          drive: float = 0.0) -> np.ndarray:
    """Organic vocalisation: jittered pulse train + breath noise through formants."""
    src = pulse_train(f0, dur, 0.055, jitter, r)
    src = src + breath * lp(noise(dur, r), 2600.0, 0.7) * 0.8
    if rattle > 0:
        m = 1.0 - rattle * lfo(dur, rattle_hz, 1.0, 0.0)
        m *= 1.0 - 0.35 * rattle * lfo(dur, rattle_hz * 2.7, 1.0, 0.3)
        src = src * m
    y = formants(src, spec)
    if drive:
        y = shape(y, drive)
    return hp(y, 70.0)


def grains(total: float, r: np.random.Generator, count: int, gdur=(0.008, 0.03),
           fc=(900.0, 4200.0), q: float = 3.5, density=None, wrap: bool = False,
           tau_scale: float = 0.35, win=(0.0, 1.0)) -> np.ndarray:
    """Scatter short filtered bursts -- debris, bone rattle, fire crackle."""
    trk = Track(dur=total)
    for i in range(count):
        if density is None:
            at = r.uniform(win[0], win[1]) * total
        else:
            u = r.random()
            at = (win[0] + (win[1] - win[0]) * density(u)) * total
        d = r.uniform(*gdur)
        f = float(np.exp(r.uniform(np.log(fc[0]), np.log(fc[1]))))
        g = nburst(r, d, f * 1.5, f, q, d * tau_scale, 0.0004)
        g[0] += 0.5
        trk.add(g, at, r.uniform(0.4, 1.0), wrap=wrap)
    return trk.out()


# ---------------------------------------------------------------------------
# 7. SFX recipes
# ---------------------------------------------------------------------------

SFX = {}
LOOPS = {"wind_loop", "night_amb_loop", "fire_loop"}


def sfx(key):
    def deco(fn):
        SFX[key] = fn
        return fn
    return deco


# --- melee -----------------------------------------------------------------

@sfx("shovel_swing")
def _(r, d=0.3):
    # bright noise sweep up-and-past (doppler) + a thin air tone
    body = noise(d, r)
    fc = seg(d, [(0, 380), (0.10, 2400), (0.17, 3000), (d, 700)])
    air = svf(body, fc, 1.6, "bp") * swell(d, 0.45, 2.2)
    tone = sine(seg(d, [(0, 500), (0.16, 1500), (d, 600)]), d) * swell(d, 0.5, 3.0) * 0.12
    hiss = hp(noise(d, r), 4000.0) * swell(d, 0.55, 3.0) * 0.25
    y = hp(air + tone + hiss, 260.0)
    return reverb(y, 0.12, 0.16, 0.3, 4000, "swing")


@sfx("shovel_hit")
def _(r, d=0.26):
    t = Track(dur=d)
    t.add(click(r, 0.02, 4200, 0.0018), 0, 0.55)
    wet = nburst(r, 0.16, 1500, 320, 1.1, 0.045, slope=-0.5)
    t.add(wet, 0.001, 0.9)
    squelch = bp(noise(0.14, r), seg(0.14, [(0, 900), (0.14, 300)]), 5.0)
    t.add(squelch * ad(0.14, 0.004, 0.05), 0.004, 0.5)
    t.add(thump(0.2, 150, 52, 0.055), 0, 0.95)
    t.add(metal(0.22, [(1180, 1.0, 1.0), (1790, 0.6, 0.8), (2630, 0.35, 0.6),
                       (3910, 0.18, 0.4)], 0.085, r, 0.01), 0.0015, 0.45)
    return reverb(hp(t.out(), 45.0), 0.16, 0.2, 0.4, 5200, "shhit")


@sfx("shovel_hit_hard")
def _(r, d=0.3):
    t = Track(dur=d)
    t.add(click(r, 0.02, 7000, 0.0013, 1.3), 0, 0.8)
    t.add(metal(0.3, [(1860, 1.0, 1.0), (2740, 0.8, 0.9), (4130, 0.55, 0.75),
                      (5620, 0.3, 0.6), (7310, 0.16, 0.45)], 0.12, r, 0.012), 0, 1.0)
    t.add(nburst(r, 0.1, 6000, 1500, 1.0, 0.02), 0, 0.6)
    crack = grains(0.09, r, 7, (0.004, 0.012), (1800, 6500), 6.0)
    t.add(crack, 0.002, 0.5)
    t.add(thump(0.18, 180, 70, 0.04), 0, 0.5)
    return reverb(hp(t.out(), 90.0), 0.2, 0.26, 0.5, 6500, "shhard")


# --- guns ------------------------------------------------------------------

@sfx("handgun_shot")
def _(r, d=0.26):
    t = Track(dur=d)
    t.add(click(r, 0.012, 9000, 0.0009, 1.2), 0, 1.0)
    t.add(nburst(r, 0.09, 9000, 1700, 0.9, 0.022, mode="hp"), 0, 1.0)
    t.add(nburst(r, 0.09, 1500, 700, 1.3, 0.03), 0.0008, 0.7)
    t.add(thump(0.12, 170, 62, 0.03, drive=0.3), 0, 0.55)
    tail = lp(noise(0.12, r), 2400.0) * ad(0.12, 0.004, 0.035)
    t.add(tail, 0.012, 0.22)
    for i, (dt, g) in enumerate(((0.016, 0.3), (0.029, 0.2), (0.048, 0.12))):
        t.add(lp(nburst(r, 0.06, 4000, 1200, 1.0, 0.02), 4500.0), dt, g)
    y = softclip(t.out() * 1.1, 1.1)
    return reverb(hp(y, 110.0), 0.2, 0.14, 0.35, 4200, "pistol")


@sfx("shotgun_shot")
def _(r, d=0.55):
    t = Track(dur=d)
    # transient
    t.add(click(r, 0.015, 11000, 0.0011, 1.4), 0, 0.9)
    # big broadband blast, sweeping down fast
    blast = noise(0.3, r)
    fc = expramp(0.3, 8000, 420, 0.055)
    t.add(svf(blast, fc, 0.8, "lp") * ad(0.3, 0.0012, 0.1, 0.5), 0, 1.0)
    # gritty midrange crack
    grit = shape(bp(noise(0.16, r), expramp(0.16, 2200, 800, 0.05), 1.6)
                 * ad(0.16, 0.001, 0.035), 0.75)
    t.add(grit, 0.0006, 0.6)
    # sub-bass body: two layers, heavy
    t.add(thump(0.4, 108, 40, 0.14, drive=0.25), 0, 1.15)
    t.add(thump(0.45, 62, 31, 0.2), 0.004, 0.85)
    # debris / wadding + long decaying tail
    t.add(grains(0.3, r, 16, (0.006, 0.02), (900, 5200), 4.0,
                 density=lambda u: u ** 1.6, win=(0.08, 1.0)), 0.04, 0.2)
    tail = lp(tilt_noise(0.42, r, -1.2), expramp(0.42, 3000, 500, 0.12)) \
        * ad(0.42, 0.01, 0.12, 0.7)
    t.add(tail, 0.03, 0.3)
    y = softclip(t.out() * 1.25, 1.35)
    y = reverb(hp(y, 32.0), 0.3, 0.42, 1.1, 3200, "shotgun")
    return y


@sfx("shotgun_pump")
def _(r, d=0.3):
    t = Track(dur=d)
    for at, fc, g, pt in ((0.0, 3000, 1.0, 3100), (0.155, 2400, 0.9, 2500)):
        t.add(click(r, 0.014, fc * 1.8, 0.0012), at, 0.7 * g)
        t.add(nburst(r, 0.05, fc * 1.6, fc * 0.5, 2.2, 0.012), at, 0.9 * g)
        t.add(metal(0.09, [(pt, 1.0, 1.0), (pt * 1.63, 0.5, 0.7),
                           (pt * 2.41, 0.25, 0.5)], 0.02, r, 0.01), at, 0.5 * g)
        t.add(thump(0.07, 220, 110, 0.018), at, 0.25 * g)
    slide = bp(noise(0.09, r), seg(0.09, [(0, 1400), (0.09, 2600)]), 3.0) \
        * swell(0.09, 0.5, 2.0)
    t.add(slide, 0.045, 0.16)
    return reverb(hp(t.out(), 220.0), 0.12, 0.14, 0.3, 6000, "pump")


@sfx("dry_fire")
def _(r, d=0.12):
    t = Track(dur=d)
    t.add(click(r, 0.01, 7000, 0.0008, 1.0), 0, 1.0)
    t.add(nburst(r, 0.03, 4200, 1800, 2.4, 0.007), 0, 0.8)
    t.add(metal(0.07, [(4300, 1.0, 1.0), (6100, 0.4, 0.7)], 0.016, r, 0.01), 0, 0.3)
    t.add(nburst(r, 0.035, 900, 500, 3.0, 0.01), 0.004, 0.2)
    return hp(t.out(), 300.0)


# --- impacts ---------------------------------------------------------------

@sfx("bullet_impact_a")
def _(r, d=0.18):
    t = Track(dur=d)
    t.add(nburst(r, 0.1, 2600, 500, 0.9, 0.028, mode="lp", slope=-0.6), 0, 1.0)
    t.add(thump(0.12, 150, 68, 0.035), 0, 0.7)
    t.add(grains(0.14, r, 9, (0.004, 0.014), (1200, 4800), 4.5,
                 density=lambda u: u ** 1.4), 0.012, 0.18)
    return hp(t.out(), 60.0)


@sfx("bullet_impact_b")
def _(r, d=0.18):
    t = Track(dur=d)
    t.add(click(r, 0.01, 6000, 0.001), 0, 0.5)
    t.add(metal(0.13, [(430, 1.0, 1.0), (760, 0.6, 0.8), (1240, 0.3, 0.6),
                       (2100, 0.14, 0.45)], 0.035, r, 0.015), 0, 1.0)
    t.add(nburst(r, 0.06, 5000, 1600, 1.2, 0.015, mode="hp"), 0, 0.45)
    t.add(grains(0.12, r, 8, (0.003, 0.01), (2500, 7000), 5.0,
                 density=lambda u: u ** 1.5), 0.008, 0.2)
    return hp(t.out(), 150.0)


@sfx("bullet_impact_stone")
def _(r, d=0.22):
    t = Track(dur=d)
    t.add(click(r, 0.012, 9000, 0.0009, 1.2), 0, 0.9)
    t.add(nburst(r, 0.06, 9000, 2600, 1.1, 0.012, mode="hp"), 0, 0.8)
    t.add(metal(0.1, [(2450, 1.0, 1.0), (3780, 0.5, 0.7)], 0.022, r, 0.02), 0, 0.5)
    # ricochet whine: two detuned falling sines with vibrato
    for f0, f1, g, vb in ((3300, 1700, 0.3, 11.0), (4100, 2300, 0.18, 7.0)):
        w = expramp(0.2, f0, f1, 0.08) * (1 + 0.012 * np.sin(2 * np.pi * vb * tt(0.2)))
        t.add(sine(w, 0.2) * ad(0.2, 0.006, 0.07), 0.006, g)
    t.add(grains(0.12, r, 6, (0.003, 0.009), (3000, 8000), 6.0), 0.01, 0.12)
    return reverb(hp(t.out(), 300.0), 0.18, 0.2, 0.4, 7000, "stone")


@sfx("flesh_impact")
def _(r, d=0.2):
    t = Track(dur=d)
    # wet: bandpass noise with a wobbling cutoff, fast decay
    wob = 1.0 + 0.3 * np.sin(2 * np.pi * 42 * tt(0.14)) + 0.15 * np.sin(2 * np.pi * 97 * tt(0.14))
    fc = expramp(0.14, 1500, 280, 0.035) * wob
    t.add(svf(noise(0.14, r), fc, 4.0, "bp") * ad(0.14, 0.0015, 0.04), 0, 1.0)
    t.add(nburst(r, 0.1, 900, 240, 0.9, 0.03, mode="lp", slope=-0.8), 0, 0.7)
    t.add(thump(0.15, 130, 48, 0.045), 0, 0.8)
    # slurp tail
    t.add(bp(noise(0.1, r), seg(0.1, [(0, 500), (0.1, 1600)]), 6.0)
          * swell(0.1, 0.6, 2.0), 0.05, 0.14)
    return hp(t.out(), 55.0)


@sfx("bone_impact")
def _(r, d=0.2):
    t = Track(dur=d)
    t.add(click(r, 0.01, 8000, 0.0008, 1.1), 0, 0.7)
    t.add(metal(0.12, [(1420, 1.0, 1.0), (2310, 0.7, 0.8), (3680, 0.4, 0.6),
                       (5120, 0.2, 0.45)], 0.026, r, 0.02), 0, 1.0)
    t.add(nburst(r, 0.05, 6000, 2200, 1.4, 0.012, mode="hp"), 0, 0.5)
    t.add(grains(0.11, r, 7, (0.003, 0.009), (1800, 6000), 7.0,
                 density=lambda u: u ** 1.3), 0.004, 0.3)
    t.add(thump(0.09, 190, 95, 0.02), 0, 0.25)
    return hp(t.out(), 180.0)


# --- spawn -----------------------------------------------------------------

@sfx("emerge")
def _(r, d=0.85):
    # short, punchy, non-fatiguing: rumble swell -> soil scatter -> dry crunch
    t = Track(dur=d)
    rum = lp(tilt_noise(0.5, r, -1.6), seg(0.5, [(0, 120), (0.2, 420), (0.5, 180)]), 1.2)
    t.add(rum * swell(0.5, 0.35, 1.6), 0, 0.75)
    t.add(sine(expramp(0.45, 58, 36, 0.18), 0.45)
          * swell(0.45, 0.3, 1.4) * (0.85 + 0.15 * np.sin(2 * np.pi * 7 * tt(0.45))), 0, 0.8)
    tear = bp(noise(0.3, r), seg(0.3, [(0, 600), (0.12, 1900), (0.3, 800)]), 2.0)
    t.add(tear * swell(0.3, 0.4, 1.8), 0.03, 0.62)
    t.add(grains(0.5, r, 26, (0.005, 0.022), (800, 5000), 3.2,
                 density=lambda u: u ** 0.8, win=(0.1, 1.0)), 0.12, 0.45)
    # final crunch
    t.add(click(r, 0.012, 5000, 0.0012), 0.56, 0.4)
    t.add(nburst(r, 0.14, 3200, 600, 1.1, 0.035, slope=-0.4), 0.56, 0.75)
    t.add(thump(0.2, 120, 45, 0.06), 0.56, 0.7)
    t.add(grains(0.22, r, 10, (0.004, 0.015), (1200, 5500), 4.0,
                 density=lambda u: u ** 1.5), 0.58, 0.33)
    y = reverb(hp(t.out(), 38.0), 0.14, 0.22, 0.5, 2800, "emerge")
    return y * seg(d, [(0, 1), (0.74, 1), (d, 0.0)])


# --- zombies ---------------------------------------------------------------

Z_SPEC = [(190.0, 7.0, 1.0), (560.0, 9.0, 0.55), (1180.0, 7.0, 0.3), (2500.0, 5.0, 0.12)]


@sfx("zombie_groan_a")
def _(r, d=1.1):
    f0 = expramp(d, 86, 66, 0.7) * (1 + 0.02 * np.sin(2 * np.pi * 4.2 * tt(d)))
    y = growl(d, f0, Z_SPEC, r, breath=0.5, rattle=0.55, rattle_hz=19.0,
              jitter=0.016, drive=0.35)
    gurgle = bp(noise(d, r), seg(d, [(0, 420), (0.5, 680), (d, 330)]), 7.0)
    gurgle *= (0.5 + 0.5 * np.sin(2 * np.pi * 13 * tt(d))) * swell(d, 0.45, 1.2)
    y = y + 0.3 * gurgle
    y = y * adsr(d, 0.16, 0.25, 0.3, 0.42, 0.72)
    y = lp(hp(y, 85.0), 3200.0)
    return reverb(y, 0.22, 0.4, 0.8, 2600, "zga")


@sfx("zombie_groan_b")
def _(r, d=1.3):
    f0 = seg(d, [(0, 60), (0.6, 78), (1.0, 96), (d, 88)])
    spec = [(seg(d, [(0, 170), (d, 260)]), 8.0, 1.0),
            (seg(d, [(0, 520), (d, 820)]), 9.0, 0.6),
            (1500.0, 7.0, 0.22), (2900.0, 5.0, 0.1)]
    y = growl(d, f0, spec, r, breath=0.4, rattle=0.3, rattle_hz=14.0,
              jitter=0.012, drive=0.4)
    y += 0.35 * sine(f0 * 0.5, d) * swell(d, 0.65, 1.1)
    y = y * adsr(d, 0.3, 0.3, 0.3, 0.45, 0.85) * seg(d, [(0, 0.8), (0.85, 1.0), (d, 0.7)])
    y = lp(hp(y, 70.0), 3000.0)
    return reverb(y, 0.26, 0.5, 1.0, 2400, "zgb")


@sfx("zombie_groan_c")
def _(r, d=0.95):
    f0 = expramp(d, 108, 74, 0.35)
    y = growl(d, f0, Z_SPEC, r, breath=0.55, rattle=0.8, rattle_hz=37.0,
              jitter=0.03, drive=0.8)
    y = y * adsr(d, 0.05, 0.12, 0.2, 0.5, 0.6)
    y += 0.25 * bp(noise(d, r), 1500.0, 3.0) * ad(d, 0.03, 0.3)
    y = lp(hp(y, 95.0), 3800.0)
    return reverb(y, 0.18, 0.3, 0.6, 3000, "zgc")


def _zhurt(r, d, mult, seed):
    f0 = expramp(d, 150 * mult, 92 * mult, 0.12)
    spec = [(230 * mult, 7.0, 1.0), (640 * mult, 8.0, 0.5),
            (1400 * mult, 6.0, 0.25), (2800, 4.0, 0.1)]
    y = growl(d, f0, spec, r, breath=0.6, rattle=0.4, rattle_hz=31.0, jitter=0.025, drive=0.6)
    y = y * ad(d, 0.012, 0.09, 0.8)
    wet = bp(noise(d, r), expramp(d, 1100 * mult, 400, 0.06), 5.0) * ad(d, 0.004, 0.05)
    y = lp(hp(y + 0.4 * wet, 90.0), 4000.0)
    return reverb(y, 0.16, 0.22, 0.45, 3000, seed)


@sfx("zombie_hurt_a")
def _(r, d=0.35):
    return _zhurt(r, d, 1.0, "zha")


@sfx("zombie_hurt_b")
def _(r, d=0.35):
    return _zhurt(r, d, 1.26, "zhb")


def _zdie(r, d, mult, seed):
    t = Track(dur=d)
    f0 = expramp(d * 0.78, 96 * mult, 34 * mult, 0.3)
    spec = [(180 * mult, 7.0, 1.0), (500 * mult, 8.0, 0.5), (1150, 6.0, 0.22)]
    g = growl(d * 0.78, f0, spec, r, breath=0.6, rattle=0.75, rattle_hz=16.0,
              jitter=0.03, drive=0.5)
    g *= adsr(d * 0.78, 0.03, 0.2, 0.2, 0.3, 0.6) * (0.6 + 0.4 * lfo(d * 0.78, 6.5))
    t.add(g, 0, 1.0)
    gur = bp(noise(d * 0.7, r), seg(d * 0.7, [(0, 700), (d * 0.7, 300)]), 8.0)
    gur *= (0.4 + 0.6 * np.sin(2 * np.pi * 11 * tt(d * 0.7)) ** 2) * ad(d * 0.7, 0.05, 0.3)
    t.add(gur, 0.02, 0.35)
    # wet collapse thud
    at = d * 0.68
    t.add(nburst(r, 0.18, 1100, 260, 1.0, 0.05, mode="lp", slope=-0.8), at, 0.8)
    t.add(thump(0.22, 120, 44, 0.07), at, 0.9)
    t.add(grains(0.18, r, 7, (0.005, 0.016), (700, 3000), 3.0,
                 density=lambda u: u ** 1.4), at + 0.02, 0.14)
    y = lp(hp(t.out(), 60.0), 4200.0)
    return reverb(y, 0.2, 0.32, 0.7, 2600, seed)


@sfx("zombie_die_a")
def _(r, d=0.9):
    return _zdie(r, d, 1.0, "zda")


@sfx("zombie_die_b")
def _(r, d=0.8):
    return _zdie(r, d, 1.18, "zdb")


# --- skeletons -------------------------------------------------------------

def _bone_grain(r, d, f, tau):
    y = metal(d, [(f, 1.0, 1.0), (f * 1.71, 0.55, 0.7), (f * 2.63, 0.3, 0.5)], tau, r, 0.03)
    y += 0.5 * nburst(r, d, f * 2.2, f * 0.8, 3.0, tau * 0.6)
    return y


@sfx("skeleton_rattle_a")
def _(r, d=0.7):
    t = Track(dur=d)
    for i in range(15):
        at = (i / 15.0 + r.uniform(-0.02, 0.02)) * d * 0.95
        f = float(np.exp(r.uniform(np.log(900), np.log(2600))))
        t.add(_bone_grain(r, 0.05, f, 0.012), max(0.0, at), r.uniform(0.3, 1.0))
    y = t.out()
    y = y + 0.45 * reson(y, 520.0, 11.0)      # hollow ribcage body
    y = hp(y, 240.0)
    return reverb(y, 0.2, 0.26, 0.5, 6000, "skra")


@sfx("skeleton_rattle_b")
def _(r, d=0.6):
    t = Track(dur=d)
    for i in range(10):
        at = (i / 10.0 + r.uniform(-0.03, 0.03)) * d * 0.9
        f = float(np.exp(r.uniform(np.log(1600), np.log(4200))))
        t.add(_bone_grain(r, 0.04, f, 0.008), max(0.0, at), r.uniform(0.4, 1.0))
    y = t.out()
    y = y + 0.3 * reson(y, 760.0, 9.0)
    y = hp(y, 350.0)
    return reverb(y, 0.16, 0.2, 0.4, 7000, "skrb")


@sfx("skeleton_die")
def _(r, d=0.8):
    t = Track(dur=d)
    t.add(click(r, 0.012, 7000, 0.001), 0, 0.5)
    for i in range(44):
        u = r.random()
        at = (u ** 0.55) * d * 0.92
        f = float(np.exp(r.uniform(np.log(800), np.log(4000))))
        g = (1.0 - at / d) ** 0.8 * r.uniform(0.3, 1.0)
        t.add(_bone_grain(r, 0.045, f, r.uniform(0.006, 0.016)), at, g)
    t.add(thump(0.2, 130, 55, 0.05), 0.0, 0.3)
    y = t.out()
    y = y + 0.5 * reson(y, 470.0, 10.0) + 0.25 * reson(y, 880.0, 8.0)
    y = hp(y, 200.0) * seg(d, [(0, 1), (0.8, 1), (d, 0.4)])
    return reverb(y, 0.26, 0.38, 0.8, 5200, "skdie")


# --- brute -----------------------------------------------------------------

@sfx("brute_roar")
def _(r, d=1.6):
    f0 = seg(d, [(0, 52), (0.25, 74), (0.9, 66), (1.25, 58), (d, 44)])
    spec = [(seg(d, [(0, 120), (0.5, 165), (d, 110)]), 6.0, 1.0),
            (seg(d, [(0, 380), (0.6, 520), (d, 330)]), 7.0, 0.65),
            (1050.0, 6.0, 0.3), (2200.0, 4.0, 0.12)]
    y = growl(d, f0, spec, r, breath=0.45, rattle=0.5, rattle_hz=24.0,
              jitter=0.02, drive=1.3)
    y = shape(y * 1.4, 0.9)
    y += 0.5 * sine(f0 * 0.5, d) * adsr(d, 0.1, 0.2, 0.6, 0.5, 0.9)
    # sub-bass drop at the end
    sub = sine(expramp(0.75, 95, 27, 0.26), 0.75) * ad(0.75, 0.03, 0.3, 0.8)
    y = y * adsr(d, 0.09, 0.25, 0.65, 0.55, 0.85)
    t = Track(dur=d).add(y, 0, 1.0).add(sub, d - 0.78, 0.8)
    out = lp(hp(t.out(), 38.0), 3400.0)
    return reverb(out, 0.3, 0.6, 1.4, 2200, "roar")


@sfx("brute_step")
def _(r, d=0.3):
    t = Track(dur=d)
    t.add(thump(0.26, 95, 33, 0.1, drive=0.3), 0, 1.0)
    t.add(sine(expramp(0.26, 52, 26, 0.12), 0.26) * ad(0.26, 0.004, 0.11), 0, 0.7)
    t.add(nburst(r, 0.1, 1800, 320, 0.9, 0.03, mode="lp", slope=-0.8), 0, 0.5)
    t.add(grains(0.18, r, 9, (0.004, 0.016), (700, 3500), 3.5,
                 density=lambda u: u ** 1.5), 0.01, 0.14)
    return reverb(hp(t.out(), 30.0), 0.2, 0.3, 0.7, 2000, "bstep")


# --- player ----------------------------------------------------------------

def _gasp(r, d, mult, seed):
    # breathy inhale-gasp: vowel formants on noise + a weak voiced component
    br = lp(noise(d, r), seg(d, [(0, 2600), (d, 1200)]), 0.8)
    spec = [(660 * mult, 6.0, 1.0), (1180 * mult, 7.0, 0.6),
            (2640 * mult, 6.0, 0.3), (3600, 4.0, 0.12)]
    y = formants(br, spec, 0.25)
    voice = pulse_train(expramp(d, 135 * mult, 108 * mult, 0.2), d, 0.07, 0.02, r)
    y += 0.5 * formants(voice, spec, 0.05)
    y = y * seg(d, [(0, 0), (0.035, 1.0), (0.12, 0.75), (d * 0.75, 0.25), (d, 0)])
    y = lp(hp(y, 180.0), 5200.0)
    return reverb(y, 0.18, 0.26, 0.5, 4000, seed)


@sfx("player_hurt_a")
def _(r, d=0.4):
    return _gasp(r, d, 1.0, "pha")


@sfx("player_hurt_b")
def _(r, d=0.4):
    return _gasp(r, d, 1.14, "phb")


@sfx("player_die")
def _(r, d=1.6):
    t = Track(dur=d)
    t.add(_gasp(r, 0.45, 0.95, "pdg"), 0, 1.0)
    # falling drone
    f = expramp(1.1, 150, 38, 0.4)
    dr = (saw(f, 1.1) * 0.6 + sine(f * 0.5, 1.1) * 0.8)
    dr = lp(dr, expramp(1.1, 2200, 300, 0.4), 1.1) * seg(1.1, [(0, 0), (0.08, 1), (0.6, 0.7), (1.1, 0)])
    t.add(dr, 0.3, 0.75)
    # last two heartbeats, the second weaker, then nothing
    for at, g in ((0.78, 0.65), (1.12, 0.35)):
        t.add(thump(0.22, 58, 31, 0.07), at, g)
        t.add(lp(noise(0.1, r), 300.0) * ad(0.1, 0.004, 0.04), at, g * 0.3)
    y = lp(hp(t.out(), 34.0), 5000.0)
    return reverb(y, 0.3, 0.7, 1.5, 2000, "pdie")


# --- footsteps -------------------------------------------------------------

def _step(r, d, fc, low, seed):
    t = Track(dur=d)
    t.add(nburst(r, 0.07, fc * 2.2, fc * 0.6, 1.0, 0.018, mode="lp", slope=-0.7), 0, 1.0)
    t.add(thump(0.09, low, low * 0.6, 0.022), 0, 0.5)
    t.add(grains(0.1, r, 6, (0.002, 0.008), (2200, 7000), 5.0,
                 density=lambda u: u ** 1.6), 0.004, 0.1)
    return hp(t.out(), 70.0)


for _k, _fc, _low, in (("footstep_a", 900, 95), ("footstep_b", 1150, 88),
                       ("footstep_c", 760, 104), ("footstep_d", 1020, 92)):
    SFX[_k] = (lambda fc, low, k: (lambda r, d=0.14: _step(r, d, fc, low, k)))(_fc, _low, _k)


# --- crates / pickups ------------------------------------------------------

@sfx("crate_break")
def _(r, d=0.55):
    t = Track(dur=d)
    t.add(click(r, 0.014, 9000, 0.0011, 1.2), 0, 0.7)
    t.add(metal(0.18, [(410, 1.0, 1.0), (690, 0.7, 0.8), (1130, 0.45, 0.6),
                       (1880, 0.25, 0.45), (2900, 0.12, 0.3)], 0.045, r, 0.02), 0, 1.0)
    t.add(nburst(r, 0.1, 7000, 1500, 1.0, 0.025, mode="hp"), 0, 0.6)
    t.add(thump(0.16, 140, 60, 0.05), 0, 0.5)
    # splintering, then scattering debris
    t.add(grains(0.36, r, 34, (0.004, 0.016), (1400, 7000), 5.0,
                 density=lambda u: u ** 1.5), 0.01, 0.3)
    t.add(grains(0.3, r, 16, (0.006, 0.02), (500, 2200), 4.0,
                 density=lambda u: u ** 0.9, win=(0.2, 1.0)), 0.12, 0.2)
    y = hp(t.out(), 110.0) * seg(d, [(0, 1), (0.82, 1), (d, 0.2)])
    return reverb(y, 0.2, 0.3, 0.6, 5000, "crate")


@sfx("crate_hit")
def _(r, d=0.18):
    t = Track(dur=d)
    t.add(metal(0.12, [(185, 1.0, 1.0), (330, 0.65, 0.8), (520, 0.35, 0.6),
                       (900, 0.15, 0.4)], 0.035, r, 0.02), 0, 1.0)
    t.add(nburst(r, 0.05, 2600, 700, 1.0, 0.012, mode="lp", slope=-0.6), 0, 0.45)
    t.add(thump(0.1, 115, 70, 0.03), 0, 0.4)
    return hp(t.out(), 90.0)


@sfx("pickup_weapon")
def _(r, d=0.45):
    t = Track(dur=d)
    t.add(click(r, 0.012, 6000, 0.0012), 0, 0.5)
    t.add(nburst(r, 0.05, 4000, 1600, 2.5, 0.012), 0, 0.6)
    t.add(metal(0.14, [(2650, 1.0, 1.0), (4120, 0.5, 0.7), (5900, 0.22, 0.5)],
                0.03, r, 0.015), 0.002, 0.45)
    t.add(metal(0.12, [(1750, 1.0, 1.0), (2810, 0.4, 0.6)], 0.025, r, 0.015), 0.085, 0.3)
    # rising confirm: two bell notes
    for at, f, g in ((0.14, 880.0, 0.55), (0.25, 1318.5, 0.6)):
        bell = metal(0.3, [(f, 1.0, 1.0), (f * 2.0, 0.35, 0.65), (f * 3.01, 0.14, 0.4),
                           (f * 4.2, 0.07, 0.3)], 0.13)
        bell += 0.5 * sine(f, 0.3) * ad(0.3, 0.004, 0.1)
        t.add(bell, at, g)
    y = hp(t.out(), 200.0)
    return reverb(y, 0.22, 0.4, 0.8, 7000, "pkw")


@sfx("pickup_ammo")
def _(r, d=0.3):
    t = Track(dur=d)
    for i in range(9):
        at = r.uniform(0.0, 0.17)
        f = float(np.exp(r.uniform(np.log(2200), np.log(5600))))
        t.add(metal(0.05, [(f, 1.0, 1.0), (f * 1.58, 0.4, 0.6)], 0.008, r, 0.02),
              at, r.uniform(0.3, 0.8))
    t.add(nburst(r, 0.07, 3000, 900, 1.6, 0.02), 0, 0.3)
    blip = sine(seg(0.12, [(0, 700), (0.12, 1060)]), 0.12) * ad(0.12, 0.004, 0.045)
    blip += 0.3 * tri(seg(0.12, [(0, 1400), (0.12, 2120)]), 0.12) * ad(0.12, 0.004, 0.035)
    t.add(blip, 0.11, 0.5)
    y = hp(t.out(), 300.0)
    return reverb(y, 0.14, 0.2, 0.4, 8000, "pka")


@sfx("pickup_health")
def _(r, d=0.55):
    t = Track(dur=d)
    for at, f, g in ((0.0, 587.33, 0.75), (0.17, 880.0, 0.85)):
        warm = (sine(f, 0.42) * 1.0 + tri(f * 2, 0.42) * 0.3 + sine(f * 3.0, 0.42) * 0.12)
        warm *= ad(0.42, 0.016, 0.18, 1.2)
        shim = (sine(f * 4.02, 0.42) * 0.09 + sine(f * 6.03, 0.42) * 0.05) \
            * ad(0.42, 0.03, 0.12) * (0.7 + 0.3 * lfo(0.42, 7.0))
        t.add(lp(warm + shim, 7000.0), at, g)
    y = hp(chorus(t.out(), 0.0022, 0.6, 2, 0.3), 180.0)
    return reverb(y, 0.3, 0.5, 1.0, 8000, "pkh")


@sfx("flashlight_click")
def _(r, d=0.16):
    t = Track(dur=d)
    for at, g, f in ((0.0, 1.0, 1900), (0.028, 0.5, 2500)):
        t.add(click(r, 0.008, f * 2.2, 0.0006, 0.8), at, g * 0.8)
        t.add(nburst(r, 0.02, f * 1.6, f * 0.7, 3.0, 0.004), at, g)
    buzz = square(118.0, 0.1) * ad(0.1, 0.004, 0.03) * 0.06
    buzz += hp(noise(0.1, r), 6000.0) * ad(0.1, 0.004, 0.025) * 0.05
    t.add(buzz, 0.03, 1.0)
    return hp(t.out(), 400.0)


@sfx("torch_light")
def _(r, d=0.5):
    t = Track(dur=d)
    wh = lp(tilt_noise(0.4, r, -0.6), seg(0.4, [(0, 300), (0.12, 1500), (0.4, 500)]), 1.0)
    t.add(wh * swell(0.4, 0.22, 1.5), 0, 1.0)
    t.add(sine(expramp(0.35, 80, 45, 0.14), 0.35) * swell(0.35, 0.2, 1.4), 0, 0.5)
    t.add(bp(noise(0.3, r), 2600.0, 2.0) * swell(0.3, 0.15, 2.0), 0.01, 0.25)
    t.add(grains(0.35, r, 14, (0.004, 0.014), (1500, 6000), 4.5,
                 density=lambda u: u ** 0.7, win=(0.25, 1.0)), 0.14, 0.16)
    y = hp(t.out(), 60.0) * seg(d, [(0, 1), (0.8, 1), (d, 0.25)])
    return reverb(y, 0.18, 0.3, 0.6, 4000, "torch")


# --- UI --------------------------------------------------------------------

@sfx("ui_hover")
def _(r, d=0.08):
    t = Track(dur=d)
    t.add(sine(1760.0, 0.06) * ad(0.06, 0.0008, 0.014), 0, 0.5)
    t.add(sine(2640.0, 0.05) * ad(0.05, 0.0008, 0.009), 0, 0.2)
    t.add(lp(hp(noise(0.03, r), 2500.0), 7000.0) * ad(0.03, 0.0005, 0.006), 0, 0.35)
    y = lp(hp(t.out(), 600.0), 9000.0)
    return reverb(y, 0.12, 0.08, 0.2, 9000, "uih")


@sfx("ui_click")
def _(r, d=0.14):
    t = Track(dur=d)
    t.add(sine(1240.0, 0.07) * ad(0.07, 0.0008, 0.018), 0, 0.8)
    t.add(sine(2480.0, 0.06) * ad(0.06, 0.0008, 0.012), 0, 0.35)
    t.add(sine(3720.0, 0.05) * ad(0.05, 0.0006, 0.007), 0, 0.12)
    t.add(bp(noise(0.05, r), 5200.0, 1.6) * ad(0.05, 0.0005, 0.008), 0, 0.3)
    y = lp(hp(t.out(), 500.0), 11000.0)
    return reverb(y, 0.14, 0.12, 0.25, 9000, "uic")


@sfx("ui_back")
def _(r, d=0.14):
    t = Track(dur=d)
    f = seg(0.08, [(0, 760), (0.08, 620)])
    t.add(sine(f, 0.08) * ad(0.08, 0.001, 0.02), 0, 0.85)
    t.add(sine(f * 2, 0.08) * ad(0.08, 0.001, 0.012), 0, 0.3)
    t.add(bp(noise(0.04, r), 3000.0, 1.8) * ad(0.04, 0.0005, 0.006), 0, 0.2)
    y = lp(hp(t.out(), 300.0), 8000.0)
    return reverb(y, 0.12, 0.12, 0.25, 7000, "uib")


# --- stings ----------------------------------------------------------------

@sfx("wave_warn")
def _(r, d=1.2):
    t = Track(dur=d)
    env = swell(d, 0.62, 1.6)
    for f, g in ((73.42, 1.0), (110.0, 0.6), (77.78, 0.35)):   # D2, A2, Eb2 (menace)
        v = detune_stack(saw, f, d, cents=(-11, -4, 5, 12))
        v = svf(v, seg(d, [(0, 180), (0.7, 1700), (d, 500)]), 1.3, "lp")
        t.add(shape(v, 0.45) * env, 0, g)
    t.add(sine(expramp(d, 55, 41, 0.6), d) * env, 0, 0.7)
    t.add(bp(noise(d, r), seg(d, [(0, 600), (d, 2400)]), 1.2) * swell(d, 0.7, 2.0), 0, 0.12)
    t.add(thump(0.4, 110, 42, 0.14), 0.0, 0.35)
    y = hp(t.out(), 45.0)
    return reverb(y, 0.34, 0.8, 1.6, 2600, "warn")


def _bell(f, d, tau, inharm=1.0):
    parts = [(f, 1.0, 1.0), (f * 2.0 * inharm, 0.42, 0.72), (f * 3.01 * inharm, 0.2, 0.5),
             (f * 4.16 * inharm, 0.1, 0.36), (f * 5.43 * inharm, 0.05, 0.26)]
    y = metal(d, parts, tau)
    return y + 0.45 * sine(f, d) * ad(d, 0.006, tau * 0.7)


@sfx("dawn_chime")
def _(r, d=2.6):
    t = Track(dur=d)
    notes = [(0.0, 587.33, 0.9), (0.12, 739.99, 0.75), (0.26, 880.0, 0.8),
             (0.46, 1174.66, 0.6), (0.7, 1479.98, 0.4)]
    for at, f, g in notes:
        t.add(_bell(f, 2.0, 0.85) * seg(2.0, [(0, 0), (0.05, 1), (2.0, 0.0)]), at, g)
    shim = np.zeros(ns(d))
    for f, g in ((2349.3, 0.1), (2959.96, 0.07), (3520.0, 0.05)):
        shim += g * sine(f * (1 + 0.0012 * np.sin(2 * np.pi * 5.3 * tt(d))), d)
    t.add(shim * swell(d, 0.5, 1.3), 0.1, 0.5)
    pad = np.zeros(ns(2.4))
    for f in (293.66, 440.0, 587.33, 739.99):
        pad += detune_stack(tri, f, 2.4, cents=(-6, 6)) * 0.25
    t.add(lp(pad, 5000.0) * swell(2.4, 0.45, 1.4), 0.05, 0.3)
    y = hp(chorus(t.out(), 0.003, 0.4, 2, 0.35), 160.0)
    y = reverb(y, 0.42, 1.1, 2.4, 7000, "dawnch")
    return y * seg(d, [(0, 1), (0.85, 1), (d, 0.0)])


@sfx("victory_sting")
def _(r, d=3.8):
    t = Track(dur=d)
    # Bb -> A -> D major
    chords = [(0.0, 1.05, [116.54, 233.08, 349.23, 466.16]),      # Bb
              (1.05, 0.8, [110.0, 220.0, 329.63, 440.0]),         # A
              (1.85, 1.95, [146.83, 293.66, 440.0, 587.33, 880.0])]  # D major
    for at, ln, notes in chords:
        bus = np.zeros(ns(ln + 0.6))
        for i, f in enumerate(notes):
            v = detune_stack(saw, f, ln + 0.6, cents=(-7, -2, 3, 9))
            v = svf(v, seg(ln + 0.6, [(0, 500), (ln * 0.5, 2600), (ln + 0.6, 1400)]), 1.1, "lp")
            v *= adsr(ln + 0.6, 0.09, 0.2, ln * 0.6, 0.45, 0.8)
            bus += v / len(notes) * (1.0 - 0.1 * i)
        t.add(lp(bus, 6000.0), at, 0.85)
    t.add(thump(0.5, 110, 44, 0.16, drive=0.2), 0.0, 0.7)
    t.add(thump(0.5, 120, 48, 0.16, drive=0.2), 1.85, 0.8)
    for at, f, g in ((1.9, 1174.66, 0.5), (2.1, 1479.98, 0.4), (2.35, 1760.0, 0.33),
                     (2.6, 2349.32, 0.25)):
        t.add(_bell(f, 1.3, 0.5), at, g)
    rise = bp(noise(1.8, r), seg(1.8, [(0, 500), (1.8, 5000)]), 1.0) * swell(1.8, 0.95, 2.4)
    t.add(rise, 0.05, 0.1)
    y = hp(chorus(t.out(), 0.0035, 0.35, 3, 0.4), 55.0)
    y = reverb(y, 0.34, 1.0, 2.2, 6000, "vict")
    return softclip(y * 1.1, 1.2) * seg(d, [(0, 1), (0.9, 1), (d, 0.0)])


@sfx("defeat_sting")
def _(r, d=3.2):
    t = Track(dur=d)
    # D3 -> Bb2 -> A2, settling on a hollow D1/D2 drone
    for at, ln, notes, g in ((0.0, 1.0, [146.83, 220.0, 349.23], 0.9),
                             (0.95, 0.9, [116.54, 174.61, 293.66], 0.8),
                             (1.8, 1.4, [110.0, 164.81, 261.63], 0.7)):
        bus = np.zeros(ns(ln + 0.7))
        for f in notes:
            v = detune_stack(saw, f, ln + 0.7, cents=(-9, -3, 4, 10))
            v = svf(v, seg(ln + 0.7, [(0, 900), (ln, 420), (ln + 0.7, 260)]), 1.0, "lp")
            v *= adsr(ln + 0.7, 0.12, 0.25, ln * 0.5, 0.5, 0.75)
            bus += v / len(notes)
        t.add(bus, at, g)
    drone = (saw(36.71, 1.6) * 0.5 + sine(73.42, 1.6) * 0.8 + sine(36.71, 1.6) * 0.6)
    drone = lp(drone, seg(1.6, [(0, 700), (1.6, 180)]), 1.0)
    t.add(drone * seg(1.6, [(0, 0), (0.25, 1), (1.1, 0.8), (1.6, 0)]), 1.6, 0.6)
    t.add(thump(0.6, 95, 36, 0.2), 0.0, 0.6)
    t.add(thump(0.5, 80, 32, 0.18), 1.8, 0.4)
    y = hp(t.out(), 34.0)
    y = reverb(y, 0.38, 1.2, 2.4, 2200, "defeat")
    return y * seg(d, [(0, 1), (0.88, 1), (d, 0.0)])


@sfx("heartbeat")
def _(r, d=0.7):
    t = Track(dur=d)
    for at, g, f0, f1 in ((0.0, 1.0, 62, 33), (0.225, 0.68, 56, 30)):
        t.add(thump(0.2, f0, f1, 0.058, atk=0.004), at, g)
        t.add(lp(noise(0.09, r), 240.0) * ad(0.09, 0.006, 0.03), at, g * 0.25)
    return lp(hp(t.out(), 28.0), 900.0)


# --- seamless loops --------------------------------------------------------

@sfx("wind_loop")
def _(r, d=6.0):
    # Everything periodic over d: circular FFT filtering + LFOs snapped to 1/d.
    base = tilt_noise(d, r, -1.1)
    body = fft_filter(base, "lp", 700.0, 2)
    body = fft_filter(body, "hp", 90.0, 1)
    swl = 0.35 + 0.65 * (lfo(d, 1 / d, 1.0) * 0.5 + lfo(d, 2 / d, 1.0, 0.31) * 0.3
                         + lfo(d, 3 / d, 1.0, 0.67) * 0.2)
    gust = fft_filter(tilt_noise(d, rng("windg"), -1.0), "bp", 1100.0, 2, 1.0)
    gustenv = (lfo(d, 1 / d, 1.0, 0.18) ** 2) * 0.7 + 0.3 * lfo(d, 5 / d, 1.0, 0.5) ** 2
    whistle = fft_filter(tilt_noise(d, rng("windw"), -0.2), "bp", 2000.0, 3, 2.0)
    low = fft_filter(tilt_noise(d, rng("windl"), -1.8), "lp", 150.0, 2)
    y = body * swl + 0.75 * gust * gustenv + 0.22 * whistle * gustenv + 0.3 * low
    y = fft_filter(y, "hp", 80.0, 2)
    return reverb(y, 0.25, 0.9, 2.0, 2600, "wind", circular=True)


@sfx("night_amb_loop")
def _(r, d=8.0):
    t = Track(dur=d)
    # low drone from harmonics whose periods divide d exactly
    for f, g in ((36.0, 1.0), (54.0, 0.5), (72.0, 0.3), (108.5, 0.12)):
        fq = quantize_freq(f, d)
        am = 0.75 + 0.25 * lfo(d, quantize_freq(0.37, d), 1.0, 0.2)
        t.add(sine(fq, d) * am, 0, g * 0.5)
    hiss = fft_filter(tilt_noise(d, r, -1.3), "bp", 420.0, 2, 0.5)
    t.add(hiss * (0.5 + 0.5 * lfo(d, 2 / d, 1.0, 0.4)), 0, 0.1)
    # faint crickets: short high chirp clusters, wrapped
    cr = rng("crickets")
    for i in range(16):
        at = cr.uniform(0, d)
        f = cr.uniform(4200, 5600)
        cl = Track(dur=0.5)
        for k in range(cr.integers(3, 6)):
            ch = bp(noise(0.03, cr), f, 14.0) * ad(0.03, 0.002, 0.008)
            cl.add(ch, 0.055 * k, 1.0)
        t.add(cl.out(), at, cr.uniform(0.01, 0.035), wrap=True)
    # two distant creaks
    ck = rng("creak")
    for at, f0, f1 in ((2.9, 300, 420), (6.4, 240, 330)):
        ln = 0.7
        cre = bp(noise(ln, ck), seg(ln, [(0, f0), (ln, f1)]), 13.0) * swell(ln, 0.4, 1.6)
        cre += 0.4 * sine(seg(ln, [(0, f0 * 1.5), (ln, f1 * 1.6)]), ln) * swell(ln, 0.45, 2.0)
        t.add(lp(cre, 2200.0), at, 0.06, wrap=True)
    y = fft_filter(t.out(), "hp", 28.0, 2)
    return reverb(y, 0.3, 1.2, 2.4, 2000, "night", circular=True)


@sfx("fire_loop")
def _(r, d=3.0):
    t = Track(dur=d)
    bed = fft_filter(tilt_noise(d, r, -0.7), "bp", 900.0, 2, 1.0)
    bed *= 0.55 + 0.45 * (lfo(d, 3 / d, 1.0) * 0.5 + lfo(d, 7 / d, 1.0, 0.4) * 0.5)
    t.add(bed, 0, 0.3)
    roar = fft_filter(tilt_noise(d, rng("fireroar"), -1.6), "lp", 300.0, 2)
    roar = fft_filter(roar, "hp", 150.0, 1)
    t.add(roar * (0.6 + 0.4 * lfo(d, 2 / d, 1.0, 0.7)), 0, 0.3)
    cr = rng("firecrack")
    for i in range(130):
        at = cr.uniform(0, d)
        gd = cr.uniform(0.003, 0.016)
        f = float(np.exp(cr.uniform(np.log(1200), np.log(7000))))
        g = bp(noise(gd, cr), f, cr.uniform(3.0, 9.0)) * ad(gd, 0.0004, gd * 0.3)
        t.add(g, at, cr.uniform(0.05, 1.0) ** 2, wrap=True)
    # a few bigger pops
    for i in range(7):
        at = cr.uniform(0, d)
        pop = nburst(cr, 0.05, 2600, 700, 2.0, 0.012)
        pop += 0.5 * thump(0.05, 180, 90, 0.015)
        t.add(pop, at, cr.uniform(0.25, 0.6), wrap=True)
    y = fft_filter(t.out(), "hp", 150.0, 2)
    return reverb(y, 0.14, 0.3, 0.8, 5000, "fire", circular=True)


# ---------------------------------------------------------------------------
# 8. music
# ---------------------------------------------------------------------------

def note(semis_from_d3: float) -> float:
    """D3 = 146.832 Hz as the reference."""
    return 146.8324 * 2 ** (semis_from_d3 / 12.0)


# scale degrees, measured in semitones from D3
D, E, F, G, A, Bb, C, Cs, Fs, B = 0, 2, 3, 5, 7, 8, 10, 11, 4, 9


class Bus:
    """Stereo mix bus with a wrapping (loop-safe) placement helper."""

    def __init__(self, n: int):
        self.n = n
        self.l = np.zeros(n)
        self.r = np.zeros(n)

    def add(self, x: np.ndarray, at_samples: int, gain: float = 1.0, pan: float = 0.0):
        i = int(at_samples) % self.n
        if len(x) > self.n:                       # fold overlong material
            k = len(x) // self.n + 1
            x = np.pad(x, (0, k * self.n - len(x))).reshape(k, self.n).sum(axis=0)
        gl = gain * math.cos((pan + 1) * math.pi / 4) * math.sqrt(2) * 0.707
        gr = gain * math.sin((pan + 1) * math.pi / 4) * math.sqrt(2) * 0.707
        end = i + len(x)
        if end <= self.n:
            self.l[i:end] += gl * x
            self.r[i:end] += gr * x
        else:                                     # tail wraps to the loop head
            a = self.n - i
            self.l[i:] += gl * x[:a]
            self.r[i:] += gr * x[:a]
            self.l[:end - self.n] += gl * x[a:]
            self.r[:end - self.n] += gr * x[a:]


def tiled(chunk: np.ndarray, total: int) -> np.ndarray:
    k = total // len(chunk) + 1
    return np.tile(chunk, k)[:total]


# --- instruments -----------------------------------------------------------

def inst_drone(dur: float, root: float, bright: float = 1.0) -> np.ndarray:
    """Low detuned saw drone, rendered as a periodic chunk (freqs quantised)."""
    out = np.zeros(ns(dur))
    for c, g in ((-11, 1.0), (-4, 0.9), (3, 0.9), (10, 0.8), (-1200 + 2, 0.7)):
        f = quantize_freq(root * 2 ** (c / 1200.0), dur)
        out += g * saw(f, dur, ph0=0.13 * g, cap=28)
    out /= 4.4
    # The drone is tiled, so every stage must be circular: a time-domain filter
    # would leave a transient at each tile boundary. Crossfade two circularly
    # filtered versions with a loop-locked LFO to get the slow brightness move.
    dark = fft_filter(out, "lp", 180.0, 2)
    lit = fft_filter(out, "lp", 180.0 + 300.0 * bright, 2)
    mod = lfo(dur, quantize_freq(0.07, dur), 1.0)
    out = dark * (1.0 - mod) + lit * mod
    sub = sine(quantize_freq(root * 0.5, dur), dur) * 0.55
    return out + sub


def inst_bass(f: float, dur: float, accent: float = 1.0) -> np.ndarray:
    """Plucky filtered synth bass for the dotted ostinato."""
    n = ns(dur)
    v = 0.65 * saw(f, dur, cap=40) + 0.45 * square(f * 0.5, dur, cap=30)
    env = ad(dur, 0.004, dur * 0.4, 0.8)
    fc = expramp(dur, 900 + 1500 * accent, 160, dur * 0.25)
    v = svf(v, fc, 2.2, "lp") * env
    v += 0.5 * sine(expramp(dur, f * 1.6, f, 0.02), dur) * ad(dur, 0.003, dur * 0.3)
    return shape(v * 0.8, 0.25)


def inst_pad(dur: float, freqs, bright: float = 1.0, seed: str = "pad"):
    """Cold reverberant pad; returns (L, R) with chorus width."""
    out = np.zeros(ns(dur))
    for i, f in enumerate(freqs):
        fq = quantize_freq(f, dur)
        v = 0.6 * saw(fq, dur, ph0=0.2 * i, cap=24) + 0.5 * tri(fq * 1.00058, dur, ph0=0.4 * i)
        out += v / len(freqs)
    fc = 500 + 1600 * bright + 350 * lfo(dur, quantize_freq(0.09, dur), 1.0)
    out = svf(out, fc, 0.9, "lp")
    out = fft_filter(out, "hp", 150.0, 1)
    l = chorus(out, 0.004, 0.21, 2, 0.5, loopdur=dur)
    rr = chorus(out, 0.0045, 0.26, 2, 0.5, loopdur=dur)
    return l, rr


def inst_bell(f: float, dur: float, tau: float = 0.9, hollow: float = 1.0) -> np.ndarray:
    parts = [(f, 1.0, 1.0), (f * 2.76 * hollow, 0.3, 0.6), (f * 5.4 * hollow, 0.12, 0.4),
             (f * 8.9 * hollow, 0.05, 0.25)]
    y = metal(dur, parts, tau)
    y += 0.5 * sine(f, dur) * ad(dur, 0.004, tau * 0.6)
    y += 0.25 * sine(f * 2, dur) * ad(dur, 0.004, tau * 0.35)
    return fft_filter(y, "hp", 200.0, 1)


def inst_pluck(f: float, dur: float) -> np.ndarray:
    y = tri(f, dur) * 0.7 + saw(f, dur, cap=20) * 0.3
    y = svf(y, expramp(dur, 3200, 500, dur * 0.2), 1.4, "lp")
    return y * ad(dur, 0.002, dur * 0.3)


def inst_tom(dur: float, f0: float, f1: float, r: np.random.Generator) -> np.ndarray:
    y = thump(dur, f0, f1, dur * 0.3, atk=0.002)
    y += 0.3 * lp(noise(dur, r), 1200.0) * ad(dur, 0.002, dur * 0.1)
    return fft_filter(y, "hp", 45.0, 1)


def inst_kick(dur: float, r: np.random.Generator) -> np.ndarray:
    y = sine(expramp(dur, 150, 45, 0.045), dur) * ad(dur, 0.001, 0.1, 0.6)
    cl = np.zeros(ns(dur))
    k = min(ns(0.02), ns(dur))
    cl[:k] = 0.33 * (lp(noise(0.02, r), 3000.0) * ad(0.02, 0.0004, 0.006))[:k]
    return shape(y, 0.2) + cl


def inst_snare(dur: float, r: np.random.Generator) -> np.ndarray:
    body = (sine(205.0, dur) * 0.5 + sine(298.0, dur) * 0.3) * ad(dur, 0.001, 0.045)
    nz = bp(noise(dur, r), 2100.0, 0.9) * ad(dur, 0.001, 0.075, 0.7)
    return fft_filter(body + 1.1 * nz, "hp", 180.0, 1)


def inst_hat(dur: float, r: np.random.Generator, open_: float = 0.0) -> np.ndarray:
    nz = hp(noise(dur, r), 7000.0, 0.8)
    nz += 0.4 * bp(noise(dur, r), 11000.0, 1.2)
    return nz * ad(dur, 0.0004, 0.012 + 0.09 * open_)


def inst_shaker(dur: float, r: np.random.Generator) -> np.ndarray:
    nz = bp(noise(dur, r), 5200.0, 1.0) * ad(dur, 0.004, 0.035)
    return nz


def noise_sweep(dur: float, f0: float, f1: float, r: np.random.Generator,
                q: float = 1.2) -> np.ndarray:
    x = tilt_noise(dur, r, -0.6)
    y = svf(x, seg(dur, [(0, f0), (dur, f1)]), q, "bp")
    return y * swell(dur, 0.72, 1.8)


# --- music_night -----------------------------------------------------------

def build_music_night():
    BARS = 32                     # 32 bars @84bpm = 91.4286 s, sample-exact loop
    n = int(round(BARS * SPBAR))
    bus = Bus(n)
    r = rng("night")

    # chord plan, 4 bars each
    prog = [
        [D, F, A], [D, F, A], [Bb, D, F], [G, Bb, D],
        [D, F, A], [D, F, A], [Bb, D, F], [A, Cs, E],
    ]
    bar_root = []
    for ch in prog:
        bar_root += [ch[0]] * 4

    def intensity(bar):
        # periodic over the loop so the seam is consistent
        return 0.5 - 0.5 * math.cos(2 * math.pi * bar / BARS)

    # 1. drone (2-bar periodic chunk, tiled)
    chunk_dur = 2 * SPBAR / SR
    dr = inst_drone(chunk_dur, note(D - 12), bright=0.8)
    dr_tiled = tiled(dr, n)
    bus.add(fft_filter(dr_tiled, "hp", 32.0, 1), 0, 0.3, -0.12)
    dr2 = inst_drone(chunk_dur, note(D - 12) * 1.0015, bright=0.55)
    bus.add(fft_filter(tiled(dr2, n), "hp", 32.0, 1), int(SPB * 0.5), 0.22, 0.14)

    # 2. pad, one 4-bar render per chord
    for ci, ch in enumerate(prog):
        ln = 4 * SPBAR / SR
        rel = 0.9                      # release overlaps the next chord (wraps)
        inten = intensity(ci * 4)
        freqs = [note(ch[0] - 12), note(ch[1]), note(ch[2]), note(ch[0] + 12),
                 note(ch[1] + 12)]
        pl, pr = inst_pad(ln + rel, freqs, bright=0.35 + 0.5 * inten, seed=f"pad{ci}")
        env = seg(ln + rel, [(0, 0.0), (0.7, 1.0), (ln, 0.95), (ln + rel, 0.0)])
        g = 0.17 + 0.1 * inten
        bus.add(pl * env, int(ci * 4 * SPBAR), g, -0.55)
        bus.add(pr * env, int(ci * 4 * SPBAR), g, 0.55)

    # 3. dotted synth-bass ostinato: 16ths at 0,3,6,9,12 of every bar
    pat = [0, 3, 6, 9, 12]
    melo = {  # per-bar-in-4 scale degree offsets for colour
        0: [0, 0, 0, 3, 0], 1: [0, 0, 5, 3, 0], 2: [0, 0, 0, -2, 0], 3: [0, 3, 0, 5, 7],
    }
    for bar in range(BARS):
        root = bar_root[bar]
        inten = intensity(bar)
        offs = melo[bar % 4]
        for i, step in enumerate(pat):
            at = int(bar * SPBAR + step * SPB / 4)
            semis = root - 24 + offs[i]
            ln = (3 if i < 4 else 4) * (SPB / 4) / SR * 0.95
            accent = 1.0 if step == 0 else (0.55 if i % 2 else 0.4)
            v = inst_bass(note(semis), ln, accent * (0.6 + 0.4 * inten))
            bus.add(v, at, 0.3 * (0.85 + 0.15 * accent), -0.05)

    # 4. sparse hollow bell / plucked motif
    motif = [  # (bar, 16th, degree)
        (1, 8, A), (1, 12, F), (2, 0, D + 12), (3, 6, C), (3, 10, A),
        (5, 8, A), (6, 0, F + 12), (6, 10, D + 12), (7, 4, Bb), (7, 12, A),
        (9, 8, A), (9, 12, C + 12), (10, 0, D + 12), (11, 6, Bb), (11, 10, G),
        (13, 8, D + 12), (14, 0, A + 12), (14, 10, F + 12), (15, 4, E + 12), (15, 12, Cs + 12),
    ]
    for (bar, step, deg) in motif:
        for rep in range(2):                     # the 16-bar phrase plays twice
            b = bar + rep * 16
            inten = intensity(b)
            at = int(b * SPBAR + step * SPB / 4)
            ln = 2.2
            y = inst_bell(note(deg), ln, tau=0.75, hollow=1.0)
            bus.add(y, at, 0.1 + 0.07 * inten, -0.3 + 0.6 * ((bar * 7 + step) % 5) / 4.0)
            if rep == 1:
                y2 = inst_pluck(note(deg + 12), 0.7)
                bus.add(y2, at + int(SPB / 2), 0.05 * inten, 0.35)

    # 5. soft toms every other bar
    for bar in range(0, BARS, 2):
        inten = intensity(bar)
        bus.add(inst_tom(0.55, 118, 56, r), int(bar * SPBAR), 0.3, -0.18)
        bus.add(inst_tom(0.4, 92, 46, r), int(bar * SPBAR + 2.5 * SPB), 0.2 + 0.1 * inten, 0.2)
        if inten > 0.45:
            bus.add(inst_tom(0.3, 150, 80, r), int(bar * SPBAR + 3.5 * SPB), 0.12 * inten, 0.3)

    # 6. filtered-noise wind sweeps every 8 bars
    for k in range(4):
        at = int((k * 8 + 6) * SPBAR)
        ln = 2 * SPBAR / SR
        up = k % 2 == 0
        sw = noise_sweep(ln, 300 if up else 4200, 4200 if up else 300, rng(f"nsw{k}"))
        bus.add(fft_filter(sw, "hp", 160.0, 1), at, 0.085, -0.4 if up else 0.4)

    # 7. shaker pulse in the dense half only
    for bar in range(BARS):
        inten = intensity(bar)
        if inten < 0.5:
            continue
        for step in range(0, 16, 2):
            if (step // 2) % 4 == 3:
                continue
            at = int(bar * SPBAR + step * SPB / 4)
            g = 0.035 * (inten - 0.5) * 2 * (1.0 if step % 4 == 0 else 0.6)
            bus.add(inst_shaker(0.09, r), at, g, 0.45)

    # 8. busses -> reverb (circular so the tails cross the loop point)
    l = reverb(bus.l, 0.3, 1.4, 2.6, 2600, "nightrvL", circular=True)
    rr = reverb(bus.r, 0.3, 1.45, 2.6, 2600, "nightrvR", circular=True)
    l = fft_filter(l, "hp", 30.0, 2)
    rr = fft_filter(rr, "hp", 30.0, 2)
    return l, rr


# --- music_dawn ------------------------------------------------------------

def build_music_dawn():
    BARS = 16                     # 45.714 s, sample-exact
    n = int(round(BARS * SPBAR))
    bus = Bus(n)
    r = rng("dawn")

    # D major, 2 bars per chord, landing back on D
    prog = [[D, Fs, A], [A - 12, Cs, E], [B - 12, D, Fs], [G - 12, B - 12, D],
            [D, Fs, A], [A - 12, Cs, E], [G - 12, B - 12, D], [A - 12, Cs, E]]

    def inten(bar):
        return min(1.0, 0.25 + 0.75 * bar / (BARS - 2))

    # warm pad
    for ci, ch in enumerate(prog):
        ln = 2 * SPBAR / SR
        rel = 0.8
        k = inten(ci * 2)
        freqs = [note(ch[0] - 12), note(ch[0]), note(ch[1]), note(ch[2]),
                 note(ch[1] + 12)]
        pl, pr = inst_pad(ln + rel, freqs, bright=0.55 + 0.45 * k, seed=f"dpad{ci}")
        env = seg(ln + rel, [(0, 0.0), (0.45, 1.0), (ln, 0.95), (ln + rel, 0.0)])
        bus.add(pl * env, int(ci * 2 * SPBAR), 0.2 + 0.06 * k, -0.6)
        bus.add(pr * env, int(ci * 2 * SPBAR), 0.2 + 0.06 * k, 0.6)
        # sustained low root
        bass = inst_bass(note(ch[0] - 24), ln * 0.92, 0.5)
        bus.add(bass, int(ci * 2 * SPBAR), 0.22)

    # rising arpeggio, 16ths, two bars per chord
    for ci, ch in enumerate(prog):
        tones = [ch[0], ch[1], ch[2], ch[0] + 12, ch[1] + 12, ch[2] + 12, ch[0] + 24]
        for step in range(32):
            k = inten(ci * 2 + step // 16)
            deg = tones[step % len(tones)] + (12 if step >= 16 else 0)
            at = int(ci * 2 * SPBAR + step * SPB / 4)
            ln = 0.42
            y = inst_pluck(note(deg), ln)
            g = 0.075 * (0.55 + 0.45 * k) * (1.0 if step % 4 == 0 else 0.7)
            bus.add(y, at, g, -0.4 + 0.8 * ((step % 8) / 7.0))

    # shimmering high bells on every bar, brighter as it builds
    for bar in range(BARS):
        ch = prog[(bar // 2) % len(prog)]
        k = inten(bar)
        deg = [ch[2] + 24, ch[1] + 24, ch[0] + 36][bar % 3]
        y = inst_bell(note(deg), 2.6, tau=1.1, hollow=0.55)
        bus.add(y, int(bar * SPBAR), 0.055 + 0.05 * k, 0.25 if bar % 2 else -0.25)

    # light driving kick & snare; enters from bar 2, hats from bar 4
    for bar in range(BARS):
        k = inten(bar)
        if bar >= 2:
            for beat in (0, 2):
                bus.add(inst_kick(0.3, r), int(bar * SPBAR + beat * SPB), 0.52)
            if bar >= 6 and bar % 4 == 3:
                bus.add(inst_kick(0.26, r), int(bar * SPBAR + 3.5 * SPB), 0.3)
        if bar >= 4:
            for beat in (1, 3):
                bus.add(inst_snare(0.22, r), int(bar * SPBAR + beat * SPB), 0.3 * (0.6 + 0.4 * k))
        if bar >= 4:
            for step in range(0, 16, 2):
                g = 0.075 * k * (1.0 if step % 4 == 0 else 0.55)
                bus.add(inst_hat(0.1, r, 0.0), int(bar * SPBAR + step * SPB / 4), g, 0.3)
            if bar % 4 == 3:
                bus.add(inst_hat(0.3, r, 1.0), int(bar * SPBAR + 14 * SPB / 4), 0.07 * k, 0.35)

    # sunrise swell into every 8-bar phrase
    for k in range(2):
        ln = 2 * SPBAR / SR
        sw = noise_sweep(ln, 400, 6000, rng(f"dsw{k}"), 1.0)
        bus.add(fft_filter(sw, "hp", 500.0, 1), int((k * 8 + 6) * SPBAR), 0.07, 0.0)

    l = reverb(bus.l, 0.26, 1.1, 2.4, 6500, "dawnrvL", circular=True)
    rr = reverb(bus.r, 0.26, 1.15, 2.4, 6500, "dawnrvR", circular=True)
    l = fft_filter(l, "hp", 32.0, 2)
    rr = fft_filter(rr, "hp", 32.0, 2)
    return l, rr


MUSIC = {"music_night": build_music_night, "music_dawn": build_music_dawn}


# ---------------------------------------------------------------------------
# 9. main
# ---------------------------------------------------------------------------

def main(argv):
    os.makedirs(OUT, exist_ok=True)
    only = set(a for a in argv if not a.startswith("-"))
    sfx_specs = MANIFEST["audio"]["sfx"]
    music_specs = MANIFEST["audio"]["music"]

    missing = [s["key"] for s in sfx_specs if s["key"] not in SFX]
    if missing:
        print("!! no recipe for:", ", ".join(missing), file=sys.stderr)

    nwritten = 0
    for spec in sfx_specs:
        key, dur = spec["key"], float(spec["dur"])
        if (only and key not in only) or key not in SFX:
            continue
        x = SFX[key](rng(key), dur) if _takes_dur(SFX[key]) else SFX[key](rng(key))
        write_sfx(key, x, dur, loop=key in LOOPS)
        nwritten += 1
        print(f"  sfx  {key:<20s} {dur:5.2f}s")

    for spec in music_specs:
        key = spec["key"]
        if only and key not in only:
            continue
        l, rr = MUSIC[key]()
        write_music(key, l, rr)
        nwritten += 1
        print(f"  mus  {key:<20s} {len(l) / SR:6.2f}s  (m4a + ogg)")

    print(f"audio written: {nwritten}")


def _takes_dur(fn) -> bool:
    try:
        return fn.__code__.co_argcount >= 2
    except AttributeError:
        return False


if __name__ == "__main__":
    main(sys.argv[1:])
