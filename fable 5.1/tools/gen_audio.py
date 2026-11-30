#!/usr/bin/env python3
"""
OPG procedural audio generator.

Synthesises every SFX / music / ambience file listed in src/config.js (SFX and
MUSIC maps) from scratch with numpy, writes 44.1 kHz 16-bit WAVs to a temp dir
and encodes each one to <name>.ogg + <name>.mp3 in public/assets/audio/.

Deterministic (seeded per sound) and idempotent:

    python3 tools/gen_audio.py                 # everything
    python3 tools/gen_audio.py handgun_shot    # just some names
    python3 tools/gen_audio.py --wav-dir /path # keep WAVs somewhere specific
    python3 tools/gen_audio.py --no-encode     # WAVs only

Dependencies: numpy only (own biquad / one-pole / delay / reverb code), ffmpeg
on PATH or at /opt/homebrew/bin/ffmpeg for encoding.
"""
import argparse
import math
import os
import shutil
import subprocess
import sys
import tempfile
import wave
import zlib

import numpy as np

SR = 44100
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
OUT_DIR = os.path.join(ROOT, 'public', 'assets', 'audio')
SEED_BASE = 20251129

FFMPEG = shutil.which('ffmpeg') or '/opt/homebrew/bin/ffmpeg'
FFPROBE = shutil.which('ffprobe') or '/opt/homebrew/bin/ffprobe'


def rng_for(name):
    """Independent, deterministic RNG per sound (order independent)."""
    return np.random.default_rng([SEED_BASE, zlib.crc32(name.encode())])


# ---------------------------------------------------------------------------
# Basic helpers
# ---------------------------------------------------------------------------
def n_of(dur):
    return int(round(dur * SR))


def tvec(dur):
    return np.arange(n_of(dur)) / SR


def db(x):
    return 10 ** (x / 20)


def midi(n):
    return 440.0 * 2 ** ((n - 69) / 12)


def loop_freq(f, dur):
    """Nearest frequency with an integer number of cycles in `dur` seconds."""
    k = max(1, round(f * dur))
    return k / dur


def osc(freq, dur=None, shape='sine', phase=0.0):
    """Oscillator. `freq` is a scalar (needs dur) or a per-sample array."""
    if np.isscalar(freq):
        f = np.full(n_of(dur), float(freq))
    else:
        f = np.asarray(freq, float)
    ph = phase + 2 * np.pi * np.cumsum(f) / SR
    if shape == 'sine':
        return np.sin(ph)
    frac = (ph / (2 * np.pi)) % 1.0
    if shape == 'saw':
        return 2 * frac - 1
    if shape == 'square':
        return np.where(frac < 0.5, 1.0, -1.0)
    if shape == 'tri':
        return 4 * np.abs(frac - 0.5) - 1
    raise ValueError(shape)


def white(n, rng):
    return rng.uniform(-1, 1, n)


def colored(n, rng, slope=-1.0, fmin=20.0):
    """Spectrally shaped noise: slope in power per octave-ish (-1 = pink, -2 = brown)."""
    x = white(n, rng)
    X = np.fft.rfft(x)
    f = np.fft.rfftfreq(n, 1 / SR)
    f = np.maximum(f, fmin)
    X *= (f / fmin) ** (slope / 2)
    y = np.fft.irfft(X, n)
    return y / (np.max(np.abs(y)) + 1e-12)


def pink(n, rng):
    return colored(n, rng, -1.0)


def brown(n, rng):
    return colored(n, rng, -2.0)


def expdecay(n, tau):
    return np.exp(-np.arange(n) / (tau * SR))


def adsr(n, a=0.01, d=0.05, s=1.0, r=0.05, hold=None):
    """Linear ADSR over n samples; release ends exactly at n."""
    a_n, d_n, r_n = n_of(a), n_of(d), n_of(r)
    env = np.ones(n)
    if hold is None:
        hold_end = max(n - r_n, a_n + d_n)
    else:
        hold_end = min(n, a_n + d_n + n_of(hold))
    if a_n > 0:
        env[:a_n] = np.linspace(0, 1, a_n, endpoint=False)
    if d_n > 0:
        de = min(n, a_n + d_n)
        env[a_n:de] = np.linspace(1, s, de - a_n, endpoint=False)
    env[a_n + d_n:hold_end] = s
    rs = min(hold_end, n)
    if rs < n:
        env[rs:] = s * np.linspace(1, 0, n - rs)
    return env


def fade(x, fin=0.002, fout=0.008):
    x = np.array(x, float, copy=True)
    n = x.shape[-1]
    i, o = min(n_of(fin), n // 2), min(n_of(fout), n // 2)
    if i > 0:
        x[..., :i] *= np.linspace(0, 1, i)
    if o > 0:
        x[..., n - o:] *= np.linspace(1, 0, o)
    return x


def smoothstep(x):
    x = np.clip(x, 0, 1)
    return x * x * (3 - 2 * x)


def ramp(n, a, b):
    return np.linspace(a, b, n)


def exp_ramp(n, a, b):
    return a * (b / a) ** np.linspace(0, 1, n)


def softclip(x, drive=1.0):
    return np.tanh(x * drive) / np.tanh(drive)


def resample(x, ratio):
    """Playback-rate change: ratio > 1 = higher pitch / shorter."""
    n = x.shape[-1]
    m = int(n / ratio)
    src = np.arange(m) * ratio
    idx = np.arange(n)
    if x.ndim == 1:
        return np.interp(src, idx, x)
    return np.stack([np.interp(src, idx, c) for c in x])


def place(buf, sig, start, gain=1.0):
    """Add `sig` into `buf` (mono or (2,n)) starting at sample `start`, clipped to bounds."""
    n = buf.shape[-1]
    s = int(round(start))
    if s >= n:
        return
    if s < 0:
        sig = sig[..., -s:]
        s = 0
    L = min(sig.shape[-1], n - s)
    if L <= 0:
        return
    if buf.ndim == 2 and sig.ndim == 1:
        buf[:, s:s + L] += gain * sig[:L]
    else:
        buf[..., s:s + L] += gain * sig[..., :L]


def mix(*layers):
    """Sum mono layers of different lengths (zero padded)."""
    n = max(l.shape[-1] for l in layers)
    out = np.zeros(n)
    for l in layers:
        out[:l.shape[-1]] += l
    return out


def pan(x, p):
    """Mono -> stereo constant-power pan, p in [-1, 1]."""
    a = (p + 1) * np.pi / 4
    return np.stack([x * np.cos(a), x * np.sin(a)])


def normalize(x, peak_db=-1.0):
    pk = np.max(np.abs(x))
    if pk < 1e-9:
        return x
    return x * (db(peak_db) / pk)


# ---------------------------------------------------------------------------
# Filters (RBJ biquads). Static filters are applied exactly via FFT (linear
# convolution with the IIR impulse response, zero padded); time-varying
# filters use a per-sample loop (only used on short sounds).
# ---------------------------------------------------------------------------
def rbj(kind, f0, q, gain_db=0.0):
    f0 = min(max(f0, 10.0), SR * 0.49)
    w0 = 2 * np.pi * f0 / SR
    c, s = np.cos(w0), np.sin(w0)
    alpha = s / (2 * q)
    if kind == 'lp':
        b = ((1 - c) / 2, 1 - c, (1 - c) / 2)
        a = (1 + alpha, -2 * c, 1 - alpha)
    elif kind == 'hp':
        b = ((1 + c) / 2, -(1 + c), (1 + c) / 2)
        a = (1 + alpha, -2 * c, 1 - alpha)
    elif kind == 'bp':  # constant 0 dB peak gain
        b = (alpha, 0.0, -alpha)
        a = (1 + alpha, -2 * c, 1 - alpha)
    elif kind == 'notch':
        b = (1.0, -2 * c, 1.0)
        a = (1 + alpha, -2 * c, 1 - alpha)
    elif kind == 'peak':
        A = 10 ** (gain_db / 40)
        b = (1 + alpha * A, -2 * c, 1 - alpha * A)
        a = (1 + alpha / A, -2 * c, 1 - alpha / A)
    elif kind == 'lowshelf' or kind == 'highshelf':
        A = 10 ** (gain_db / 40)
        sa = 2 * np.sqrt(A) * alpha
        if kind == 'lowshelf':
            b = (A * ((A + 1) - (A - 1) * c + sa), 2 * A * ((A - 1) - (A + 1) * c), A * ((A + 1) - (A - 1) * c - sa))
            a = ((A + 1) + (A - 1) * c + sa, -2 * ((A - 1) + (A + 1) * c), (A + 1) + (A - 1) * c - sa)
        else:
            b = (A * ((A + 1) + (A - 1) * c + sa), -2 * A * ((A - 1) + (A + 1) * c), A * ((A + 1) + (A - 1) * c - sa))
            a = ((A + 1) - (A - 1) * c + sa, 2 * ((A - 1) - (A + 1) * c), (A + 1) - (A - 1) * c - sa)
    else:
        raise ValueError(kind)
    a0 = a[0]
    return (b[0] / a0, b[1] / a0, b[2] / a0, a[1] / a0, a[2] / a0)


def biquad_response(w, kind, f0, q, gain_db=0.0):
    b0, b1, b2, a1, a2 = rbj(kind, f0, q, gain_db)
    z1 = np.exp(-1j * w)
    z2 = z1 * z1
    return (b0 + b1 * z1 + b2 * z2) / (1 + a1 * z1 + a2 * z2)


def filt(x, specs, pad=0.5, circular=False):
    """Apply a cascade of biquads: specs = [(kind, f0, q[, gain_db]), ...].
    circular=True makes the loop-periodic version (for seamless loops)."""
    if isinstance(specs, tuple):
        specs = [specs]
    x = np.asarray(x, float)
    n = x.shape[-1]
    if circular:
        nfft = n
    else:
        npad = n + n_of(pad)
        nfft = 1 << (npad - 1).bit_length()
    X = np.fft.rfft(x, nfft, axis=-1)
    w = 2 * np.pi * np.fft.rfftfreq(nfft)
    H = np.ones(w.shape, dtype=complex)
    for spec in specs:
        H = H * biquad_response(w, *spec)
    return np.fft.irfft(X * H, nfft, axis=-1)[..., :n]


def lp(x, f0, q=0.7071, **kw):
    return filt(x, [('lp', f0, q)], **kw)


def hp(x, f0, q=0.7071, **kw):
    return filt(x, [('hp', f0, q)], **kw)


def bp(x, f0, q=1.0, **kw):
    return filt(x, [('bp', f0, q)], **kw)


def biquad_tv(x, kind, f0, q, block=32):
    """Time-varying biquad; f0 and/or q may be per-sample arrays. Python loop:
    only for short sounds."""
    x = np.asarray(x, float)
    n = len(x)
    f0 = np.broadcast_to(np.asarray(f0, float), (n,))
    q = np.broadcast_to(np.asarray(q, float), (n,))
    y = np.zeros(n)
    x1 = x2 = y1 = y2 = 0.0
    xl = x.tolist()
    for s in range(0, n, block):
        e = min(n, s + block)
        b0, b1, b2, a1, a2 = rbj(kind, float(f0[s]), float(q[s]))
        for i in range(s, e):
            xi = xl[i]
            yi = b0 * xi + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2
            x2, x1 = x1, xi
            y2, y1 = y1, yi
            y[i] = yi
    return y


def formants(x, fs, qs=None, gains=None, **kw):
    """Parallel band-pass bank (vocal-ish formants)."""
    qs = qs or [6.0] * len(fs)
    gains = gains or [1.0] * len(fs)
    return sum(g * bp(x, f, q, **kw) for f, q, g in zip(fs, qs, gains))


def formants_tv(x, f_arrays, qs):
    return sum(biquad_tv(x, 'bp', f, q) for f, q in zip(f_arrays, qs))


# ---------------------------------------------------------------------------
# Delays / reverb (chunk-vectorised feedback lines)
# ---------------------------------------------------------------------------
def _ch(x):
    return x[None, :] if x.ndim == 1 else x


def fb_delay(x, time, fb=0.4, mix_wet=0.3, damp_hz=4000.0, tail=None):
    """Feedback delay. Returns dry + wet; output is longer by `tail` seconds
    (default: enough for the echoes to die)."""
    D = max(1, n_of(time))
    x = np.asarray(x, float)
    if tail is None:
        tail = time * (math.log(1e-3) / math.log(max(fb, 1e-3)) if fb > 0 else 1)
        tail = min(tail, 6.0)
    n = x.shape[-1] + n_of(tail)
    xs = np.zeros(x.shape[:-1] + (n,))
    xs[..., :x.shape[-1]] = x
    y = np.zeros_like(xs)
    for s in range(0, n, D):
        e = min(n, s + D)
        seg = xs[..., s:e]
        if s >= D:
            prev = y[..., s - D:e - D]
            seg = seg + fb * prev
        y[..., s:e] = seg
    # the "wet" is the delayed line, damped
    wet = np.zeros_like(y)
    wet[..., D:] = y[..., :-D]
    if damp_hz:
        wet = lp(wet, damp_hz, pad=0.05)
    return xs + mix_wet * wet


def _comb(x, D, g, damp):
    n = x.shape[-1]
    y = np.zeros_like(x)
    for s in range(0, n, D):
        e = min(n, s + D)
        if s == 0:
            y[..., s:e] = x[..., s:e]
            continue
        prev = y[..., s - D:e - D]
        if s - D - 1 >= 0:
            prev2 = y[..., s - D - 1:e - D - 1]
        else:
            prev2 = np.concatenate([np.zeros(x.shape[:-1] + (1,)), y[..., s - D:e - D - 1]], axis=-1)
        y[..., s:e] = x[..., s:e] + g * ((1 - damp) * prev + damp * prev2)
    return y


def _allpass(x, D, g=0.5):
    n = x.shape[-1]
    y = np.zeros_like(x)
    for s in range(0, n, D):
        e = min(n, s + D)
        seg = -g * x[..., s:e]
        if s >= D:
            seg = seg + x[..., s - D:e - D] + g * y[..., s - D:e - D]
        y[..., s:e] = seg
    return y


def reverb(x, room=0.82, damp=0.25, wet=0.3, dry=1.0, tail=2.5, width=23, predelay=0.0):
    """Freeverb-style: 8 parallel combs + 4 series allpasses, stereo spread."""
    x = np.asarray(x, float)
    stereo_in = x.ndim == 2
    n = x.shape[-1] + n_of(tail)
    xs = np.zeros((2, n))
    if stereo_in:
        xs[:, :x.shape[-1]] = x
    else:
        xs[:, :x.shape[-1]] = x[None, :]
    if predelay > 0:
        pd = n_of(predelay)
        xs = np.concatenate([np.zeros((2, pd)), xs[:, :n - pd]], axis=1)
    combs = [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617]
    aps = [556, 441, 341, 225]
    out = np.zeros((2, n))
    for ch in range(2):
        off = 0 if ch == 0 else width
        acc = np.zeros(n)
        for D in combs:
            acc += _comb(xs[ch], D + off, room, damp)
        acc /= len(combs)
        for D in aps:
            acc = _allpass(acc, D + off, 0.5)
        out[ch] = acc
    dry_sig = xs if stereo_in else xs
    res = dry * dry_sig + wet * out
    return res if stereo_in else res  # always stereo out


def reverb_mono(x, **kw):
    r = reverb(x, **kw)
    return 0.5 * (r[0] + r[1])


# ---------------------------------------------------------------------------
# Instruments
# ---------------------------------------------------------------------------
def click(rng, dur=0.004, hp_hz=1500.0):
    x = white(n_of(dur), rng) * expdecay(n_of(dur), dur * 0.3)
    return hp(x, hp_hz, pad=0.02)


def ring(freqs, taus, amps=None, dur=None, phase_rng=None):
    """Sum of exponentially decaying sines (metal / wood / bell bodies)."""
    amps = amps or [1.0] * len(freqs)
    dur = dur or max(taus) * 6
    n = n_of(dur)
    t = np.arange(n) / SR
    out = np.zeros(n)
    for f, tau, a in zip(freqs, taus, amps):
        ph = phase_rng.uniform(0, 2 * np.pi) if phase_rng is not None else 0.0
        out += a * np.sin(2 * np.pi * f * t + ph) * np.exp(-t / tau)
    return out


def thump(f_start, f_end, dur, tau, pitch_tau=None):
    n = n_of(dur)
    t = np.arange(n) / SR
    pitch_tau = pitch_tau or tau * 0.4
    f = f_end + (f_start - f_end) * np.exp(-t / pitch_tau)
    return osc(f, shape='sine') * np.exp(-t / tau)


def detuned_saw(f, dur, rng, voices=3, detune=0.004):
    n = n_of(dur)
    out = np.zeros(n)
    for v in range(voices):
        d = (v - (voices - 1) / 2) / max(1, (voices - 1) / 2) * detune if voices > 1 else 0.0
        out += osc(f * (1 + d), dur, 'saw', phase=rng.uniform(0, 2 * np.pi))
    return out / voices


def pad_chord(freqs, dur, rng, cutoff=700.0, q=0.8, attack=0.4, release=0.6, voices=3, detune=0.005, shape_mix=0.0):
    """Detuned saws through a LP; total length dur + release (release overhangs)."""
    total = dur + release
    out = np.zeros(n_of(total))
    for f in freqs:
        out += detuned_saw(f, total, rng, voices, detune)
        if shape_mix:
            out += shape_mix * osc(f, total, 'sine', rng.uniform(0, 2 * np.pi))
    out = lp(out, cutoff, q)
    env = adsr(len(out), a=attack, d=0.01, s=1.0, r=release)
    return out * env / len(freqs)


def bell(f, dur, rng, bright=1.0):
    partials = [1.0, 2.0, 3.01, 4.2, 5.4]
    taus = [dur * 0.9, dur * 0.5, dur * 0.3, dur * 0.18, dur * 0.1]
    amps = [1.0, 0.5 * bright, 0.25 * bright, 0.12 * bright, 0.06 * bright]
    x = ring([f * p for p in partials], taus, amps, dur, rng)
    x[:n_of(0.003)] *= np.linspace(0, 1, n_of(0.003))
    return x


def pluck(f, dur, rng, bright=0.5, decay=0.996):
    """Karplus-Strong string with fractional delay."""
    n = n_of(dur)
    Df = SR / f - 0.5
    Di = int(Df)
    fr = Df - Di
    P = 2  # zero prefix so the (D+2)-sample look-back never goes negative
    y = np.zeros(P + n + Di + 2)
    burst = white(Di, rng)
    burst = lp(burst, 1000 + 6000 * bright, pad=0.01)
    y[P:P + Di] = burst
    D = Di
    for s in range(P + D, len(y), D):
        e = min(len(y), s + D)
        a = y[s - D:e - D]
        b = y[s - D - 1:e - D - 1]
        c = y[s - D - 2:e - D - 2]
        tap = (1 - fr) * 0.5 * (a + b) + fr * 0.5 * (b + c)
        y[s:e] = decay * tap
    y = y[P:P + n]
    y *= adsr(n, a=0.001, d=0.0, s=1.0, r=min(0.05, dur / 3))
    return y / (np.max(np.abs(y)) + 1e-9)


def lead_tone(f, dur, rng, vib_hz=5.2, vib_depth=0.006, attack=0.12, release=0.5, tri=0.35):
    total = dur + release
    n = n_of(total)
    t = np.arange(n) / SR
    vib = 1 + vib_depth * np.sin(2 * np.pi * vib_hz * t + rng.uniform(0, 6)) * smoothstep(t / 0.4)
    fa = f * vib
    x = osc(fa, shape='sine') + tri * osc(fa, shape='tri')
    x = lp(x, 2500)
    env = adsr(n, a=attack, d=0.1, s=0.85, r=release)
    return x * env


def kick(rng, dur=0.35, f0=170, f1=48, tau=0.13, clicky=0.4):
    x = thump(f0, f1, dur, tau, pitch_tau=0.035)
    x = softclip(x, 1.6)
    c = np.zeros(n_of(dur))
    cl = click(rng, 0.005, 1500)
    c[:len(cl)] = cl
    return x + clicky * c


def snare(rng, dur=0.22):
    n = n_of(dur)
    noise = white(n, rng) * expdecay(n, 0.07)
    noise = filt(noise, [('bp', 1800, 0.6), ('hp', 400, 0.7)], pad=0.05)
    body = osc(190, dur, 'sine') * expdecay(n, 0.045) + 0.5 * osc(330, dur, 'tri') * expdecay(n, 0.03)
    return fade(noise * 1.0 + body * 0.8, 0.0005, 0.01)


def hat(rng, dur=0.06, open_=False):
    n = n_of(dur)
    x = white(n, rng) * expdecay(n, 0.11 if open_ else 0.022)
    x = filt(x, [('hp', 7000, 0.7), ('peak', 9500, 2.0, 4.0)], pad=0.03)
    return fade(x, 0.0005, 0.005)


def tom(rng, dur=0.9, f0=92, f1=52):
    n = n_of(dur)
    x = thump(f0, f1, dur, 0.33, pitch_tau=0.05)
    nz = white(n, rng) * expdecay(n, 0.02)
    x += 0.35 * lp(nz, 1500, pad=0.02)
    return fade(x, 0.001, 0.02)


def grain_scatter(rng, dur, count, g_min=0.003, g_max=0.012, t_min=0.0, t_max=None, density_env=None):
    n = n_of(dur)
    out = np.zeros(n)
    t_max = dur if t_max is None else t_max
    for _ in range(count):
        gl = n_of(rng.uniform(g_min, g_max))
        if density_env is not None:
            # rejection sample by env
            while True:
                tt = rng.uniform(t_min, t_max)
                if rng.uniform() < density_env(tt):
                    break
        else:
            tt = rng.uniform(t_min, t_max)
        g = white(gl, rng) * np.hanning(gl) * rng.uniform(0.3, 1.0)
        place(out, g, n_of(tt))
    return out


# ---------------------------------------------------------------------------
# Sequencer
# ---------------------------------------------------------------------------
class Seq:
    def __init__(self, bpm, bars, beats_per_bar=4, stereo=True, tail=4.0):
        self.bpm = bpm
        self.beat = 60.0 / bpm
        self.bar = self.beat * beats_per_bar
        self.bars = bars
        self.dur = bars * self.bar
        self.n = n_of(self.dur)
        self.ntail = n_of(tail)
        shape = (2, self.n + self.ntail) if stereo else (self.n + self.ntail,)
        self.buf = np.zeros(shape)
        self.stereo = stereo

    def t(self, bar, beat=0.0):
        return bar * self.bar + beat * self.beat

    def add(self, sig, bar, beat=0.0, gain=1.0, p=0.0):
        start = n_of(self.t(bar, beat))
        if self.stereo:
            sig = pan(sig, p) if sig.ndim == 1 else sig
        place(self.buf, sig, start, gain)

    def wrap(self, x=None):
        """Fold anything beyond the loop end back onto the head -> clean loop."""
        x = self.buf if x is None else x
        out = np.array(x[..., :self.n], copy=True)
        tail = x[..., self.n:]
        L = min(tail.shape[-1], self.n)
        out[..., :L] += tail[..., :L]
        return out


def loopify(x, n_loop, xfade):
    """Make a signal of length >= n_loop + xfade seamless over n_loop samples by
    crossfading the overhang into the head."""
    out = np.array(x[..., :n_loop], copy=True)
    over = x[..., n_loop:n_loop + xfade]
    L = over.shape[-1]
    if L > 0:
        w = np.linspace(0, 1, L)
        out[..., :L] = out[..., :L] * w + over * (1 - w)
    return out


# ---------------------------------------------------------------------------
# SFX
# ---------------------------------------------------------------------------
def sfx_shovel_swing(rng):
    dur = 0.25
    n = n_of(dur)
    t = np.arange(n) / SR
    nz = white(n, rng)
    f = 2600 * (500 / 2600) ** (t / dur)
    x = biquad_tv(nz, 'bp', f, 1.4)
    x += 0.4 * biquad_tv(nz, 'bp', f * 2.1, 3.0)
    env = np.exp(-((t - 0.08) / 0.055) ** 2) + 0.35 * np.exp(-((t - 0.16) / 0.06) ** 2)
    return fade(x * env)


def sfx_shovel_hit(rng):
    dur = 0.5
    f0 = 880
    metal = ring([f0 * r for r in (1.0, 1.73, 2.41, 3.37, 4.6, 6.1)],
                 [0.11, 0.08, 0.06, 0.045, 0.03, 0.02], [1, 0.8, 0.6, 0.45, 0.3, 0.2], dur, rng)
    metal = hp(metal, 400)
    strike = click(rng, 0.006, 2500)
    strike_full = np.zeros(n_of(dur))
    strike_full[:len(strike)] = strike * 0.9
    thud = thump(140, 55, dur, 0.09)
    x = metal * 0.8 + thud * 0.9 + strike_full
    x = softclip(x, 1.3)
    return fade(x)


def sfx_handgun_shot(rng):
    dur = 0.35
    n = n_of(dur)
    nz = white(n, rng)
    crack = filt(nz * expdecay(n, 0.022), [('bp', 1800, 0.5), ('hp', 300, 0.7)])
    body = thump(220, 60, dur, 0.06, pitch_tau=0.012)
    tail = lp(nz * expdecay(n, 0.09), 1800) * 0.5
    x = crack * 2.2 + body * 0.75 + tail
    x = softclip(x, 2.2)
    x = reverb_mono(x, room=0.6, damp=0.5, wet=0.18, tail=0.0)[:n]
    return fade(x, 0.0005, 0.02)


def sfx_shotgun_shot(rng):
    dur = 0.7
    n = n_of(dur)
    nz = white(n, rng)
    thmp = thump(140, 38, dur, 0.17, pitch_tau=0.03)
    blast = filt(nz * expdecay(n, 0.07), [('bp', 900, 0.35), ('hp', 120, 0.7)])
    crack = filt(white(n, rng) * expdecay(n, 0.015), [('hp', 1500, 0.7)])
    tail = lp(white(n, rng) * expdecay(n, 0.2), 1200) * 0.6
    x = thmp * 1.0 + blast * 2.0 + crack * 1.0 + tail
    x = softclip(x, 2.5)
    x = reverb_mono(x, room=0.72, damp=0.4, wet=0.3, tail=0.0)[:n]
    return fade(x, 0.0005, 0.05)


def sfx_dry_fire(rng):
    dur = 0.16
    out = np.zeros(n_of(dur))
    r1 = ring([3100, 5200, 1400], [0.009, 0.006, 0.012], [1, 0.6, 0.5], 0.06, rng)
    place(out, click(rng, 0.004, 2000) * 1.0, 0)
    place(out, r1 * 0.6, 0)
    r2 = ring([2200, 4100], [0.012, 0.007], [1, 0.5], 0.07, rng)
    place(out, click(rng, 0.005, 1200) * 0.8, n_of(0.07))
    place(out, r2 * 0.5, n_of(0.07))
    return fade(out)


def chime_note(f, dur, rng, tri=0.5):
    n = n_of(dur)
    x = osc(f, dur, 'sine') + tri * osc(f, dur, 'tri') + 0.15 * osc(f * 2, dur, 'sine')
    x = lp(x, 6000)
    return x * adsr(n, a=0.004, d=0.0, s=1.0, r=dur * 0.8) * expdecay(n, dur * 0.5)


def sfx_pickup(rng):
    dur = 0.5
    out = np.zeros(n_of(dur))
    place(out, chime_note(midi(84), 0.3, rng), 0)             # C6
    place(out, chime_note(midi(91), 0.38, rng), n_of(0.09))   # G6
    out = reverb_mono(out, room=0.5, wet=0.12, tail=0.0)[:len(out)]
    return fade(out)


def sfx_pickup_weapon(rng):
    dur = 0.9
    out = np.zeros(n_of(dur))
    # cocking: two metallic clicks
    for i, (tt, f) in enumerate(((0.0, 2600), (0.085, 1900))):
        place(out, click(rng, 0.005, 1500) * 0.9, n_of(tt))
        place(out, ring([f, f * 1.9, f * 3.1], [0.02, 0.012, 0.008], [1, 0.5, 0.3], 0.1, rng) * 0.6, n_of(tt))
    # heavier arpeggio A4 E5 A5
    for i, m in enumerate((69, 76, 81)):
        f = midi(m)
        n = n_of(0.45)
        x = lp(osc(f, 0.45, 'saw') * 0.5 + osc(f, 0.45, 'sine'), 2200)
        x *= adsr(n, a=0.005, d=0.05, s=0.8, r=0.3) * expdecay(n, 0.3)
        place(out, x, n_of(0.17 + 0.1 * i), 0.8)
    out = reverb_mono(out, room=0.55, wet=0.15, tail=0.0)[:len(out)]
    return fade(out)


def sfx_heal(rng):
    dur = 1.2
    n = n_of(dur)
    t = np.arange(n) / SR
    out = np.zeros(n)
    for i, m in enumerate((72, 76, 79, 84, 88)):
        f0 = midi(m) * 0.94
        f = f0 * (1.0 / 0.94) ** smoothstep(t / 0.7)
        vib = 1 + 0.004 * np.sin(2 * np.pi * 5.5 * t + i)
        x = osc(f * vib, shape='sine') + 0.25 * osc(f * vib, shape='tri')
        env = np.exp(-((t - (0.35 + 0.08 * i)) / 0.28) ** 2)
        out += x * env * (0.9 ** i)
    # soft shimmer noise
    sh = bp(white(n, rng), 5000, 2.0) * np.exp(-((t - 0.55) / 0.3) ** 2) * 0.15
    out = lp(out + sh, 7000)
    out = reverb_mono(out, room=0.7, wet=0.3, tail=0.0)[:n]
    return fade(out, 0.01, 0.1)


def sfx_crate_hit(rng):
    dur = 0.22
    n = n_of(dur)
    knock = ring([175, 260, 410], [0.045, 0.03, 0.02], [1, 0.5, 0.3], dur, rng)
    knock += 0.6 * thump(240, 120, dur, 0.03)
    nz = filt(white(n, rng) * expdecay(n, 0.012), [('bp', 1100, 2.0)])
    x = knock + nz * 0.8
    place(x, click(rng, 0.003, 1000) * 0.5, 0)
    return fade(softclip(x, 1.2))


def sfx_crate_break(rng):
    dur = 0.65
    n = n_of(dur)
    out = np.zeros(n)
    times = np.sort(rng.uniform(0.0, 0.17, 6))
    times[0] = 0.0
    for i, tt in enumerate(times):
        f = rng.uniform(130, 280)
        k = ring([f, f * 1.5, f * 2.3], [0.05, 0.03, 0.02], [1, 0.5, 0.3], 0.3, rng)
        k += 0.5 * thump(f * 1.4, f * 0.6, 0.3, 0.03)
        place(out, k, n_of(tt), rng.uniform(0.5, 1.0))
        place(out, click(rng, 0.003, 900) * 0.6, n_of(tt))
    # splinter crunch: gated noise
    crunch_env = np.exp(-np.arange(n) / (0.22 * SR))
    gate = lp(np.abs(white(n, rng)), 180, pad=0.05)
    gate = np.clip(gate * 6 - 1.0, 0, 1)
    crunch = filt(white(n, rng), [('bp', 2500, 0.8), ('hp', 800, 0.7)]) * gate * crunch_env
    out += crunch * 0.9
    out += grain_scatter(rng, dur, 40, 0.002, 0.006, 0.02, 0.45) * 0.4
    return fade(softclip(out, 1.2), 0.001, 0.03)


def sfx_zombie_rise(rng):
    dur = 1.2
    n = n_of(dur)
    t = np.arange(n) / SR
    rumble = lp(brown(n, rng), 120, 0.9) * (np.exp(-((t - 0.3) / 0.28) ** 2) + 0.5 * np.exp(-((t - 0.7) / 0.3) ** 2))
    rumble = rumble / (np.max(np.abs(rumble)) + 1e-9)
    dirt = grain_scatter(rng, dur, 140, 0.002, 0.008, 0.1, 0.9,
                         density_env=lambda tt: math.exp(-((tt - 0.45) / 0.22) ** 2))
    dirt = hp(dirt, 1800) * 0.55
    # groan tail
    gn = n_of(0.75)
    gt = np.arange(gn) / SR
    f = 95 * (0.85) ** (gt / 0.75) * (1 + 0.03 * np.sin(2 * np.pi * 4.5 * gt))
    v = osc(f, shape='saw')
    v = formants_tv(v, [400 + 250 * smoothstep(gt / 0.5), 900 + 200 * smoothstep(gt / 0.5), np.full(gn, 2400.0)], [5, 6, 8])
    v *= adsr(gn, a=0.12, d=0.1, s=0.8, r=0.3)
    groan = np.zeros(n)
    place(groan, v, n_of(0.42), 0.9)
    x = rumble * 1.1 + dirt + groan * 0.9
    x = reverb_mono(x, room=0.6, wet=0.15, tail=0.0)[:n]
    return fade(x, 0.005, 0.05)


def groan_voice(rng, dur, f_start, f_end, wobble_hz=4.5, wobble=0.035, f1=(450, 700), f2=(950, 1150), gurgle=0.0):
    n = n_of(dur)
    t = np.arange(n) / SR
    f = f_start * (f_end / f_start) ** (t / dur) * (1 + wobble * np.sin(2 * np.pi * wobble_hz * t) + 0.01 * lp(white(n, rng), 8, pad=0.05))
    v = osc(f, shape='saw') + 0.3 * osc(f * 0.5, shape='square')
    if gurgle:
        g = 1 - gurgle * 0.5 * (1 + np.sin(2 * np.pi * 27 * t + 2 * np.sin(2 * np.pi * 3 * t)))
        v *= g
    F1 = f1[0] + (f1[1] - f1[0]) * smoothstep(t / (dur * 0.7))
    F2 = f2[0] + (f2[1] - f2[0]) * smoothstep(t / (dur * 0.7))
    out = formants_tv(v, [F1, F2, np.full(n, 2500.0)], [5, 7, 8])
    breath = bp(white(n, rng), 1500, 0.8) * 0.12
    return out + breath


def sfx_zombie_groan(rng):
    dur = 0.8
    n = n_of(dur)
    v = groan_voice(rng, dur, 100, 78)
    v *= adsr(n, a=0.1, d=0.15, s=0.8, r=0.25)
    v = hp(v, 80)
    v = reverb_mono(v, room=0.55, wet=0.12, tail=0.0)[:n]
    return fade(softclip(v, 1.1), 0.005, 0.03)


def sfx_zombie_hit(rng):
    dur = 0.38
    n = n_of(dur)
    t = np.arange(n) / SR
    th = thump(130, 48, dur, 0.09, pitch_tau=0.02)
    sq_src = white(n, rng) * expdecay(n, 0.13) * (0.6 + 0.4 * np.sin(2 * np.pi * 35 * t))
    f = 3200 * (450 / 3200) ** (t / 0.25)
    sq = biquad_tv(sq_src, 'lp', f, 1.5)
    sq += 0.5 * biquad_tv(sq_src, 'bp', f * 0.6, 3.0)
    x = th * 0.9 + sq * 1.4
    place(x, lp(click(rng, 0.004, 400), 3000, pad=0.01) * 0.6, 0)
    return fade(softclip(x, 1.3), 0.001, 0.03)


def sfx_zombie_die(rng):
    dur = 1.1
    n = n_of(dur)
    v = groan_voice(rng, 0.95, 115, 52, wobble_hz=6, wobble=0.05, f1=(650, 350), f2=(1150, 800), gurgle=0.8)
    v *= adsr(n_of(0.95), a=0.03, d=0.3, s=0.7, r=0.4)
    out = np.zeros(n)
    place(out, v, 0, 0.9)
    gurg = lp(white(n, rng), 900) * (0.5 + 0.5 * np.sin(2 * np.pi * 22 * np.arange(n) / SR)) * np.exp(-((np.arange(n) / SR - 0.5) / 0.3) ** 2) * 0.3
    out += gurg
    place(out, thump(120, 45, 0.4, 0.12, pitch_tau=0.03), n_of(0.62), 1.0)
    out = hp(out, 60)
    out = reverb_mono(out, room=0.6, wet=0.15, tail=0.0)[:n]
    return fade(softclip(out, 1.2), 0.003, 0.08)


def bone_click(rng, f, tau=0.02):
    x = ring([f, f * 1.6, f * 2.7], [tau, tau * 0.6, tau * 0.4], [1, 0.6, 0.4], tau * 6, rng)
    c = click(rng, 0.0025, 2500)
    place(x, c, 0, 0.9)
    return x


def sfx_skeleton_rattle(rng):
    dur = 0.5
    out = np.zeros(n_of(dur))
    times = np.sort(np.concatenate([[0.0], rng.uniform(0.0, 0.38, 9)]))
    for tt in times:
        f = rng.uniform(1400, 3600)
        place(out, bone_click(rng, f, rng.uniform(0.012, 0.03)), n_of(tt), rng.uniform(0.45, 1.0))
        if rng.uniform() < 0.5:
            place(out, bone_click(rng, rng.uniform(600, 950), 0.03), n_of(tt), 0.5)
    return fade(out, 0.0005, 0.03)


def sfx_skeleton_die(rng):
    dur = 0.95
    n = n_of(dur)
    out = np.zeros(n)
    times = np.sort(np.concatenate([[0.0], rng.uniform(0.0, 0.75, 20) ** 0.7 * 0.75]))
    for i, tt in enumerate(times):
        prog = tt / 0.8
        f = rng.uniform(900, 3200) * (1 - 0.5 * prog)
        place(out, bone_click(rng, f, rng.uniform(0.015, 0.035)), n_of(tt), rng.uniform(0.4, 1.0) * (1 - 0.4 * prog))
        if rng.uniform() < 0.6:
            place(out, bone_click(rng, rng.uniform(300, 700), 0.04), n_of(tt), 0.6)
    dust = filt(white(n, rng), [('bp', 3500, 1.0)]) * np.exp(-((np.arange(n) / SR - 0.35) / 0.25) ** 2) * 0.12
    out += dust
    place(out, thump(110, 50, 0.3, 0.08), n_of(0.3), 0.5)
    out = reverb_mono(out, room=0.5, wet=0.1, tail=0.0)[:n]
    return fade(out, 0.0005, 0.04)


def heartbeat(rng, gain2=0.7):
    x = np.zeros(n_of(0.45))
    place(x, thump(75, 42, 0.25, 0.09, pitch_tau=0.03), 0)
    place(x, thump(68, 40, 0.25, 0.08, pitch_tau=0.03), n_of(0.17), gain2)
    return lp(x, 300)


def sfx_player_hurt(rng):
    dur = 0.55
    n = n_of(dur)
    t = np.arange(n) / SR
    gn = n_of(0.28)
    gt = np.arange(gn) / SR
    f = 150 * (115 / 150) ** (gt / 0.28) * (1 + 0.02 * np.sin(2 * np.pi * 30 * gt))
    v = osc(f, shape='saw') + 0.4 * osc(f, shape='square')
    v = formants_tv(v, [np.full(gn, 650.0) + 150 * smoothstep(gt / 0.15), np.full(gn, 1250.0), np.full(gn, 2600.0)], [5, 6, 7])
    v *= adsr(gn, a=0.012, d=0.08, s=0.6, r=0.15)
    v += bp(white(gn, rng), 2200, 0.8) * expdecay(gn, 0.06) * 0.35
    out = np.zeros(n)
    place(out, v, 0, 1.8)
    place(out, heartbeat(rng), n_of(0.04), 0.8)
    out = reverb_mono(out, room=0.5, wet=0.1, tail=0.0)[:n]
    return fade(softclip(out, 1.3), 0.001, 0.04)


def sfx_player_die(rng):
    dur = 2.6
    n = n_of(dur)
    t = np.arange(n) / SR
    f = 196 * (49 / 196) ** smoothstep(t / 2.1)
    tone = osc(f, shape='tri') + 0.5 * osc(f * 0.5, shape='sine')
    tone = lp(tone, 900) * adsr(n, a=0.05, d=0.5, s=0.7, r=0.9)
    out = tone * 0.6
    for i, (tt, g) in enumerate(((0.0, 1.0), (0.85, 0.9), (1.85, 0.75))):
        place(out, heartbeat(rng), n_of(tt), g * 1.4)
    out = hp(out, 30)
    out = reverb_mono(out, room=0.75, wet=0.25, tail=0.0)[:n]
    return fade(softclip(out, 1.2), 0.005, 0.25)


def sfx_flashlight_click(rng):
    dur = 0.09
    out = np.zeros(n_of(dur))
    place(out, click(rng, 0.003, 2500), 0, 1.0)
    place(out, ring([1250, 4100, 6500], [0.006, 0.004, 0.003], [1, 0.7, 0.4], 0.04, rng), 0, 0.7)
    place(out, click(rng, 0.0025, 3000), n_of(0.028), 0.6)
    place(out, ring([1600, 4800], [0.005, 0.003], [1, 0.5], 0.03, rng), n_of(0.028), 0.45)
    return fade(out, 0.0003, 0.01)


def sfx_ui_click(rng):
    dur = 0.07
    n = n_of(dur)
    x = osc(1250, dur, 'sine') * expdecay(n, 0.012) + 0.4 * osc(2500, dur, 'sine') * expdecay(n, 0.006)
    c = np.zeros(n)
    place(c, click(rng, 0.002, 2000), 0, 0.5)
    return fade(x + c, 0.0003, 0.01)


def sfx_ui_hover(rng):
    dur = 0.045
    n = n_of(dur)
    x = osc(1900, dur, 'sine') * expdecay(n, 0.007) + 0.3 * osc(3800, dur, 'sine') * expdecay(n, 0.004)
    return fade(x, 0.0003, 0.008)


def sfx_victory(rng):
    dur = 3.0
    n = n_of(dur)
    out = np.zeros(n)
    notes = [72, 76, 79, 84, 88, 91, 96]
    for i, m in enumerate(notes):
        place(out, bell(midi(m), 1.6, rng, bright=0.9), n_of(0.16 * i), 0.55 * (0.93 ** i))
    # final chord bells
    for m in (84, 88, 91, 96):
        place(out, bell(midi(m), 1.9, rng, bright=0.7), n_of(1.3), 0.4)
    # pad swell C major
    padx = pad_chord([midi(m) for m in (48, 55, 60, 64, 67)], 2.0, rng, cutoff=1400, attack=0.9, release=0.9, detune=0.006)
    env_sw = np.concatenate([np.linspace(0, 1, n_of(1.2)) ** 2, np.ones(len(padx) - n_of(1.2))])
    place(out, padx * env_sw, 0, 0.45)
    out = reverb(out, room=0.8, damp=0.3, wet=0.35, tail=0.0)[:, :n]
    return fade(out, 0.005, 0.3)


def sfx_defeat(rng):
    dur = 3.0
    n = n_of(dur)
    out = np.zeros(n)
    seq = [(0.0, 69, 0.55), (0.5, 67, 0.55), (1.0, 65, 0.55), (1.5, 64, 0.7)]
    for tt, m, d in seq:
        f = midi(m)
        nn = n_of(d + 0.4)
        x = lp(osc(f, d + 0.4, 'saw') * 0.6 + osc(f, d + 0.4, 'sine') + 0.4 * osc(f / 2, d + 0.4, 'tri'), 1500)
        x *= adsr(nn, a=0.03, d=0.1, s=0.85, r=0.4)
        place(out, x, n_of(tt), 0.45)
    # closing D minor chord + low drone
    padx = pad_chord([midi(m) for m in (50, 57, 62, 65)], 1.2, rng, cutoff=600, attack=0.3, release=0.9, detune=0.007)
    place(out, padx, n_of(2.0), 0.7)
    drone = osc(midi(38), 3.0, 'sine') * adsr(n, a=0.4, d=0.2, s=0.9, r=0.8) + 0.5 * osc(midi(26), 3.0, 'tri') * adsr(n, a=0.6, d=0.2, s=0.9, r=0.8)
    out += lp(drone, 200) * 0.5
    out = reverb(out, room=0.85, damp=0.35, wet=0.35, tail=0.0)[:, :n]
    return fade(out, 0.01, 0.4)


def sfx_dawn(rng):
    dur = 4.0
    n = n_of(dur)
    t = np.arange(n) / SR
    # ethereal pad: D major add9, rising LP sweep
    freqs = [midi(m) for m in (50, 57, 62, 66, 69, 76)]
    padx = np.zeros(n)
    for f in freqs:
        padx += detuned_saw(f, dur, rng, 3, 0.006) + 0.5 * osc(f, dur, 'sine', rng.uniform(0, 6))
    cut = 350 * (3200 / 350) ** smoothstep(t / 2.6)
    padx = biquad_tv(padx / len(freqs), 'lp', cut, 0.9, block=256)
    env = smoothstep(t / 2.4) * (1 - smoothstep((t - 2.9) / 1.1))
    padx *= env
    # shimmer high
    shim = bp(white(n, rng), 6000, 3.0) * env * 0.08
    out = padx + shim
    # bird chirps (FM)
    def chirp(f0, f1, d, fm=0.0):
        m = n_of(d)
        tt = np.arange(m) / SR
        f = f0 + (f1 - f0) * smoothstep(tt / d)
        if fm:
            f = f * (1 + fm * np.sin(2 * np.pi * 60 * tt))
        x = osc(f, shape='sine') * np.sin(np.pi * tt / d) ** 1.3
        return x
    birds = np.zeros(n)
    sequences = [(1.25, 3), (2.05, 4), (2.95, 2), (3.3, 3)]
    for start, cnt in sequences:
        base = rng.uniform(2800, 3900)
        for k in range(cnt):
            d = rng.uniform(0.045, 0.085)
            f0 = base * rng.uniform(0.9, 1.1)
            f1 = f0 * rng.uniform(1.15, 1.5)
            place(birds, chirp(f0, f1, d, fm=rng.uniform(0, 0.03)), n_of(start + k * rng.uniform(0.09, 0.14)), rng.uniform(0.5, 0.9))
    out_st = reverb(out, room=0.88, damp=0.2, wet=0.45, tail=0.0)[:, :n]
    birds_st = reverb(birds, room=0.7, damp=0.3, wet=0.3, tail=0.0)[:, :n]
    out_st = out_st + 0.35 * np.stack([birds_st[0] * 0.8, birds_st[1] * 1.1])
    return fade(out_st, 0.02, 0.5)


# ---------------------------------------------------------------------------
# Loops
# ---------------------------------------------------------------------------
def loop_ambience_night(rng):
    dur = 20.0
    n = n_of(dur)
    t = np.arange(n) / SR
    # wind: periodic (circular filtered) noise, LFO built from harmonics of 1/dur
    def lfo(ph, *terms):
        v = np.zeros(n)
        for k, a in terms:
            v += a * np.sin(2 * np.pi * k * t / dur + ph + k)
        return v
    wind_lfo = 0.55 + 0.45 * np.clip(0.5 + lfo(0.3, (1, 0.5), (3, 0.3), (7, 0.15), (11, 0.05)), 0, 1)
    chans = []
    for ch in range(2):
        nz = white(n, rng)
        w = filt(nz, [('lp', 380, 0.8), ('lp', 500, 0.7), ('hp', 40, 0.7)], circular=True)
        w /= np.max(np.abs(w)) + 1e-9
        whistle = filt(white(n, rng), [('bp', 850 + 120 * ch, 9.0)], circular=True)
        whistle /= np.max(np.abs(whistle)) + 1e-9
        wl = np.clip(lfo(1.5 + ch, (2, 0.5), (5, 0.35), (9, 0.2)), 0, 1) ** 2
        chans.append(w * wind_lfo * (0.9 + 0.1 * ch) + whistle * wl * 0.12)
    wind = np.stack(chans)
    # crickets: pulsed high tones with burst periods that divide `dur`
    def cricket(freq, burst_period, burst_len, pulse_hz, p, gain, ph):
        x = np.zeros(n)
        tone = osc(freq, dur, 'sine') + 0.3 * osc(freq * 2.01, dur, 'sine')
        k = 0
        while k * burst_period + burst_len <= dur:
            s = n_of(k * burst_period)
            m = n_of(burst_len)
            tt = np.arange(m) / SR
            pulses = 0.5 * (1 + np.sin(2 * np.pi * pulse_hz * tt + ph)) ** 3
            env = np.sin(np.pi * tt / burst_len) ** 0.6 * pulses
            amp = rng.uniform(0.7, 1.0)
            x[s:s + m] += tone[s:s + m] * env * amp
            k += 1
        return pan(x, p) * gain
    cr = cricket(4300, dur / 25, 0.42, 28, -0.6, 1.0, 0.0)
    cr += cricket(4650, dur / 17, 0.55, 23, 0.65, 0.8, 1.0)
    cr += cricket(3950, dur / 13, 0.3, 32, 0.1, 0.45, 2.0)
    cr = filt(cr, [('hp', 2500, 0.7)], circular=True)
    # owl hoots
    def hoot(f, d):
        m = n_of(d)
        tt = np.arange(m) / SR
        ff = f * (1 - 0.08 * smoothstep((tt - d * 0.4) / (d * 0.6)))
        x = osc(ff, shape='sine') + 0.2 * osc(ff * 2, shape='sine') + 0.05 * osc(ff * 3, shape='sine')
        return x * np.sin(np.pi * tt / d) ** 1.5
    owl = np.zeros((2, n))
    for start, p in ((5.6, -0.4), (14.1, 0.45)):
        h = np.zeros(n_of(1.4))
        place(h, hoot(372, 0.45), 0, 1.0)
        place(h, hoot(352, 0.6), n_of(0.55), 0.85)
        h = lp(h, 1500)
        hs = reverb(h, room=0.8, damp=0.3, wet=0.4, tail=0.0)[:, :len(h)]
        place(owl, pan(0.5 * (hs[0] + hs[1]), p), n_of(start), 1.0)
    out = wind * 1.0 + cr * 0.11 + owl * 0.35
    # the owl reverb tails are inside the loop; everything else is periodic.
    return out


def loop_torch(rng):
    dur = 4.0
    n = n_of(dur)
    t = np.arange(n) / SR
    # crackle bed: noise with random amplitude modulation (periodic)
    base = filt(white(n, rng), [('bp', 1600, 0.5), ('hp', 500, 0.7)], circular=True)
    am = filt(np.abs(white(n, rng)), [('lp', 25, 0.7)], circular=True)
    am = np.clip((am - am.mean()) / (am.std() + 1e-9) * 0.5 + 0.5, 0, 1.5)
    bed = base / (np.max(np.abs(base)) + 1e-9) * am * 0.45
    # fire whoosh (low rumble)
    rum = filt(white(n, rng), [('lp', 180, 0.8), ('lp', 220, 0.8)], circular=True)
    rum /= np.max(np.abs(rum)) + 1e-9
    rlfo = 0.7 + 0.3 * np.sin(2 * np.pi * 2 * t / dur) * np.sin(2 * np.pi * 5 * t / dur + 1)
    rum *= rlfo
    # pops (wrapped modulo loop length)
    pops = np.zeros(n)
    for _ in range(46):
        m = n_of(rng.uniform(0.002, 0.012))
        f = rng.uniform(1800, 5200)
        p = white(m, rng) * expdecay(m, m / SR * 0.35)
        p = bp(p, f, 2.5, pad=0.01) * rng.uniform(0.4, 1.0)
        if rng.uniform() < 0.4:
            p += 0.6 * ring([f * 0.5], [0.004], dur=m / SR, phase_rng=rng)[:m]
        s = n_of(rng.uniform(0, dur))
        idx = (np.arange(m) + s) % n
        pops[idx] += p
    pops = filt(pops, [('hp', 900, 0.7)], circular=True)
    pops /= np.max(np.abs(pops)) + 1e-9
    out = bed + rum * 0.5 + pops * 0.8
    return out


# ---------------------------------------------------------------------------
# Music
# ---------------------------------------------------------------------------
def music_menu(rng):
    bpm, bars = 70, 16
    seq_pad = Seq(bpm, bars, tail=4.0)
    seq_lead = Seq(bpm, bars, tail=4.0)
    seq_drum = Seq(bpm, bars, tail=4.0)
    seq_dry = Seq(bpm, bars, tail=0.1)
    dur = seq_pad.dur
    # chords: 2 bars each
    chords = [
        (50, 57, 62, 65),   # Dm
        (46, 53, 58, 62),   # Bb
        (43, 50, 55, 58),   # Gm
        (50, 57, 62, 65),   # Dm
        (50, 57, 62, 65),   # Dm
        (46, 53, 58, 62),   # Bb
        (43, 50, 55, 58),   # Gm
        (45, 52, 57, 61),   # A
    ]
    for i, ch in enumerate(chords):
        cut = 520 + 160 * math.sin(i * 1.1)
        x = pad_chord([midi(m) for m in ch], 2 * seq_pad.bar, rng, cutoff=cut, q=0.9, attack=1.2, release=1.6, voices=3, detune=0.006, shape_mix=0.3)
        seq_pad.add(x, 2 * i, 0, gain=0.55, p=0.0)
        # high shimmer octave, very quiet, alternating pan
        hi = pad_chord([midi(ch[2] + 12), midi(ch[3] + 12)], 2 * seq_pad.bar, rng, cutoff=1400, attack=2.0, release=2.0, voices=2, detune=0.004)
        seq_pad.add(hi, 2 * i, 0, gain=0.12, p=0.5 if i % 2 else -0.5)
    # drone: loop-aligned frequencies, continuous for the whole loop
    fD2 = loop_freq(midi(38), dur)
    fD1 = loop_freq(midi(26), dur)
    n = seq_dry.n
    t = np.arange(n) / SR
    breath = 0.85 + 0.15 * np.sin(2 * np.pi * 3 * t / dur)
    drone = (osc(fD2, n / SR, 'sine') + 0.6 * osc(fD1, n / SR, 'tri') + 0.15 * osc(fD2 * 2, n / SR, 'sine')) * breath
    drone = lp(drone, 180, circular=True)
    seq_dry.add(drone, 0, 0, gain=0.22)
    # lead melody
    melody = [
        (0, 0, 69, 3), (1, 0, 65, 2), (1, 2, 64, 2), (2, 0, 62, 6),
        (4, 0, 65, 2), (4, 2, 67, 1), (4, 3, 69, 3), (5, 2, 70, 2), (6, 0, 69, 6),
        (8, 0, 74, 2), (8, 2, 72, 2), (9, 0, 69, 3), (10, 0, 70, 2), (10, 2, 69, 2), (11, 0, 65, 4),
        (12, 0, 67, 2), (12, 2, 65, 2), (13, 0, 64, 4), (14, 0, 61, 2), (14, 2, 64, 2), (15, 0, 64, 4),
    ]
    for bar, beat, m, dbeats in melody:
        x = lead_tone(midi(m), dbeats * seq_lead.beat * 0.9, rng, attack=0.15, release=0.7)
        seq_lead.add(x, bar, beat, gain=0.48, p=0.15)
    lead = fb_delay(seq_lead.buf, seq_lead.beat * 1.5, fb=0.42, mix_wet=0.45, damp_hz=3000, tail=0.0)
    lead = np.stack([lead[0], np.concatenate([np.zeros(n_of(0.012)), lead[1][:-n_of(0.012)]])])  # width
    # tom pulse
    for bar in range(bars):
        seq_drum.add(tom(rng), bar, 0, gain=0.5 + 0.1 * (bar % 2))
        if bar % 2 == 0:
            seq_drum.add(tom(rng, f0=80, f1=48), bar, 2.5, gain=0.3)
        if bar % 4 == 3:
            seq_drum.add(tom(rng, f0=70, f1=44), bar, 3.5, gain=0.25)
    # busses -> reverb, wrap tails
    wet_pad = reverb(seq_pad.buf, room=0.88, damp=0.3, wet=0.5, dry=0.8, tail=0.0)
    wet_lead = reverb(lead, room=0.85, damp=0.35, wet=0.45, dry=0.9, tail=0.0)
    wet_drum = reverb(seq_drum.buf, room=0.8, damp=0.5, wet=0.35, dry=0.9, tail=0.0)
    mixed = seq_pad.wrap(wet_pad) + seq_lead.wrap(wet_lead) + seq_drum.wrap(wet_drum) + seq_dry.wrap()
    mixed = hp(mixed, 28, circular=True)
    return softclip(mixed / (np.max(np.abs(mixed)) + 1e-9) * 1.1, 1.15)


def music_night(rng):
    bpm, bars = 120, 48
    S = lambda tail=4.0: Seq(bpm, bars, tail=tail)
    s_bass, s_drum, s_pad, s_pluck, s_stab, s_fx = S(1.0), S(3.0), S(4.0), S(4.0), S(4.0), S(3.0)
    beat, bar_len = s_bass.beat, s_bass.bar
    # i - VI - III - VII in D minor, 2 bars each -> 8-bar phrase
    prog = [
        ((38, 50, 53, 57, 62), 38),   # Dm  (D F A D)
        ((34, 46, 50, 53, 58), 34),   # Bb
        ((41, 53, 57, 60, 65), 41),   # F
        ((36, 48, 52, 55, 60), 36),   # C
    ]
    def section(bar):
        return min(2, bar // 16)
    # --- pad
    for bar in range(0, bars, 2):
        ch, root = prog[(bar // 2) % 4]
        sec = section(bar)
        cut = [650, 900, 1300][sec]
        x = pad_chord([midi(m) for m in ch[1:]], 2 * bar_len, rng, cutoff=cut, q=0.9, attack=0.5, release=0.9, voices=3, detune=0.006)
        s_pad.add(x, bar, 0, gain=0.42 + 0.06 * sec)
    # --- bass: filtered saw 8ths
    pat = [0, 0, 12, 0, 0, 12, 0, 7]
    acc = [1.0, 0.6, 0.8, 0.6, 0.9, 0.8, 0.6, 0.7]
    for bar in range(bars):
        ch, root = prog[(bar // 2) % 4]
        sec = section(bar)
        for k in range(8):
            m = root + pat[k]
            if sec == 2 and k == 7:
                m = root + 10  # minor 7th push
            f = midi(m)
            d = beat * 0.5 * 0.9
            nn = n_of(d)
            x = osc(f, d, 'saw') + 0.35 * osc(f, d, 'square') * 0.5 + 0.5 * osc(f / 2, d, 'sine')
            cut = (380 + 240 * sec) * (1.6 if acc[k] >= 0.9 else 1.0)
            x = filt(x, [('lp', cut, 1.8), ('hp', 35, 0.7)], pad=0.1)
            x *= adsr(nn, a=0.004, d=0.08, s=0.55, r=0.03)
            s_bass.add(x, bar, k * 0.5, gain=0.6 * acc[k])
        if sec >= 1 and bar % 8 == 7:
            # pickup run into the next phrase
            pass
    # --- drums
    for bar in range(bars):
        sec = section(bar)
        kicks = [0, 2] if sec == 0 else [0, 1.5, 2, 3.5] if sec == 1 else [0, 1.5, 2, 2.75, 3.5]
        for b in kicks:
            s_drum.add(kick(rng), bar, b, gain=0.95 if b in (0, 2) else 0.7)
        if sec >= 1 or bar >= 8:
            for b in (1, 3):
                s_drum.add(snare(rng), bar, b, gain=0.55 if sec >= 1 else 0.4)
            if sec == 2 and bar % 4 == 3:
                s_drum.add(snare(rng), bar, 3.75, gain=0.35)
        if sec >= 1:
            steps = np.arange(0, 4, 0.5) if sec == 1 else np.arange(0, 4, 0.25)
            for b in steps:
                off = (b % 1.0) != 0
                s_drum.add(hat(rng, open_=(sec == 2 and b % 2 == 1.5)), bar, b, gain=(0.22 if off else 0.3) * (0.9 + 0.2 * rng.uniform()), p=0.25)
        # phrase-ending riser
        if bar % 8 == 7:
            nn = n_of(bar_len)
            tt = np.arange(nn) / SR
            nz = white(nn, rng)
            f = 300 * (5000 / 300) ** (tt / bar_len)
            ris = biquad_tv(nz, 'bp', f, 2.0, block=512) * (tt / bar_len) ** 2
            s_fx.add(fade(ris, 0.01, 0.02), bar, 0, gain=0.22 + 0.08 * sec)
            s_fx.add(kick(rng, f0=200, f1=35, tau=0.5), bar + 1, 0, gain=0.35) if bar + 1 < bars else None
    # --- pluck arpeggio (from bar 16)
    pattern16 = [0, 2, 4, 6, 5, 3, 1, 2, 0, 2, 4, 7, 6, 4, 2, 1]
    for bar in range(16, bars):
        ch, root = prog[(bar // 2) % 4]
        sec = section(bar)
        tones = [root + 24 + (m - root) for m in ch[1:]]  # chord tones up an octave or two
        tones = sorted(set(tones + [x + 12 for x in tones]))[:8]
        step = 0.25 if sec == 2 else 0.5
        for i, b in enumerate(np.arange(0, 4, step)):
            idx = pattern16[i if sec == 2 else i * 2]
            m = tones[idx % len(tones)]
            x = pluck(midi(m), 0.35, rng, bright=0.6 + 0.2 * sec)
            s_pluck.add(x, bar, b, gain=0.26 * (1.0 if i % 4 == 0 else 0.75), p=-0.4 + 0.8 * ((i % 3) / 2))
    pluck_bus = fb_delay(s_pluck.buf, beat * 0.75, fb=0.38, mix_wet=0.4, damp_hz=3500, tail=0.0)
    # --- tension stabs
    for bar in range(bars):
        sec = section(bar)
        hit = (sec >= 1 and bar % 8 == 7) or (sec == 2 and bar % 4 == 3) or (sec == 0 and bar % 16 == 15)
        if not hit:
            continue
        ch, root = prog[(bar // 2) % 4]
        d = 0.9
        nn = n_of(d)
        x = np.zeros(nn)
        for m in (root + 24, root + 25, root + 31, root + 36):
            x += osc(midi(m), d, 'saw', rng.uniform(0, 6))
        x = filt(x, [('hp', 350, 0.8), ('lp', 4500, 0.7)]) * expdecay(nn, 0.28) * adsr(nn, a=0.003, d=0.0, s=1, r=0.2)
        s_stab.add(softclip(x, 1.5), bar, 3.5, gain=0.3)
        if sec == 2:
            s_stab.add(softclip(x, 1.5), bar, 3.75, gain=0.18)
    # --- busses
    wet_pad = reverb(s_pad.buf, room=0.86, damp=0.35, wet=0.45, dry=0.85, tail=0.0)
    wet_pluck = reverb(pluck_bus, room=0.8, damp=0.4, wet=0.35, dry=0.9, tail=0.0)
    wet_stab = reverb(s_stab.buf, room=0.85, damp=0.3, wet=0.6, dry=0.8, tail=0.0)
    wet_drum = reverb(s_drum.buf, room=0.6, damp=0.5, wet=0.14, dry=1.0, tail=0.0)
    wet_fx = reverb(s_fx.buf, room=0.8, damp=0.4, wet=0.4, dry=0.8, tail=0.0)
    mixed = (s_pad.wrap(wet_pad) + s_bass.wrap() + s_drum.wrap(wet_drum) + s_pluck.wrap(wet_pluck)
             + s_stab.wrap(wet_stab) + s_fx.wrap(wet_fx))
    mixed = hp(mixed, 28, circular=True)
    mixed = mixed / (np.max(np.abs(mixed)) + 1e-9)
    return softclip(mixed * 1.25, 1.3)


# ---------------------------------------------------------------------------
# Catalogue: name -> (generator, target peak dBFS)
# ---------------------------------------------------------------------------
SOUNDS = {
    'shovel_swing':     (sfx_shovel_swing, -6.0),
    'shovel_hit':       (sfx_shovel_hit, -2.0),
    'handgun_shot':     (sfx_handgun_shot, -1.0),
    'shotgun_shot':     (sfx_shotgun_shot, -1.0),
    'dry_fire':         (sfx_dry_fire, -6.0),
    'pickup':           (sfx_pickup, -5.0),
    'pickup_weapon':    (sfx_pickup_weapon, -4.0),
    'crate_hit':        (sfx_crate_hit, -4.0),
    'crate_break':      (sfx_crate_break, -2.5),
    'zombie_rise':      (sfx_zombie_rise, -3.0),
    'zombie_groan':     (sfx_zombie_groan, -3.5),
    'zombie_hit':       (sfx_zombie_hit, -3.0),
    'zombie_die':       (sfx_zombie_die, -3.0),
    'skeleton_rattle':  (sfx_skeleton_rattle, -4.0),
    'skeleton_die':     (sfx_skeleton_die, -3.5),
    'player_hurt':      (sfx_player_hurt, -2.0),
    'player_die':       (sfx_player_die, -1.5),
    'heal':             (sfx_heal, -5.0),
    'flashlight_click': (sfx_flashlight_click, -6.0),
    'ui_click':         (sfx_ui_click, -9.0),
    'ui_hover':         (sfx_ui_hover, -12.0),
    'victory':          (sfx_victory, -2.0),
    'defeat':           (sfx_defeat, -2.0),
    'dawn':             (sfx_dawn, -2.5),
    'ambience_night':   (loop_ambience_night, -12.0),
    'torch_loop':       (loop_torch, -8.0),
    'music_menu':       (music_menu, -3.0),
    'music_night':      (music_night, -3.0),
}
LOOPS = {'ambience_night', 'torch_loop', 'music_menu', 'music_night'}


# ---------------------------------------------------------------------------
# IO / verification
# ---------------------------------------------------------------------------
def write_wav(path, x):
    x = np.asarray(x, float)
    if x.ndim == 1:
        x = x[None, :]
    x = np.clip(x, -1, 1)
    data = (x.T * 32767).round().astype('<i2')
    with wave.open(path, 'wb') as w:
        w.setnchannels(x.shape[0])
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(data.tobytes())


def run(cmd):
    r = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    return r.returncode, r.stderr.strip()


def encode(wav, name, out_dir):
    notes = []
    ogg = os.path.join(out_dir, name + '.ogg')
    mp3 = os.path.join(out_dir, name + '.mp3')
    # ogg: libvorbis if available, else ffmpeg's built-in (experimental, stereo-only) vorbis encoder
    rc, err = run([FFMPEG, '-hide_banner', '-loglevel', 'error', '-y', '-i', wav, '-c:a', 'libvorbis', '-q:a', '5', ogg])
    if rc != 0:
        rc, err = run([FFMPEG, '-hide_banner', '-loglevel', 'error', '-y', '-i', wav, '-ac', '2', '-c:a', 'vorbis', '-strict', '-2', '-q:a', '5', ogg])
        notes.append('ogg: built-in vorbis (stereo upmix)' if rc == 0 else 'ogg FAILED: ' + err.splitlines()[-1] if err else 'ogg FAILED')
        if rc != 0 and os.path.exists(ogg):
            os.remove(ogg)
    rc, err = run([FFMPEG, '-hide_banner', '-loglevel', 'error', '-y', '-i', wav, '-c:a', 'libmp3lame', '-q:a', '4', mp3])
    if rc != 0:
        notes.append('mp3 FAILED: ' + (err.splitlines()[-1] if err else '?'))
    return notes


def probe_duration(path):
    r = subprocess.run([FFPROBE, '-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', path],
                       stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    try:
        return float(r.stdout.strip())
    except ValueError:
        return float('nan')


def analyse(x, is_loop):
    x2 = x if x.ndim == 2 else x[None, :]
    peak = float(np.max(np.abs(x2)))
    rms = float(np.sqrt(np.mean(x2 ** 2)))
    dc = float(np.max(np.abs(np.mean(x2, axis=-1))))
    info = {
        'peak_db': 20 * math.log10(max(peak, 1e-12)),
        'rms_db': 20 * math.log10(max(rms, 1e-12)),
        'dc': dc,
        'nan': bool(np.isnan(x2).any()),
        'clip': int(np.sum(np.abs(x2) > 0.999)),
    }
    if is_loop:
        m = n_of(0.02)
        head = float(np.sqrt(np.mean(x2[:, :m] ** 2)))
        tail = float(np.sqrt(np.mean(x2[:, -m:] ** 2)))
        # seam jump: |x[0]-x[-1]| relative to the largest sample-to-sample jump
        # anywhere inside the file (<= 1 means the seam is no sharper than the
        # sound's own transients, i.e. no click is introduced by looping)
        jump = float(np.max(np.abs(x2[:, 0] - x2[:, -1])))
        biggest = float(np.max(np.abs(np.diff(x2, axis=-1)))) + 1e-9
        info.update(head_db=20 * math.log10(max(head, 1e-12)), tail_db=20 * math.log10(max(tail, 1e-12)),
                    seam_ratio=jump / biggest)
    return info


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('names', nargs='*', help='subset of sound names (default: all)')
    ap.add_argument('--wav-dir', default=os.environ.get('OPG_AUDIO_WAV_DIR') or os.path.join(tempfile.gettempdir(), 'opg_audio_wav'))
    ap.add_argument('--out-dir', default=OUT_DIR)
    ap.add_argument('--no-encode', action='store_true')
    args = ap.parse_args()

    names = args.names or list(SOUNDS)
    bad = [n for n in names if n not in SOUNDS]
    if bad:
        sys.exit('unknown sound(s): ' + ', '.join(bad))
    os.makedirs(args.wav_dir, exist_ok=True)
    os.makedirs(args.out_dir, exist_ok=True)

    rows = []
    problems = []
    for name in names:
        gen, target_db = SOUNDS[name]
        x = gen(rng_for(name))
        x = np.asarray(x, float)
        x = x - np.mean(x, axis=-1, keepdims=True) if name not in LOOPS else x
        x = normalize(x, target_db)
        info = analyse(x, name in LOOPS)
        wav = os.path.join(args.wav_dir, name + '.wav')
        write_wav(wav, x)
        dur = x.shape[-1] / SR
        notes = []
        if not args.no_encode:
            notes += encode(wav, name, args.out_dir)
            for ext in ('ogg', 'mp3'):
                p = os.path.join(args.out_dir, f'{name}.{ext}')
                if os.path.exists(p):
                    d = probe_duration(p)
                    if not (abs(d - dur) < 0.15 or (ext == 'mp3' and abs(d - dur) < 0.2)):
                        notes.append(f'{ext} duration {d:.3f}s != {dur:.3f}s')
                else:
                    notes.append(f'{ext} missing')
        if info['nan']:
            problems.append(f'{name}: NaN')
        if info['clip'] > 0:
            problems.append(f'{name}: {info["clip"]} clipped samples')
        if info['dc'] > 0.01:
            problems.append(f'{name}: DC offset {info["dc"]:.3f}')
        ch = 'st' if x.ndim == 2 else 'mo'
        loopcol = ''
        if name in LOOPS:
            loopcol = f"head {info['head_db']:6.1f} tail {info['tail_db']:6.1f} seam x{info['seam_ratio']:.1f}"
            if info['seam_ratio'] > 1.0:
                problems.append(f'{name}: loop seam jump x{info["seam_ratio"]:.1f}')
        rows.append((name, ch, dur, info['peak_db'], info['rms_db'], loopcol, '; '.join(notes)))
        print(f"{name:18s} {ch} {dur:7.3f}s  peak {info['peak_db']:6.2f} dB  rms {info['rms_db']:6.1f} dB  {loopcol:42s} {'; '.join(notes)}", flush=True)

    print()
    print(f'{len(rows)} sounds -> {args.out_dir}  (wavs in {args.wav_dir})')
    if problems:
        print('PROBLEMS:')
        for p in problems:
            print('  -', p)
        sys.exit(1)
    print('all checks passed')


if __name__ == '__main__':
    main()
