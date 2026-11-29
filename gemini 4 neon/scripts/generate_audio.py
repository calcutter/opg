#!/usr/bin/env python3
"""
Procedural audio generator for OPG (dark mountain-village top-down survival shooter).
Synthesizes 1 seamless looping music track and 19 crisp SFX using NumPy + wave,
then encodes each asset to both .mp3 and .ogg via ffmpeg into public/assets/audio/.
"""

import os
import subprocess
import tempfile
import wave
from pathlib import Path

import numpy as np

SR = 44100
FFMPEG_BIN = "/opt/homebrew/bin/ffmpeg"

SCRIPT_DIR = Path(__file__).resolve().parent
PROJECT_ROOT = SCRIPT_DIR.parent
OUT_DIR = PROJECT_ROOT / "public" / "assets" / "audio"


# ---------------------------------------------------------------------------
# DSP Utilities (all vectorized NumPy, stereo shape: (N, 2) or mono (N,))
# ---------------------------------------------------------------------------

def to_stereo(x: np.ndarray, pan: float = 0.0) -> np.ndarray:
    """Convert mono to stereo with equal-power pan in [-1, 1]."""
    if x.ndim == 2:
        return x.astype(np.float64, copy=False)
    pan = float(np.clip(pan, -1.0, 1.0))
    angle = (pan + 1.0) * (np.pi / 4.0)
    left = x * np.cos(angle)
    right = x * np.sin(angle)
    return np.stack([left, right], axis=-1)


def fft_filter(x: np.ndarray, low: float | None = None, high: float | None = None, order: int = 2) -> np.ndarray:
    """Zero-phase Butterworth-like magnitude filter in the frequency domain."""
    was_mono = x.ndim == 1
    sig = x[:, None] if was_mono else x
    n = sig.shape[0]
    fft_n = 1 << (n - 1).bit_length()
    freqs = np.fft.rfftfreq(fft_n, d=1.0 / SR).astype(np.float32)
    resp = np.ones_like(freqs)
    if high is not None and high > 0:
        resp *= 1.0 / np.sqrt(1.0 + (freqs / np.float32(high)) ** (2 * order))
    if low is not None and low > 0:
        with np.errstate(divide="ignore"):
            ratio = np.where(freqs > 0, np.float32(low) / freqs, np.float32(1e6))
        resp *= 1.0 / np.sqrt(1.0 + ratio ** (2 * order))
        resp[0] = 0.0
    spec = np.fft.rfft(sig.astype(np.float32, copy=False), n=fft_n, axis=0)
    out = np.fft.irfft(spec * resp[:, None], n=fft_n, axis=0)[:n]
    return out[:, 0] if was_mono else out


def fft_resonant_bp(x: np.ndarray, center: float, q: float = 4.0) -> np.ndarray:
    """Resonant bandpass filter centered at `center` Hz with quality factor `q`."""
    was_mono = x.ndim == 1
    sig = x[:, None] if was_mono else x
    n = sig.shape[0]
    fft_n = 1 << (n - 1).bit_length()
    freqs = np.fft.rfftfreq(fft_n, d=1.0 / SR).astype(np.float32)
    bw = np.float32(max(center / max(q, 0.1), 1.0))
    resp = 1.0 / np.sqrt(1.0 + ((freqs - np.float32(center)) / (np.float32(0.5) * bw)) ** 2)
    resp[0] = 0.0
    spec = np.fft.rfft(sig.astype(np.float32, copy=False), n=fft_n, axis=0)
    out = np.fft.irfft(spec * resp[:, None], n=fft_n, axis=0)[:n]
    return out[:, 0] if was_mono else out


def colored_noise(n: int, rng: np.random.Generator, beta: float = 0.0) -> np.ndarray:
    """Generate white (beta=0), pink (beta=1), or brown (beta=2) noise."""
    w = rng.standard_normal(n)
    if beta == 0.0:
        return w
    spec = np.fft.rfft(w)
    freqs = np.fft.rfftfreq(n, d=1.0 / SR)
    scale = np.ones_like(freqs)
    scale[1:] = 1.0 / (freqs[1:] ** (beta / 2.0))
    scale[0] = 0.0
    out = np.fft.irfft(spec * scale, n=n)
    std = np.std(out)
    return out / std if std > 1e-9 else out


def soft_clip(x: np.ndarray, drive: float = 1.5) -> np.ndarray:
    if drive <= 1e-6:
        return x
    return np.tanh(x * drive) / np.tanh(drive)


def env_attack_decay(n: int, attack_s: float, decay_s: float | None = None, curve: float = 1.0) -> np.ndarray:
    t = np.arange(n, dtype=np.float64) / SR
    att = np.ones(n, dtype=np.float64)
    if attack_s > 0:
        att = np.clip(t / attack_s, 0.0, 1.0) ** 0.7
    if decay_s is None:
        dec = np.ones(n, dtype=np.float64)
    else:
        t_dec = np.maximum(0.0, t - attack_s)
        dec = np.exp(-((t_dec / max(decay_s, 1e-5)) ** curve))
    return att * dec


def fade_edges(x: np.ndarray, fade_in_s: float = 0.002, fade_out_s: float = 0.008) -> np.ndarray:
    n = x.shape[0]
    out = x.copy()
    fi = min(int(fade_in_s * SR), n // 2)
    fo = min(int(fade_out_s * SR), n // 2)
    if fi > 0:
        ramp = 0.5 * (1.0 - np.cos(np.linspace(0.0, np.pi, fi)))
        out[:fi] *= ramp[:, None] if out.ndim == 2 else ramp
    if fo > 0:
        ramp = 0.5 * (1.0 + np.cos(np.linspace(0.0, np.pi, fo)))
        out[-fo:] *= ramp[:, None] if out.ndim == 2 else ramp
    return out


def convolve_reverb(
    sig: np.ndarray,
    rng: np.random.Generator,
    rt60: float = 1.2,
    mix: float = 0.25,
    lowcut: float = 120.0,
    highcut: float = 4200.0,
    predelay_ms: float = 12.0,
    tail_extend: bool = False,
) -> np.ndarray:
    """Fast FFT convolution stereo algorithmic reverb."""
    st = to_stereo(sig)
    n = st.shape[0]
    ir_len = int(min(rt60 * 1.4, 3.5) * SR)
    t = np.arange(ir_len, dtype=np.float64) / SR
    decay = np.exp(-6.907755 * t / max(rt60, 0.05))
    # Smooth onset on IR to avoid harsh metallic slap
    onset = np.clip(t / 0.012, 0.0, 1.0)
    ir_l = rng.standard_normal(ir_len) * decay * onset
    ir_r = rng.standard_normal(ir_len) * decay * onset
    ir = np.stack([ir_l, ir_r], axis=-1)
    ir = fft_filter(ir, low=lowcut, high=highcut, order=2)

    pre = int((predelay_ms / 1000.0) * SR)
    if pre > 0:
        ir = np.concatenate([np.zeros((pre, 2)), ir], axis=0)
    # Normalize IR energy
    ir_rms = np.sqrt(np.mean(ir ** 2) * ir.shape[0])
    if ir_rms > 1e-9:
        ir = ir / ir_rms

    total = n + ir.shape[0] - 1
    fft_n = 1 << (total - 1).bit_length()
    wet = np.fft.irfft(
        np.fft.rfft(st.astype(np.float32, copy=False), n=fft_n, axis=0)
        * np.fft.rfft(ir.astype(np.float32, copy=False), n=fft_n, axis=0),
        n=fft_n,
        axis=0,
    )
    if tail_extend:
        out_len = total
        dry = np.zeros((out_len, 2))
        dry[:n] = st
        wet = wet[:out_len]
    else:
        dry = st
        wet = wet[:n]
    return dry * (1.0 - mix) + wet * mix


def stereo_delay(
    sig: np.ndarray,
    delay_l_s: float = 0.375,
    delay_r_s: float = 0.5625,
    feedback: float = 0.35,
    mix: float = 0.25,
    highcut: float = 2800.0,
) -> np.ndarray:
    """Multi-tap stereo feedback-like delay (computed iteratively over taps)."""
    st = to_stereo(sig)
    n = st.shape[0]
    wet = np.zeros_like(st)
    dl = int(delay_l_s * SR)
    dr = int(delay_r_s * SR)
    tap_l = fft_filter(st[:, 0], low=180.0, high=highcut, order=1)
    tap_r = fft_filter(st[:, 1], low=180.0, high=highcut, order=1)
    gain = 1.0
    for k in range(1, 7):
        gain *= feedback
        if gain < 0.015:
            break
        off_l = k * dl
        off_r = k * dr
        if off_l < n:
            wet[off_l:, 0] += tap_l[: n - off_l] * gain
        if off_r < n:
            wet[off_r:, 1] += tap_r[: n - off_r] * gain
        # Ping-pong cross
        tap_l, tap_r = tap_r, tap_l
    return st * (1.0 - mix) + wet * mix


def normalize(sig: np.ndarray, peak_db: float = -1.0) -> np.ndarray:
    st = to_stereo(sig)
    peak = np.max(np.abs(st))
    if peak < 1e-9:
        return st
    target = 10.0 ** (peak_db / 20.0)
    return st * (target / peak)


def midi_to_hz(midi: float) -> float:
    return 440.0 * (2.0 ** ((midi - 69.0) / 12.0))


def add_at(buf: np.ndarray, clip: np.ndarray, start_sample: int) -> None:
    """Mix `clip` into `buf` starting at `start_sample` (bounds-safe)."""
    if start_sample >= buf.shape[0]:
        return
    clip_st = to_stereo(clip) if buf.ndim == 2 else clip
    if start_sample < 0:
        clip_st = clip_st[-start_sample:]
        start_sample = 0
    end = min(buf.shape[0], start_sample + clip_st.shape[0])
    length = end - start_sample
    if length > 0:
        buf[start_sample:end] += clip_st[:length]


# ---------------------------------------------------------------------------
# 1. Atmospheric Mountain-Night Survival Music Loop (~48.0s seamless loop)
# ---------------------------------------------------------------------------

def gen_music_night() -> np.ndarray:
    rng = np.random.default_rng(1001)
    bpm = 80.0
    beat_s = 60.0 / bpm          # 0.75s
    bar_s = beat_s * 4.0         # 3.0s
    num_bars = 16
    loop_s = bar_s * num_bars    # 48.0s
    xfade_s = 3.0                # 1 bar overlap for seamless crossfade
    total_s = loop_s + xfade_s   # 51.0s
    n_total = int(round(total_s * SR))
    n_loop = int(round(loop_s * SR))
    n_xfade = int(round(xfade_s * SR))
    t = np.arange(n_total, dtype=np.float64) / SR

    mix = np.zeros((n_total, 2), dtype=np.float64)

    # Chord progression (4 bars each, plus 1 extra bar of bar 1 at end for crossfade):
    # Bars 0-3: Dm    (D2, A2, D3, F3, A3)
    # Bars 4-7: Bbmaj7(Bb1, F2, Bb2, D3, A3)
    # Bars 8-11: Eb/D (Eb2, Bb2, Eb3, G3)  <- dark Phrygian bII
    # Bars 12-15: A7b9(A1, E2, A2, C#3, G3, Bb3) -> tension resolving to Dm
    chords = [
        (38, [50, 53, 57, 62]),      # Dm
        (34, [46, 53, 57, 62]),      # Bbmaj7
        (39, [51, 55, 58, 63]),      # Eb (Phrygian bII)
        (33, [45, 52, 55, 58]),      # A7b9 / dim tension
    ]

    # --- Layer 1: Deep Sub-Bass Drone ---
    bass = np.zeros((n_total, 2), dtype=np.float64)
    for bar in range(num_bars + 1):
        c_idx = (bar // 4) % 4
        root_midi = chords[c_idx][0]
        f0 = midi_to_hz(root_midi - 12)  # Sub octave (D1=36.7Hz, Bb0=29.1Hz -> clamp >= 32Hz)
        if f0 < 34.0:
            f0 *= 2.0
        f1 = midi_to_hz(root_midi)
        s0 = int(bar * bar_s * SR)
        seg_len = int((bar_s + 0.6) * SR)
        tt = np.arange(seg_len, dtype=np.float64) / SR
        env = np.minimum(1.0, tt / 0.45) * np.minimum(1.0, np.maximum(0.0, (bar_s + 0.6 - tt) / 0.6))
        # Subtle slow detuned sub + dark fifth
        sub_l = (
            0.65 * np.sin(2 * np.pi * f0 * tt)
            + 0.35 * np.sin(2 * np.pi * (f1 * 0.999) * tt)
            + 0.15 * np.sin(2 * np.pi * (f1 * 1.5) * tt)
        )
        sub_r = (
            0.65 * np.sin(2 * np.pi * (f0 * 1.0008) * tt)
            + 0.35 * np.sin(2 * np.pi * (f1 * 1.001) * tt)
            + 0.15 * np.sin(2 * np.pi * (f1 * 1.501) * tt)
        )
        # Slow breathing LFO
        breath = 0.82 + 0.18 * np.sin(2 * np.pi * 0.166 * tt)
        seg = np.stack([sub_l, sub_r], axis=-1) * (env * breath)[:, None]
        add_at(bass, seg, s0)
    bass = fft_filter(soft_clip(bass, 1.3), low=28.0, high=220.0, order=2)
    mix += bass * 0.34

    # --- Layer 2: Dark Bowed Alpine Pad ---
    pad = np.zeros((n_total, 2), dtype=np.float64)
    for sec in range(5):  # 4 sections + 1 bar wrap
        c_idx = sec % 4
        notes = chords[c_idx][1]
        start_s = sec * 4 * bar_s
        dur_s = (4 * bar_s if sec < 4 else bar_s) + 1.5
        s0 = int(start_s * SR)
        seg_len = int(dur_s * SR)
        tt = np.arange(seg_len, dtype=np.float64) / SR
        env = np.minimum(1.0, tt / 1.8) * np.minimum(1.0, np.maximum(0.0, (dur_s - tt) / 1.5))
        chord_sig = np.zeros((seg_len, 2), dtype=np.float64)
        for idx, m in enumerate(notes):
            freq = midi_to_hz(m)
            vib = 1.0 + 0.0025 * np.sin(2 * np.pi * (0.25 + idx * 0.07) * tt + idx)
            phase_l = 2 * np.pi * np.cumsum(freq * 0.9985 * vib) / SR
            phase_r = 2 * np.pi * np.cumsum(freq * 1.0015 * vib) / SR
            # Warm dark harmonic stack (1st, 2nd, 3rd, 5th)
            wl = np.sin(phase_l) + 0.35 * np.sin(2 * phase_l) + 0.14 * np.sin(3 * phase_l)
            wr = np.sin(phase_r) + 0.35 * np.sin(2 * phase_r) + 0.14 * np.sin(3 * phase_r)
            pan = -0.5 + (idx / max(len(notes) - 1, 1))
            chord_sig += to_stereo(wl, pan * 0.7) * 0.5 + to_stereo(wr, -pan * 0.7) * 0.5
        chord_sig *= env[:, None] * (0.22 / len(notes))
        add_at(pad, chord_sig, s0)
    # Slow evolving brightness filter via crossfade of dark & mid-dark
    pad_dark = fft_filter(pad, low=110.0, high=650.0, order=2)
    pad_mid = fft_filter(pad, low=140.0, high=1650.0, order=2)
    lfo = 0.5 - 0.5 * np.cos(2 * np.pi * t / (8.0 * bar_s))
    pad = pad_dark * (1.0 - 0.55 * lfo[:, None]) + pad_mid * (0.55 * lfo[:, None])
    mix += pad * 0.34
    reverb_send = pad * 0.42

    # --- Layer 3: Eerie Distant Alpine Wind ---
    wind_l = colored_noise(n_total, rng, beta=1.1)
    wind_r = colored_noise(n_total, rng, beta=1.1)
    wind = np.stack([wind_l, wind_r], axis=-1)
    w_low = fft_filter(wind, low=160.0, high=420.0, order=2)
    w_high = fft_filter(wind, low=480.0, high=1150.0, order=2)
    gust_l = (0.5 + 0.5 * np.sin(2 * np.pi * t / 12.0 + 0.4)) ** 1.6
    gust_r = (0.5 + 0.5 * np.sin(2 * np.pi * t / 16.0 + 2.1)) ** 1.6
    wind_mix = np.stack([
        w_low[:, 0] * 0.65 + w_high[:, 0] * 0.45 * gust_l,
        w_low[:, 1] * 0.65 + w_high[:, 1] * 0.45 * gust_r,
    ], axis=-1)
    mix += wind_mix * 0.075

    # --- Layer 4: Pulsing Heartbeat Kick & Low Mountain Tom Rhythm ---
    perc = np.zeros((n_total, 2), dtype=np.float64)

    def make_heartbeat(freq_start: float, freq_end: float, dur: float, amp: float) -> np.ndarray:
        nn = int(dur * SR)
        tt = np.arange(nn, dtype=np.float64) / SR
        f = freq_end + (freq_start - freq_end) * np.exp(-tt / 0.045)
        ph = 2 * np.pi * np.cumsum(f) / SR
        body = np.sin(ph) * np.exp(-tt / 0.14) * np.minimum(1.0, tt / 0.004)
        thump = fft_filter(rng.standard_normal(nn), low=40.0, high=180.0) * np.exp(-tt / 0.03) * 0.25
        return soft_clip((body + thump) * amp, 1.4)

    def make_low_tom(freq: float, amp: float) -> np.ndarray:
        nn = int(0.32 * SR)
        tt = np.arange(nn, dtype=np.float64) / SR
        f = freq * (1.0 + 0.25 * np.exp(-tt / 0.025))
        ph = 2 * np.pi * np.cumsum(f) / SR
        body = (np.sin(ph) + 0.25 * np.sin(2.0 * ph) * np.exp(-tt / 0.05)) * np.exp(-tt / 0.11)
        skin = fft_filter(rng.standard_normal(nn), low=120.0, high=600.0) * np.exp(-tt / 0.015) * 0.35
        return (body + skin) * amp

    for bar in range(num_bars + 1):
        bar_t = bar * bar_s
        # Subtle tension build across bars 0..15
        intensity = 0.55 + 0.45 * ((bar % num_bars) / float(num_bars))
        # Lub-dub heartbeat on beat 1 and beat 1.38
        add_at(perc, to_stereo(make_heartbeat(86.0, 36.0, 0.35, 0.55 * intensity), 0.0), int(bar_t * SR))
        add_at(perc, to_stereo(make_heartbeat(74.0, 34.0, 0.28, 0.38 * intensity), 0.0), int((bar_t + 0.38 * beat_s) * SR))
        # Second softer pulse on beat 3
        add_at(perc, to_stereo(make_heartbeat(78.0, 35.0, 0.30, 0.42 * intensity), 0.0), int((bar_t + 2.0 * beat_s) * SR))
        # From bar 4 onward, sparse atmospheric frame-drum / low toms
        if (bar % num_bars) >= 4:
            add_at(perc, to_stereo(make_low_tom(98.0, 0.22 * intensity), -0.35), int((bar_t + 1.5 * beat_s) * SR))
            add_at(perc, to_stereo(make_low_tom(82.0, 0.26 * intensity), 0.32), int((bar_t + 3.5 * beat_s) * SR))
        if (bar % num_bars) >= 8:
            add_at(perc, to_stereo(make_low_tom(116.0, 0.16 * intensity), -0.5), int((bar_t + 2.75 * beat_s) * SR))

    mix += perc * 0.48
    reverb_send += perc * 0.16

    # --- Layer 5: Sparse Haunting Plucked Minor/Phrygian Motif ---
    pluck_bus = np.zeros((n_total, 2), dtype=np.float64)

    def make_pluck(midi_note: float, amp: float = 0.4, dur: float = 1.6) -> np.ndarray:
        nn = int(dur * SR)
        tt = np.arange(nn, dtype=np.float64) / SR
        f = midi_to_hz(midi_note)
        # FM metallic-harp pluck
        mod = 1.4 * np.exp(-tt / 0.06) * np.sin(2 * np.pi * (f * 2.0) * tt)
        sig = (
            np.sin(2 * np.pi * f * tt + mod) * np.exp(-tt / 0.52)
            + 0.32 * np.sin(2 * np.pi * (f * 2.0) * tt) * np.exp(-tt / 0.22)
            + 0.12 * np.sin(2 * np.pi * (f * 3.0) * tt) * np.exp(-tt / 0.10)
        )
        # Tiny pick transient
        pick = fft_filter(rng.standard_normal(nn), low=900.0, high=3500.0) * np.exp(-tt / 0.008) * 0.25
        env = np.minimum(1.0, tt / 0.003)
        return (sig + pick) * env * amp

    # Sparse haunting D Phrygian motif (bar_offset_in_beats, midi, velocity, pan)
    # 16 bars = 64 beats total (+ wrap beats 0..3)
    motif_events = [
        # Bars 0-3 (Dm) - sparse eerie introduction
        (0.0, 62, 0.38, -0.25),   # D4
        (1.5, 65, 0.30, 0.20),    # F4
        (3.0, 69, 0.34, -0.15),   # A4
        (6.0, 65, 0.28, 0.30),    # F4
        (8.0, 63, 0.35, -0.35),   # Eb4 (Phrygian flavor!)
        (9.5, 62, 0.32, 0.15),    # D4
        (12.0, 57, 0.30, -0.20),  # A3
        # Bars 4-7 (Bbmaj7)
        (16.0, 70, 0.36, 0.25),   # Bb4
        (17.5, 69, 0.32, -0.20),  # A4
        (19.0, 65, 0.30, 0.35),   # F4
        (22.0, 62, 0.34, -0.25),  # D4
        (24.0, 65, 0.32, 0.20),   # F4
        (26.0, 69, 0.35, -0.30),  # A4
        (28.5, 65, 0.26, 0.25),   # F4
        # Bars 8-11 (Eb Phrygian bII - darker, higher shimmer)
        (32.0, 63, 0.40, -0.30),  # Eb4
        (33.5, 67, 0.34, 0.30),   # G4
        (35.0, 70, 0.38, -0.20),  # Bb4
        (38.0, 75, 0.30, 0.40),   # Eb5
        (40.0, 74, 0.34, -0.35),  # D5
        (41.5, 70, 0.30, 0.25),   # Bb4
        (44.0, 67, 0.32, -0.20),  # G4
        (46.0, 63, 0.30, 0.20),   # Eb4
        # Bars 12-15 (A7b9 -> Dm tension)
        (48.0, 69, 0.38, -0.25),  # A4
        (49.5, 70, 0.36, 0.30),   # Bb4
        (51.0, 67, 0.32, -0.30),  # G4
        (54.0, 64, 0.34, 0.25),   # E4
        (56.0, 61, 0.36, -0.35),  # C#4 (harmonic minor leading tone!)
        (58.0, 64, 0.32, 0.20),   # E4
        (60.0, 69, 0.38, -0.20),  # A4
        (62.0, 65, 0.30, 0.25),   # F4
        # Wrap bar 16 (mirrors bar 0 for seamless crossfade)
        (64.0, 62, 0.38, -0.25),
        (65.5, 65, 0.30, 0.20),
        (67.0, 69, 0.34, -0.15),
    ]
    for beat_pos, midi_note, vel, pan in motif_events:
        s0 = int(beat_pos * beat_s * SR)
        add_at(pluck_bus, to_stereo(make_pluck(midi_note, vel), pan), s0)

    pluck_bus = stereo_delay(pluck_bus, delay_l_s=beat_s * 0.5, delay_r_s=beat_s * 0.75, feedback=0.40, mix=0.35, highcut=2600.0)
    mix += pluck_bus * 0.42
    reverb_send += pluck_bus * 0.42

    # --- Layer 6: Ghostly High Harmonic Bell Glints (bars 8-15) ---
    glint_bus = np.zeros((n_total, 2), dtype=np.float64)
    glints = [(32.0, 81, -0.55), (40.0, 82, 0.55), (48.0, 81, -0.45), (56.0, 76, 0.50)]
    for beat_pos, midi_note, pan in glints:
        dur = 2.8
        nn = int(dur * SR)
        tt = np.arange(nn, dtype=np.float64) / SR
        f = midi_to_hz(midi_note)
        bell = (np.sin(2 * np.pi * f * tt) + 0.3 * np.sin(2 * np.pi * f * 2.756 * tt)) * np.exp(-tt / 0.9) * np.minimum(1.0, tt / 0.08)
        add_at(glint_bus, to_stereo(bell * 0.14, pan), int(beat_pos * beat_s * SR))
    mix += glint_bus * 0.30
    reverb_send += glint_bus * 0.50

    # Shared lush dark mountain reverb send
    wet_rev = convolve_reverb(reverb_send, rng, rt60=2.1, mix=1.0, lowcut=140.0, highcut=3200.0)
    mix += wet_rev * 0.65

    # --- Seamless Loop Crossfade ---
    # Fold [n_loop : n_loop + n_xfade] into [0 : n_xfade] with equal-power cosine crossfade
    loop = mix[:n_loop].copy()
    tail = mix[n_loop : n_loop + n_xfade]
    fade = 0.5 * (1.0 - np.cos(np.linspace(0.0, np.pi, n_xfade)))[:, None]
    loop[:n_xfade] = loop[:n_xfade] * fade + tail * (1.0 - fade)

    # Gentle master warmth & normalization
    loop = soft_clip(loop, 1.15)
    return normalize(loop, peak_db=-2.2)


# ---------------------------------------------------------------------------
# 2. Sound Effects (19 crisp, punchy SFX)
# ---------------------------------------------------------------------------

def gen_sfx_shovel_swing() -> np.ndarray:
    """Heavy metallic-earthy whoosh (~0.22s)."""
    rng = np.random.default_rng(2001)
    dur = 0.22
    n = int(dur * SR)
    t = np.arange(n, dtype=np.float64) / SR

    # Swept air whoosh (blend low -> mid -> low bandpass)
    wn = rng.standard_normal(n)
    b_low = fft_filter(wn, low=150.0, high=420.0, order=2)
    b_mid = fft_filter(wn, low=450.0, high=1250.0, order=2)
    b_hi = fft_filter(wn, low=1100.0, high=2600.0, order=2)
    # Peak air speed around t=0.075s
    peak_env = np.exp(-((t - 0.075) / 0.048) ** 2)
    whoosh_env = np.minimum(1.0, t / 0.025) * np.exp(-np.maximum(0.0, t - 0.06) / 0.065)
    whoosh = (b_low * 0.65 + b_mid * (0.4 + 0.9 * peak_env) + b_hi * 0.35 * peak_env) * whoosh_env

    # Low air-displacement thump
    f_air = 125.0 * np.exp(-t / 0.09) + 45.0
    thump = np.sin(2 * np.pi * np.cumsum(f_air) / SR) * np.exp(-t / 0.055) * np.minimum(1.0, t / 0.015) * 0.35

    # Faint steel blade whistle
    blade = np.sin(2 * np.pi * 1380.0 * t) * peak_env * 0.06

    sig = to_stereo(whoosh + thump + blade, 0.0)
    # Slight L->R sweep pan for physical swing motion
    pan_sweep = np.linspace(-0.35, 0.35, n)
    sig[:, 0] *= (1.0 - pan_sweep * 0.35)
    sig[:, 1] *= (1.0 + pan_sweep * 0.35)
    return normalize(fade_edges(soft_clip(sig, 1.3), 0.002, 0.012), peak_db=-1.2)


def gen_sfx_shovel_hit() -> np.ndarray:
    """Solid dull steel-on-flesh/earth thud + subtle clang (~0.20s)."""
    rng = np.random.default_rng(2002)
    dur = 0.20
    n = int(dur * SR)
    t = np.arange(n, dtype=np.float64) / SR

    # Heavy low thud
    f = 46.0 + 135.0 * np.exp(-t / 0.018)
    thud = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / 0.055) * 0.85

    # Earth/flesh crunch transient
    crunch = fft_filter(rng.standard_normal(n), low=220.0, high=2200.0, order=2) * np.exp(-t / 0.028) * 0.65

    # Damped steel shovel blade clang (inharmonic modes)
    clang = (
        0.32 * np.sin(2 * np.pi * 495.0 * t) * np.exp(-t / 0.065)
        + 0.24 * np.sin(2 * np.pi * 872.0 * t) * np.exp(-t / 0.050)
        + 0.18 * np.sin(2 * np.pi * 1410.0 * t) * np.exp(-t / 0.035)
        + 0.10 * np.sin(2 * np.pi * 2240.0 * t) * np.exp(-t / 0.022)
    )

    sig = soft_clip(thud + crunch + clang, 1.8)
    st = convolve_reverb(to_stereo(sig), rng, rt60=0.28, mix=0.14, lowcut=200.0, highcut=3200.0)
    return normalize(fade_edges(st, 0.001, 0.012), peak_db=-0.8)


def gen_sfx_handgun() -> np.ndarray:
    """Sharp, snappy pistol crack + brief tail (~0.24s)."""
    rng = np.random.default_rng(2003)
    dur = 0.24
    n = int(dur * SR)
    t = np.arange(n, dtype=np.float64) / SR

    wn = rng.standard_normal(n)
    # Razor-sharp muzzle crack
    crack = fft_filter(wn, low=750.0, high=6500.0, order=2) * np.exp(-t / 0.014) * 1.35
    # Punchy mid-low blast body
    body_n = fft_filter(wn, low=140.0, high=1100.0, order=2) * np.exp(-t / 0.038) * 0.90
    f_punch = 58.0 + 165.0 * np.exp(-t / 0.012)
    punch = np.sin(2 * np.pi * np.cumsum(f_punch) / SR) * np.exp(-t / 0.035) * 0.85

    # Crisp mechanical slide click
    slide = fft_resonant_bp(rng.standard_normal(n), 3400.0, q=5.0) * np.exp(-np.maximum(0.0, t - 0.012) / 0.012) * (t >= 0.012) * 0.30

    sig = soft_clip(crack + body_n + punch + slide, 2.4)
    st = convolve_reverb(to_stereo(sig), rng, rt60=0.38, mix=0.22, lowcut=220.0, highcut=4500.0, predelay_ms=6.0)
    return normalize(fade_edges(st, 0.0005, 0.018), peak_db=-0.6)


def gen_sfx_shotgun() -> np.ndarray:
    """Deep, booming, wide shotgun blast with low-end punch + echo tail (~0.48s)."""
    rng = np.random.default_rng(2004)
    dur = 0.48
    n = int(dur * SR)
    t = np.arange(n, dtype=np.float64) / SR

    wn_l = rng.standard_normal(n)
    wn_r = rng.standard_normal(n)
    st_n = np.stack([wn_l, wn_r], axis=-1)

    # Massive sub-bass boom
    f_sub = 30.0 + 125.0 * np.exp(-t / 0.032)
    sub = to_stereo(np.sin(2 * np.pi * np.cumsum(f_sub) / SR) * np.exp(-t / 0.095)) * 1.15

    # Wide explosive crack & gritty blast
    crack = fft_filter(st_n, low=600.0, high=7000.0, order=2) * np.exp(-t / 0.026)[:, None] * 1.25
    roar = fft_filter(st_n, low=90.0, high=1200.0, order=2) * np.exp(-t / 0.085)[:, None] * 1.10

    # Brief pump/shell rattle tail
    rattle = fft_filter(st_n, low=1500.0, high=4200.0, order=2) * np.exp(-np.maximum(0.0, t - 0.045) / 0.04)[:, None] * (t >= 0.045)[:, None] * 0.22

    sig = soft_clip(sub + crack + roar + rattle, 2.6)
    st = convolve_reverb(sig, rng, rt60=0.75, mix=0.30, lowcut=120.0, highcut=3600.0, predelay_ms=10.0)
    return normalize(fade_edges(st, 0.0005, 0.035), peak_db=-0.5)


def gen_sfx_empty() -> np.ndarray:
    """Dry metallic trigger click (~0.10s)."""
    rng = np.random.default_rng(2005)
    dur = 0.10
    n = int(dur * SR)
    t = np.arange(n, dtype=np.float64) / SR
    sig = np.zeros(n, dtype=np.float64)

    # Click 1: trigger sear release at t=0.002s
    for onset, freqs, amp in [
        (0.002, [2450.0, 4200.0], 0.55),
        (0.020, [1950.0, 3650.0, 5800.0], 0.95),  # hammer dry-fire snap
    ]:
        dt = np.maximum(0.0, t - onset)
        mask = (t >= onset).astype(np.float64)
        burst = np.zeros(n)
        for f in freqs:
            burst += np.sin(2 * np.pi * f * dt) * np.exp(-dt / 0.008)
        burst += fft_filter(rng.standard_normal(n), low=1800.0, high=7000.0) * np.exp(-dt / 0.005) * 0.6
        sig += burst * mask * amp

    return normalize(fade_edges(to_stereo(soft_clip(sig, 1.4)), 0.0005, 0.008), peak_db=-1.5)


def gen_sfx_crate_hit() -> np.ndarray:
    """Hollow wooden knock/crack (~0.16s)."""
    rng = np.random.default_rng(2006)
    dur = 0.16
    n = int(dur * SR)
    t = np.arange(n, dtype=np.float64) / SR

    # Hollow wood resonance modes
    wood = (
        0.70 * np.sin(2 * np.pi * 195.0 * t) * np.exp(-t / 0.042)
        + 0.50 * np.sin(2 * np.pi * 375.0 * t) * np.exp(-t / 0.030)
        + 0.30 * np.sin(2 * np.pi * 665.0 * t) * np.exp(-t / 0.018)
    )
    # Sharp wood knock transient
    knock = fft_filter(rng.standard_normal(n), low=400.0, high=3200.0, order=2) * np.exp(-t / 0.012) * 0.85
    sig = soft_clip(wood + knock, 1.5)
    st = convolve_reverb(to_stereo(sig), rng, rt60=0.22, mix=0.14, lowcut=180.0, highcut=3000.0)
    return normalize(fade_edges(st, 0.0005, 0.012), peak_db=-1.0)


def gen_sfx_crate_break() -> np.ndarray:
    """Crunch of splintering wood planks (~0.34s)."""
    rng = np.random.default_rng(2007)
    dur = 0.34
    n = int(dur * SR)
    t = np.arange(n, dtype=np.float64) / SR
    st = np.zeros((n, 2), dtype=np.float64)

    # Initial hollow collapse thump
    f_col = 75.0 + 110.0 * np.exp(-t / 0.025)
    thump = np.sin(2 * np.pi * np.cumsum(f_col) / SR) * np.exp(-t / 0.065) * 0.75
    st += to_stereo(thump, 0.0)

    # Staggered wood plank snaps & splinters
    snaps = [
        (0.000, 320.0, 2200.0, 0.022, 1.00, -0.15),
        (0.022, 540.0, 3800.0, 0.018, 0.85, 0.25),
        (0.048, 260.0, 1900.0, 0.026, 0.90, -0.30),
        (0.082, 720.0, 4600.0, 0.016, 0.75, 0.35),
        (0.120, 420.0, 3100.0, 0.020, 0.60, -0.20),
        (0.165, 850.0, 5000.0, 0.018, 0.45, 0.15),
        (0.215, 600.0, 3500.0, 0.022, 0.30, -0.10),
    ]
    for onset, lo, hi, dec, amp, pan in snaps:
        dt = np.maximum(0.0, t - onset)
        mask = (t >= onset).astype(np.float64)
        snap = fft_filter(rng.standard_normal(n), low=lo, high=hi, order=2) * np.exp(-dt / dec) * mask
        # Add resonant wood body tone
        tone = np.sin(2 * np.pi * (lo * 0.9) * dt) * np.exp(-dt / (dec * 1.4)) * mask * 0.35
        st += to_stereo((snap + tone) * amp, pan)

    st = convolve_reverb(soft_clip(st, 1.8), rng, rt60=0.35, mix=0.18, lowcut=160.0, highcut=3600.0)
    return normalize(fade_edges(st, 0.001, 0.020), peak_db=-0.8)


def gen_sfx_zombie_hit() -> np.ndarray:
    """Wet low guttural impact/groan (~0.22s)."""
    rng = np.random.default_rng(2008)
    dur = 0.22
    n = int(dur * SR)
    t = np.arange(n, dtype=np.float64) / SR

    # Wet fleshy slap
    wet_n = fft_filter(rng.standard_normal(n), low=180.0, high=1450.0, order=2) * np.exp(-t / 0.032) * 0.80
    squelch = np.sin(2 * np.pi * (160.0 + 90.0 * np.exp(-t / 0.02)) * t) * np.exp(-t / 0.045) * 0.65

    # Brief guttural formant grunt (sawtooth through dual formants)
    f0 = 88.0 + 42.0 * np.exp(-t / 0.08)
    ph = 2 * np.pi * np.cumsum(f0) / SR
    # Bandlimited raspy vocal source
    vocal = sum((1.0 / k) * np.sin(k * ph + 0.3 * np.sin(2 * np.pi * 28.0 * t)) for k in range(1, 9))
    formant = fft_resonant_bp(vocal, 340.0, q=3.2) * 0.8 + fft_resonant_bp(vocal, 820.0, q=4.0) * 0.45
    grunt = formant * env_attack_decay(n, 0.015, 0.075) * 0.95

    sig = soft_clip(wet_n + squelch + grunt, 1.7)
    st = convolve_reverb(to_stereo(sig), rng, rt60=0.32, mix=0.18, lowcut=120.0, highcut=2400.0)
    return normalize(fade_edges(st, 0.001, 0.015), peak_db=-1.0)


def gen_sfx_zombie_die() -> np.ndarray:
    """Descending raspy undead groan + thump (~0.42s)."""
    rng = np.random.default_rng(2009)
    dur = 0.42
    n = int(dur * SR)
    t = np.arange(n, dtype=np.float64) / SR

    # Descending guttural undead groan
    f0 = 58.0 + 88.0 * np.exp(-t / 0.16) + 4.0 * np.sin(2 * np.pi * 19.0 * t)
    ph = 2 * np.pi * np.cumsum(f0) / SR
    # Raspy FM-jittered vocal chords
    rasp_mod = 0.7 * np.sin(2 * np.pi * 31.0 * t)
    vocal = sum((1.0 / k) * np.sin(k * ph + rasp_mod) for k in range(1, 10))
    f1 = fft_resonant_bp(vocal, 300.0, q=3.0) * 0.9
    f2 = fft_resonant_bp(vocal, 740.0, q=3.8) * 0.5
    breath = fft_filter(rng.standard_normal(n), low=350.0, high=1900.0, order=2) * 0.25
    groan_env = env_attack_decay(n, 0.025, 0.16)
    groan = (f1 + f2 + breath) * groan_env

    # Heavy dead-weight collapse thump at t=0.25s
    dt = np.maximum(0.0, t - 0.25)
    mask = (t >= 0.25).astype(np.float64)
    f_thump = 38.0 + 75.0 * np.exp(-dt / 0.025)
    thump = (
        np.sin(2 * np.pi * np.cumsum(f_thump * mask) / SR) * np.exp(-dt / 0.065) * 0.75
        + fft_filter(rng.standard_normal(n), low=90.0, high=550.0) * np.exp(-dt / 0.03) * 0.45
    ) * mask

    sig = soft_clip(groan + thump, 1.6)
    st = convolve_reverb(to_stereo(sig), rng, rt60=0.55, mix=0.25, lowcut=100.0, highcut=2600.0)
    return normalize(fade_edges(st, 0.002, 0.025), peak_db=-1.0)


def gen_sfx_skeleton_hit() -> np.ndarray:
    """Sharp dry bone clack (~0.16s)."""
    rng = np.random.default_rng(2010)
    dur = 0.16
    n = int(dur * SR)
    t = np.arange(n, dtype=np.float64) / SR
    sig = np.zeros(n, dtype=np.float64)

    for onset, freqs, amp in [
        (0.000, [960.0, 1840.0, 2980.0], 1.00),
        (0.026, [1120.0, 2150.0, 3450.0], 0.55),
    ]:
        dt = np.maximum(0.0, t - onset)
        mask = (t >= onset).astype(np.float64)
        clack = (
            0.60 * np.sin(2 * np.pi * freqs[0] * dt) * np.exp(-dt / 0.016)
            + 0.45 * np.sin(2 * np.pi * freqs[1] * dt) * np.exp(-dt / 0.011)
            + 0.30 * np.sin(2 * np.pi * freqs[2] * dt) * np.exp(-dt / 0.007)
            + fft_filter(rng.standard_normal(n), low=1200.0, high=5200.0) * np.exp(-dt / 0.006) * 0.55
        ) * mask * amp
        sig += clack

    st = convolve_reverb(to_stereo(soft_clip(sig, 1.4)), rng, rt60=0.22, mix=0.14, lowcut=300.0, highcut=5000.0)
    return normalize(fade_edges(st, 0.0005, 0.010), peak_db=-1.0)


def gen_sfx_skeleton_die() -> np.ndarray:
    """Cascading rattling pile of bones collapsing (~0.45s)."""
    rng = np.random.default_rng(2011)
    dur = 0.45
    n = int(dur * SR)
    t = np.arange(n, dtype=np.float64) / SR
    st = np.zeros((n, 2), dtype=np.float64)

    # 14 dry bone clatters cascading and settling
    onsets = [0.000, 0.018, 0.036, 0.058, 0.075, 0.098, 0.125, 0.148, 0.178, 0.212, 0.248, 0.285, 0.328, 0.372]
    for i, onset in enumerate(onsets):
        dt = np.maximum(0.0, t - onset)
        mask = (t >= onset).astype(np.float64)
        base_f = rng.uniform(720.0, 2100.0)
        amp = (1.0 - 0.58 * (i / len(onsets))) * rng.uniform(0.7, 1.05)
        pan = rng.uniform(-0.55, 0.55)
        dec = rng.uniform(0.010, 0.020)
        clack = (
            0.55 * np.sin(2 * np.pi * base_f * dt) * np.exp(-dt / dec)
            + 0.40 * np.sin(2 * np.pi * (base_f * 1.87) * dt) * np.exp(-dt / (dec * 0.7))
            + 0.25 * np.sin(2 * np.pi * (base_f * 2.91) * dt) * np.exp(-dt / (dec * 0.5))
            + fft_filter(rng.standard_normal(n), low=1100.0, high=5500.0) * np.exp(-dt / 0.006) * 0.45
        ) * mask * amp
        st += to_stereo(clack, pan)

    st = convolve_reverb(soft_clip(st, 1.5), rng, rt60=0.36, mix=0.20, lowcut=280.0, highcut=5200.0)
    return normalize(fade_edges(st, 0.0005, 0.022), peak_db=-1.0)


def gen_sfx_emerge() -> np.ndarray:
    """Rumbling dirt/gravel churning up from the ground (~0.55s)."""
    rng = np.random.default_rng(2012)
    dur = 0.55
    n = int(dur * SR)
    t = np.arange(n, dtype=np.float64) / SR

    # Deep earth rumble swell
    swell = np.minimum(1.0, t / 0.14) * np.exp(-np.maximum(0.0, t - 0.26) / 0.14)
    rumble_l = fft_filter(colored_noise(n, rng, beta=1.8), low=32.0, high=160.0, order=2)
    rumble_r = fft_filter(colored_noise(n, rng, beta=1.8), low=32.0, high=160.0, order=2)
    rumble = np.stack([rumble_l, rumble_r], axis=-1) * swell[:, None] * 1.15

    # Churning gravel & dirt clods (amplitude-modulated granular noise)
    gravel = np.zeros((n, 2), dtype=np.float64)
    for _ in range(18):
        onset = rng.uniform(0.03, 0.38)
        dt = np.maximum(0.0, t - onset)
        mask = (t >= onset).astype(np.float64)
        dec = rng.uniform(0.015, 0.045)
        lo = rng.uniform(280.0, 900.0)
        hi = lo + rng.uniform(700.0, 2200.0)
        clod = fft_filter(rng.standard_normal(n), low=lo, high=hi, order=2) * np.exp(-dt / dec) * mask
        gravel += to_stereo(clod * rng.uniform(0.25, 0.55), rng.uniform(-0.45, 0.45))

    st = soft_clip(rumble + gravel * 0.75, 1.5)
    st = convolve_reverb(st, rng, rt60=0.45, mix=0.20, lowcut=80.0, highcut=2800.0)
    return normalize(fade_edges(st, 0.012, 0.040), peak_db=-1.0)


def gen_sfx_pickup() -> np.ndarray:
    """Crisp, satisfying warm metallic-chime pickup (~0.28s)."""
    rng = np.random.default_rng(2013)
    dur = 0.28
    n = int(dur * SR)
    t = np.arange(n, dtype=np.float64) / SR
    st = np.zeros((n, 2), dtype=np.float64)

    # Tactile click at t=0
    click = fft_filter(rng.standard_normal(n), low=1500.0, high=5200.0) * np.exp(-t / 0.005) * 0.35
    st += to_stereo(click, 0.0)

    # Warm two-note ascending metallic chime (A5 -> E6)
    for onset, midi_n, pan in [(0.004, 81, -0.15), (0.068, 88, 0.15)]:
        dt = np.maximum(0.0, t - onset)
        mask = (t >= onset).astype(np.float64)
        f = midi_to_hz(midi_n)
        chime = (
            0.70 * np.sin(2 * np.pi * f * dt) * np.exp(-dt / 0.095)
            + 0.32 * np.sin(2 * np.pi * (f * 2.0) * dt) * np.exp(-dt / 0.055)
            + 0.16 * np.sin(2 * np.pi * (f * 2.99) * dt) * np.exp(-dt / 0.030)
        ) * np.minimum(1.0, dt / 0.002) * mask
        st += to_stereo(chime, pan)

    st = convolve_reverb(st, rng, rt60=0.45, mix=0.24, lowcut=400.0, highcut=6500.0)
    return normalize(fade_edges(st, 0.001, 0.020), peak_db=-1.2)


def gen_sfx_medkit() -> np.ndarray:
    """Warm rising restorative chord/bandaging swoosh (~0.40s)."""
    rng = np.random.default_rng(2014)
    dur = 0.40
    n = int(dur * SR)
    t = np.arange(n, dtype=np.float64) / SR
    st = np.zeros((n, 2), dtype=np.float64)

    # Soft cloth/bandage air swoosh
    swoosh_env = np.minimum(1.0, t / 0.04) * np.exp(-np.maximum(0.0, t - 0.06) / 0.075)
    swoosh = fft_filter(rng.standard_normal(n), low=650.0, high=2400.0, order=2) * swoosh_env * 0.28
    st += to_stereo(swoosh, -0.1)

    # Warm rising restorative Dmaj9 shimmer (D4, F#4, A4, E5)
    notes = [(0.01, 62, -0.3), (0.055, 66, -0.1), (0.10, 69, 0.1), (0.145, 76, 0.3)]
    for onset, midi_n, pan in notes:
        dt = np.maximum(0.0, t - onset)
        mask = (t >= onset).astype(np.float64)
        f = midi_to_hz(midi_n)
        tone = (
            0.75 * np.sin(2 * np.pi * f * dt)
            + 0.25 * np.sin(2 * np.pi * (f * 2.0) * dt) * np.exp(-dt / 0.12)
        ) * np.minimum(1.0, dt / 0.020) * np.exp(-dt / 0.16) * mask
        st += to_stereo(tone * 0.55, pan)

    st = convolve_reverb(st, rng, rt60=0.65, mix=0.30, lowcut=250.0, highcut=5200.0)
    return normalize(fade_edges(st, 0.002, 0.025), peak_db=-1.2)


def gen_sfx_flashlight() -> np.ndarray:
    """Tactile heavy mechanical flashlight switch click (~0.12s)."""
    rng = np.random.default_rng(2015)
    dur = 0.12
    n = int(dur * SR)
    t = np.arange(n, dtype=np.float64) / SR
    sig = np.zeros(n, dtype=np.float64)

    # Two-stage heavy toggle switch: spring preload (0.002s) + crisp lock-in (0.024s)
    for onset, f1, f2, amp in [
        (0.002, 1450.0, 3100.0, 0.55),
        (0.024, 1850.0, 4150.0, 1.00),
    ]:
        dt = np.maximum(0.0, t - onset)
        mask = (t >= onset).astype(np.float64)
        click = (
            0.55 * np.sin(2 * np.pi * f1 * dt) * np.exp(-dt / 0.007)
            + 0.45 * np.sin(2 * np.pi * f2 * dt) * np.exp(-dt / 0.005)
            + fft_filter(rng.standard_normal(n), low=1200.0, high=6800.0) * np.exp(-dt / 0.004) * 0.70
        ) * mask * amp
        sig += click

    return normalize(fade_edges(to_stereo(soft_clip(sig, 1.4)), 0.0005, 0.010), peak_db=-1.2)


def gen_sfx_player_hurt() -> np.ndarray:
    """Heavy visceral impact thud + sharp breath/pain cue (~0.28s)."""
    rng = np.random.default_rng(2016)
    dur = 0.28
    n = int(dur * SR)
    t = np.arange(n, dtype=np.float64) / SR

    # Heavy chest impact thud
    f_thud = 36.0 + 105.0 * np.exp(-t / 0.024)
    thud = np.sin(2 * np.pi * np.cumsum(f_thud) / SR) * np.exp(-t / 0.075) * 1.05

    # Sharp visceral hit crunch
    hit = fft_filter(rng.standard_normal(n), low=180.0, high=2400.0, order=2) * np.exp(-t / 0.022) * 0.70

    # Brief strained exhale / muffled pain cue
    dt = np.maximum(0.0, t - 0.025)
    mask = (t >= 0.025).astype(np.float64)
    f_v = 135.0 + 35.0 * np.exp(-dt / 0.06)
    ph = 2 * np.pi * np.cumsum(f_v) / SR
    strain = (np.sin(ph) + 0.5 * np.sin(2 * ph) + 0.25 * np.sin(3 * ph))
    strain = fft_resonant_bp(strain, 520.0, q=2.8) * np.minimum(1.0, dt / 0.012) * np.exp(-dt / 0.075) * mask * 0.65
    gasp = fft_filter(rng.standard_normal(n), low=500.0, high=2200.0) * np.exp(-dt / 0.055) * mask * 0.30

    sig = soft_clip(thud + hit + strain + gasp, 2.0)
    st = convolve_reverb(to_stereo(sig), rng, rt60=0.32, mix=0.16, lowcut=120.0, highcut=2800.0)
    return normalize(fade_edges(st, 0.001, 0.020), peak_db=-0.8)


def gen_sfx_ui_click() -> np.ndarray:
    """Clean subtle wooden/stone UI button click (~0.08s)."""
    rng = np.random.default_rng(2017)
    dur = 0.08
    n = int(dur * SR)
    t = np.arange(n, dtype=np.float64) / SR

    tick = (
        0.65 * np.sin(2 * np.pi * 780.0 * t) * np.exp(-t / 0.010)
        + 0.40 * np.sin(2 * np.pi * 1850.0 * t) * np.exp(-t / 0.006)
        + fft_filter(rng.standard_normal(n), low=900.0, high=4200.0) * np.exp(-t / 0.004) * 0.35
    )
    return normalize(fade_edges(to_stereo(tick), 0.0005, 0.008), peak_db=-2.0)


def gen_sfx_victory() -> np.ndarray:
    """Uplifting warm major-chord dawn chime / sunrise swell (~2.2s)."""
    rng = np.random.default_rng(2018)
    dur = 2.2
    n = int(dur * SR)
    t = np.arange(n, dtype=np.float64) / SR
    st = np.zeros((n, 2), dtype=np.float64)

    # Warm sunrise D major pad swell (D3, A3, D4, F#4, A4, D5)
    pad_notes = [50, 57, 62, 66, 69, 74]
    pad_env = np.minimum(1.0, t / 0.55) * np.exp(-np.maximum(0.0, t - 0.85) / 0.62)
    for idx, m in enumerate(pad_notes):
        f = midi_to_hz(m)
        pan = -0.55 + 1.1 * (idx / (len(pad_notes) - 1))
        wave_l = np.sin(2 * np.pi * (f * 0.999) * t) + 0.28 * np.sin(4 * np.pi * f * t)
        wave_r = np.sin(2 * np.pi * (f * 1.001) * t) + 0.28 * np.sin(4 * np.pi * f * t)
        st += (to_stereo(wave_l, pan * 0.7) + to_stereo(wave_r, -pan * 0.4)) * (pad_env[:, None] * 0.14)

    # Golden dawn bell arpeggio (D5 -> F#5 -> A5 -> D6)
    chimes = [(0.05, 74, -0.35), (0.22, 78, -0.10), (0.39, 81, 0.15), (0.58, 86, 0.35)]
    for onset, m, pan in chimes:
        dt = np.maximum(0.0, t - onset)
        mask = (t >= onset).astype(np.float64)
        f = midi_to_hz(m)
        bell = (
            0.70 * np.sin(2 * np.pi * f * dt) * np.exp(-dt / 0.55)
            + 0.30 * np.sin(2 * np.pi * (f * 2.0) * dt) * np.exp(-dt / 0.30)
            + 0.14 * np.sin(2 * np.pi * (f * 3.0) * dt) * np.exp(-dt / 0.16)
        ) * np.minimum(1.0, dt / 0.005) * mask
        st += to_stereo(bell * 0.48, pan)

    st = convolve_reverb(st, rng, rt60=1.5, mix=0.38, lowcut=200.0, highcut=6500.0)
    return normalize(fade_edges(soft_clip(st, 1.15), 0.005, 0.12), peak_db=-1.0)


def gen_sfx_gameover() -> np.ndarray:
    """Somber low minor tolling bell / dread chord (~1.8s)."""
    rng = np.random.default_rng(2019)
    dur = 1.8
    n = int(dur * SR)
    t = np.arange(n, dtype=np.float64) / SR
    st = np.zeros((n, 2), dtype=np.float64)

    # Deep ominous church bell toll on D2 (73.42 Hz) / D3 (146.83 Hz) with minor-third overtone
    f_bell = midi_to_hz(50)  # D3
    bell_partials = [
        (0.50, 0.65, 0.95),   # Sub-octave D2
        (1.00, 0.85, 0.80),   # Prime D3
        (1.189, 0.48, 0.62),  # Minor third F3 (classic somber bell!)
        (1.498, 0.32, 0.48),  # Fifth A3
        (2.00, 0.28, 0.36),   # Octave D4
        (2.756, 0.16, 0.22),  # Metallic bell overtone
    ]
    bell = np.zeros(n, dtype=np.float64)
    for ratio, amp, dec in bell_partials:
        bell += amp * np.sin(2 * np.pi * (f_bell * ratio) * t) * np.exp(-t / dec)
    # Clapper strike
    strike = fft_filter(rng.standard_normal(n), low=200.0, high=1800.0) * np.exp(-t / 0.018) * 0.45
    st += to_stereo((bell + strike) * np.minimum(1.0, t / 0.004), 0.0)

    # Descending dark dread chord (Dm -> Eb/D dissonance)
    dread_env = np.minimum(1.0, t / 0.22) * np.exp(-np.maximum(0.0, t - 0.35) / 0.65)
    for idx, (m_start, m_end) in enumerate([(38, 38), (45, 44), (50, 50), (53, 51)]):
        f = midi_to_hz(m_start) + (midi_to_hz(m_end) - midi_to_hz(m_start)) * np.minimum(1.0, t / 1.1)
        ph = 2 * np.pi * np.cumsum(f) / SR
        w = np.sin(ph) + 0.35 * np.sin(2 * ph) + 0.15 * np.sin(3 * ph)
        pan = -0.45 + 0.3 * idx
        st += to_stereo(w * dread_env * 0.22, pan)

    st = fft_filter(st, low=32.0, high=3600.0, order=2)
    st = convolve_reverb(st, rng, rt60=1.6, mix=0.40, lowcut=80.0, highcut=3000.0)
    return normalize(fade_edges(soft_clip(st, 1.3), 0.003, 0.12), peak_db=-1.0)


# ---------------------------------------------------------------------------
# Encoding & Main Driver
# ---------------------------------------------------------------------------

def write_wav_16bit(path: Path, stereo: np.ndarray) -> None:
    clipped = np.clip(stereo, -1.0, 1.0)
    pcm = (clipped * 32767.0).astype("<i2")
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(SR)
        wf.writeframes(pcm.tobytes())


def encode_mp3_and_ogg(wav_path: Path, stem: Path, is_music: bool) -> None:
    mp3_path = stem.with_suffix(".mp3")
    ogg_path = stem.with_suffix(".ogg")
    mp3_bitrate = "160k" if is_music else "128k"
    ogg_bitrate = "128k" if is_music else "96k"

    subprocess.run(
        [
            FFMPEG_BIN, "-y", "-loglevel", "error",
            "-i", str(wav_path),
            "-codec:a", "libmp3lame", "-b:a", mp3_bitrate,
            str(mp3_path),
        ],
        check=True,
    )
    subprocess.run(
        [
            FFMPEG_BIN, "-y", "-loglevel", "error",
            "-i", str(wav_path),
            "-codec:a", "libopus", "-b:a", ogg_bitrate,
            str(ogg_path),
        ],
        check=True,
    )


GENERATORS = [
    ("music_night", gen_music_night, True),
    ("sfx_shovel_swing", gen_sfx_shovel_swing, False),
    ("sfx_shovel_hit", gen_sfx_shovel_hit, False),
    ("sfx_handgun", gen_sfx_handgun, False),
    ("sfx_shotgun", gen_sfx_shotgun, False),
    ("sfx_empty", gen_sfx_empty, False),
    ("sfx_crate_hit", gen_sfx_crate_hit, False),
    ("sfx_crate_break", gen_sfx_crate_break, False),
    ("sfx_zombie_hit", gen_sfx_zombie_hit, False),
    ("sfx_zombie_die", gen_sfx_zombie_die, False),
    ("sfx_skeleton_hit", gen_sfx_skeleton_hit, False),
    ("sfx_skeleton_die", gen_sfx_skeleton_die, False),
    ("sfx_emerge", gen_sfx_emerge, False),
    ("sfx_pickup", gen_sfx_pickup, False),
    ("sfx_medkit", gen_sfx_medkit, False),
    ("sfx_flashlight", gen_sfx_flashlight, False),
    ("sfx_player_hurt", gen_sfx_player_hurt, False),
    ("sfx_ui_click", gen_sfx_ui_click, False),
    ("sfx_victory", gen_sfx_victory, False),
    ("sfx_gameover", gen_sfx_gameover, False),
]


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmpdir:
        tmp = Path(tmpdir)
        for key, fn, is_music in GENERATORS:
            audio = fn()
            dur = audio.shape[0] / SR
            wav_path = tmp / f"{key}.wav"
            write_wav_16bit(wav_path, audio)
            encode_mp3_and_ogg(wav_path, OUT_DIR / key, is_music=is_music)
            mp3_size = (OUT_DIR / f"{key}.mp3").stat().st_size
            ogg_size = (OUT_DIR / f"{key}.ogg").stat().st_size
            print(f"[OK] {key:18s} {dur:5.2f}s | mp3: {mp3_size:7d} B | ogg: {ogg_size:7d} B", flush=True)
    print(f"\nGenerated {len(GENERATORS)} audio assets ({len(GENERATORS) * 2} files) in {OUT_DIR}", flush=True)


if __name__ == "__main__":
    main()
