#!/usr/bin/env python3
import os
import wave
import struct
import math
import random
import subprocess

AUDIO_DIR = os.path.join(os.path.dirname(__file__), "..", "public", "assets", "audio")
os.makedirs(AUDIO_DIR, exist_ok=True)
SAMPLE_RATE = 44100

def write_wav(filename, samples, sample_rate=SAMPLE_RATE):
    filepath = os.path.join(AUDIO_DIR, filename)
    with wave.open(filepath, 'w') as wf:
        wf.setnchannels(1) # mono
        wf.setsampwidth(2) # 16-bit
        wf.setframerate(sample_rate)
        # normalize and pack
        max_val = max(abs(s) for s in samples) if samples else 1.0
        scale = 32000.0 / max_val if max_val > 0.001 else 1.0
        data = bytearray()
        for s in samples:
            val = int(max(-32767, min(32767, s * scale)))
            data.extend(struct.pack('<h', val))
        wf.writeframes(data)
    print(f"Generated WAV: {filename}")

def write_stereo_wav(filename, left_samples, right_samples, sample_rate=SAMPLE_RATE):
    filepath = os.path.join(AUDIO_DIR, filename)
    with wave.open(filepath, 'w') as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        max_l = max(abs(s) for s in left_samples) if left_samples else 1.0
        max_r = max(abs(s) for s in right_samples) if right_samples else 1.0
        max_val = max(max_l, max_r)
        scale = 32000.0 / max_val if max_val > 0.001 else 1.0
        data = bytearray()
        for l, r in zip(left_samples, right_samples):
            vl = int(max(-32767, min(32767, l * scale)))
            vr = int(max(-32767, min(32767, r * scale)))
            data.extend(struct.pack('<hh', vl, vr))
        wf.writeframes(data)
    print(f"Generated Stereo WAV: {filename}")

# --- SYNTHESIS PRIMITIVES ---
def synth_noise(duration, amp=1.0):
    num_samples = int(duration * SAMPLE_RATE)
    return [(random.random() * 2.0 - 1.0) * amp for _ in range(num_samples)]

def synth_sine(duration, freq, amp=1.0):
    num_samples = int(duration * SAMPLE_RATE)
    return [math.sin(2.0 * math.pi * freq * (i / SAMPLE_RATE)) * amp for i in range(num_samples)]

def apply_envelope(samples, attack_s, decay_s, sustain_level=0.0, release_s=0.0):
    total = len(samples)
    att_samples = int(attack_s * SAMPLE_RATE)
    dec_samples = int(decay_s * SAMPLE_RATE)
    rel_samples = int(release_s * SAMPLE_RATE)
    sus_samples = max(0, total - att_samples - dec_samples - rel_samples)
    
    out = []
    for i in range(total):
        if i < att_samples:
            env = i / max(1, att_samples)
        elif i < att_samples + dec_samples:
            d_prog = (i - att_samples) / max(1, dec_samples)
            env = 1.0 - d_prog * (1.0 - sustain_level)
        elif i < att_samples + dec_samples + sus_samples:
            env = sustain_level
        else:
            r_prog = (i - (att_samples + dec_samples + sus_samples)) / max(1, rel_samples)
            env = sustain_level * (1.0 - r_prog)
        out.append(samples[i] * max(0.0, env))
    return out

# --- SOUND EFFECTS ---
def gen_shovel_swing():
    # Whoosh: filtered noise + low sine sweep
    dur = 0.22
    n = synth_noise(dur)
    s = [math.sin(2.0 * math.pi * (350 - i * 0.02) * (i / SAMPLE_RATE)) for i in range(len(n))]
    mixed = [n[i] * 0.6 + s[i] * 0.4 for i in range(len(n))]
    out = apply_envelope(mixed, 0.04, 0.18)
    write_wav("shovel_swing.wav", out)

def gen_shovel_hit():
    # Heavy crunch / thud: short noise punch + pitch drop
    dur = 0.25
    n = synth_noise(dur)
    tones = [math.sin(2.0 * math.pi * (160 * math.exp(-i / (SAMPLE_RATE * 0.05))) * (i / SAMPLE_RATE)) for i in range(len(n))]
    mixed = [n[i] * 0.7 + tones[i] * 0.8 for i in range(len(n))]
    out = apply_envelope(mixed, 0.005, 0.24)
    write_wav("shovel_hit.wav", out)

def gen_handgun_shot():
    # Crisp 9mm crack: explosive noise burst + high snap
    dur = 0.28
    n = synth_noise(dur)
    body = [math.sin(2.0 * math.pi * (450 * math.exp(-i / (SAMPLE_RATE * 0.02))) * (i / SAMPLE_RATE)) for i in range(len(n))]
    mixed = [n[i] * 0.85 + body[i] * 0.6 for i in range(len(n))]
    out = apply_envelope(mixed, 0.002, 0.27)
    write_wav("handgun_shot.wav", out)

def gen_shotgun_shot():
    # Roaring 12-gauge blast: booming low end, wide spread noise, lingering tail
    dur = 0.55
    n = synth_noise(dur)
    boom = [math.sin(2.0 * math.pi * (180 * math.exp(-i / (SAMPLE_RATE * 0.08))) * (i / SAMPLE_RATE)) for i in range(len(n))]
    sub = [math.sin(2.0 * math.pi * (70 * math.exp(-i / (SAMPLE_RATE * 0.15))) * (i / SAMPLE_RATE)) for i in range(len(n))]
    mixed = [n[i] * 0.8 + boom[i] * 0.8 + sub[i] * 0.9 for i in range(len(n))]
    out = apply_envelope(mixed, 0.003, 0.54)
    write_wav("shotgun_shot.wav", out)

def gen_dry_fire():
    # Metallic click
    dur = 0.08
    n = synth_noise(dur)
    t = [math.sin(2.0 * math.pi * 1200 * (i / SAMPLE_RATE)) for i in range(len(n))]
    mixed = [n[i] * 0.5 + t[i] * 0.5 for i in range(len(n))]
    out = apply_envelope(mixed, 0.002, 0.07)
    write_wav("dry_fire.wav", out)

def gen_crate_break():
    # Splintering wood: multi-stage noise burst and brittle clicks
    dur = 0.35
    n = synth_noise(dur)
    pops = [n[i] * (1.5 if (i % 700 < 50) else 0.4) for i in range(len(n))]
    out = apply_envelope(pops, 0.005, 0.34)
    write_wav("crate_break.wav", out)

def gen_pickup():
    # Melodic chime: two rising harmonized bell tones (587Hz D5 -> 880Hz A5)
    dur = 0.35
    total = int(dur * SAMPLE_RATE)
    out = []
    for i in range(total):
        t = i / SAMPLE_RATE
        freq = 587 if t < 0.1 else 880
        tone1 = math.sin(2.0 * math.pi * freq * t)
        tone2 = math.sin(2.0 * math.pi * (freq * 2.0) * t) * 0.3
        env = math.exp(- (t % 0.1) * 15.0) if t < 0.1 else math.exp(-(t - 0.1) * 8.0)
        out.append((tone1 + tone2) * env)
    write_wav("pickup.wav", out)

def gen_zombie_groan():
    # Low guttural undead vocalization
    dur = 0.8
    total = int(dur * SAMPLE_RATE)
    out = []
    for i in range(total):
        t = i / SAMPLE_RATE
        # frequency modulation between 65Hz and 110Hz with vibrato
        f = 85 + 20 * math.sin(2.0 * math.pi * 3.5 * t) - 15 * (t / dur)
        harmonic1 = math.sin(2.0 * math.pi * f * t)
        harmonic2 = math.sin(2.0 * math.pi * (f * 2.1) * t) * 0.5
        harmonic3 = math.sin(2.0 * math.pi * (f * 3.05) * t) * 0.3
        n = (random.random() * 2.0 - 1.0) * 0.25
        env = math.sin(math.pi * (t / dur))
        out.append((harmonic1 + harmonic2 + harmonic3 + n) * env)
    write_wav("zombie_groan.wav", out)

def gen_zombie_hurt():
    # Wet squelch + grunt
    dur = 0.22
    n = synth_noise(dur)
    thud = [math.sin(2.0 * math.pi * 120 * (i / SAMPLE_RATE)) for i in range(len(n))]
    mixed = [n[i] * 0.6 + thud[i] * 0.5 for i in range(len(n))]
    out = apply_envelope(mixed, 0.01, 0.21)
    write_wav("zombie_hurt.wav", out)

def gen_zombie_die():
    # Gurgling death rattle
    dur = 0.65
    total = int(dur * SAMPLE_RATE)
    out = []
    for i in range(total):
        t = i / SAMPLE_RATE
        f = 90 - 45 * (t / dur)
        voice = math.sin(2.0 * math.pi * f * t) * (1.0 + 0.4 * math.sin(2.0 * math.pi * 25 * t))
        noise = (random.random() * 2.0 - 1.0) * 0.4
        env = (1.0 - t / dur) ** 1.5
        out.append((voice + noise) * env)
    write_wav("zombie_die.wav", out)

def gen_skeleton_rattle():
    # Bone clatter: sequence of sharp clicks
    dur = 0.3
    total = int(dur * SAMPLE_RATE)
    out = [0.0] * total
    click_times = [0.02, 0.07, 0.12, 0.18, 0.23]
    for ct in click_times:
        start = int(ct * SAMPLE_RATE)
        for i in range(min(total - start, 800)):
            env = math.exp(-i * 0.02)
            tone = math.sin(2.0 * math.pi * (1400 + random.randint(-200, 200)) * (i / SAMPLE_RATE))
            out[start + i] += tone * env
    write_wav("skeleton_rattle.wav", out)

def gen_skeleton_die():
    # Bone collapse and shatter
    dur = 0.5
    total = int(dur * SAMPLE_RATE)
    out = [0.0] * total
    for _ in range(12):
        st = random.randint(0, int(0.3 * SAMPLE_RATE))
        freq = random.uniform(800, 2200)
        for i in range(min(total - st, 1200)):
            env = math.exp(-i * 0.015)
            out[st + i] += math.sin(2.0 * math.pi * freq * (i / SAMPLE_RATE)) * env * 0.3
    write_wav("skeleton_die.wav", out)

def gen_emerge():
    # Rumble of shifting soil and burst
    dur = 0.7
    n = synth_noise(dur)
    total = len(n)
    low_rumble = [math.sin(2.0 * math.pi * (40 + 60 * (i / total)) * (i / SAMPLE_RATE)) for i in range(total)]
    mixed = [n[i] * 0.5 + low_rumble[i] * 0.8 for i in range(total)]
    out = apply_envelope(mixed, 0.1, 0.3, sustain_level=0.5, release_s=0.3)
    write_wav("emerge.wav", out)

def gen_player_hurt():
    # Impact grunt
    dur = 0.25
    total = int(dur * SAMPLE_RATE)
    out = []
    for i in range(total):
        t = i / SAMPLE_RATE
        f = 160 - 70 * (t / dur)
        voice = math.sin(2.0 * math.pi * f * t)
        n = (random.random() * 2.0 - 1.0) * 0.3
        env = math.sin(math.pi * (t / dur))
        out.append((voice + n) * env)
    write_wav("player_hurt.wav", out)

def gen_player_die():
    # Dramatic deep heartbeat stop and defeat tone
    dur = 1.2
    total = int(dur * SAMPLE_RATE)
    out = []
    for i in range(total):
        t = i / SAMPLE_RATE
        sub = math.sin(2.0 * math.pi * 55 * t) * math.exp(-t * 2.0)
        saw = (math.sin(2.0 * math.pi * 110 * t) + 0.5 * math.sin(2.0 * math.pi * 165 * t)) * (1.0 - t / dur)
        out.append(sub * 0.7 + saw * 0.5)
    write_wav("player_die.wav", out)

def gen_dawn_chime():
    # Radiant victory dawn bells
    dur = 2.5
    total = int(dur * SAMPLE_RATE)
    out = [0.0] * total
    chimes = [(0.0, 523.25), (0.35, 659.25), (0.7, 783.99), (1.1, 1046.50)] # C5, E5, G5, C6
    for st_sec, freq in chimes:
        st = int(st_sec * SAMPLE_RATE)
        for i in range(total - st):
            t = i / SAMPLE_RATE
            tone1 = math.sin(2.0 * math.pi * freq * t)
            tone2 = math.sin(2.0 * math.pi * (freq * 2.0) * t) * 0.4
            tone3 = math.sin(2.0 * math.pi * (freq * 3.0) * t) * 0.15
            env = math.exp(-t * 2.5)
            out[st + i] += (tone1 + tone2 + tone3) * env * 0.35
    write_wav("dawn_chime.wav", out)

def gen_ui_clicks():
    # ui_click (sharp metallic glass button click)
    dur = 0.06
    n = synth_noise(dur)
    s = [math.sin(2.0 * math.pi * 1600 * (i / SAMPLE_RATE)) for i in range(len(n))]
    out = apply_envelope([n[i]*0.4 + s[i]*0.6 for i in range(len(n))], 0.002, 0.05)
    write_wav("ui_click.wav", out)

    # ui_hover (gentle tick)
    dur2 = 0.04
    s2 = synth_sine(dur2, 880)
    out2 = apply_envelope(s2, 0.005, 0.03)
    write_wav("ui_hover.wav", out2)

# --- ATMOSPHERIC MUSIC TRACK ---
# Multi-track haunting survivor music:
# - Deep dark analog bass drone with slow pulse
# - Haunting arpeggio minor synth melody (A minor / D minor)
# - Steady tense heartbeat/kick rhythm
# - Ghostly wind / pad texture
def gen_music_track():
    bpm = 80
    beat_dur = 60.0 / bpm # 0.75s per beat
    # 32 beats = 24.0s seamlessly loopable soundtrack
    total_beats = 32
    duration = total_beats * beat_dur
    total_samples = int(duration * SAMPLE_RATE)

    left = [0.0] * total_samples
    right = [0.0] * total_samples

    # 1. Bass drone (A1 = 55Hz, D1 = 36.7Hz)
    chord_beats = [
        (0, 8, 55.0),    # Am
        (8, 16, 49.0),   # G
        (16, 24, 43.65), # F
        (24, 32, 41.2)   # E
    ]
    for start_b, end_b, bass_f in chord_beats:
        st = int(start_b * beat_dur * SAMPLE_RATE)
        en = int(end_b * beat_dur * SAMPLE_RATE)
        for i in range(st, min(total_samples, en)):
            t = (i - st) / SAMPLE_RATE
            # rich analog saw-like harmonics
            sub = math.sin(2.0 * math.pi * bass_f * t) * 0.4
            octave = math.sin(2.0 * math.pi * (bass_f * 2.0) * t) * 0.25
            fifth = math.sin(2.0 * math.pi * (bass_f * 3.0) * t) * 0.15
            pulse = 1.0 + 0.15 * math.sin(2.0 * math.pi * (1.0 / beat_dur) * t)
            val = (sub + octave + fifth) * pulse * 0.35
            left[i] += val
            right[i] += val

    # 2. Tense heartbeat kick on beats 0, 1.5, 2, 3.5 ...
    for b in range(total_beats):
        kick_times = [b * beat_dur, (b + 0.5) * beat_dur] if (b % 2 == 0) else [b * beat_dur]
        for kt in kick_times:
            st = int(kt * SAMPLE_RATE)
            kd = int(0.2 * SAMPLE_RATE)
            for i in range(min(total_samples - st, kd)):
                t = i / SAMPLE_RATE
                f = 110.0 * math.exp(-t * 25.0)
                k = math.sin(2.0 * math.pi * f * t) * math.exp(-t * 12.0) * 0.35
                left[st + i] += k
                right[st + i] += k

    # 3. Haunting arpeggio melody (notes in A minor: A3, C4, E4, B3, G3...)
    # 16th note arpeggios
    notes_am = [220.0, 261.63, 329.63, 440.0, 329.63, 261.63, 392.0, 329.63]
    notes_g  = [196.0, 246.94, 293.66, 392.0, 293.66, 246.94, 349.23, 293.66]
    notes_f  = [174.61, 220.0, 261.63, 349.23, 261.63, 220.0, 329.63, 261.63]
    notes_e  = [164.81, 207.65, 246.94, 329.63, 246.94, 207.65, 293.66, 246.94]
    
    progression = [notes_am]*8 + [notes_g]*8 + [notes_f]*8 + [notes_e]*8
    step_dur = beat_dur / 4.0 # 16th note
    for step_idx in range(len(progression)):
        step_notes = progression[step_idx]
        note_freq = step_notes[step_idx % len(step_notes)]
        st = int(step_idx * step_dur * SAMPLE_RATE)
        nd = int(0.35 * SAMPLE_RATE) # overlapping ring
        pan = 0.3 + 0.4 * ((step_idx % 4) / 3.0) # subtle ping-pong panning
        for i in range(min(total_samples - st, nd)):
            t = i / SAMPLE_RATE
            tone = math.sin(2.0 * math.pi * note_freq * t)
            tone2 = math.sin(2.0 * math.pi * (note_freq * 2.0) * t) * 0.3
            env = math.exp(-t * 7.0)
            val = (tone + tone2) * env * 0.22
            left[st + i] += val * (1.0 - pan)
            right[st + i] += val * pan

    # 4. Spooky high pad / violin swell
    for i in range(total_samples):
        t = i / SAMPLE_RATE
        pad_f = 440.0 + 3.0 * math.sin(2.0 * math.pi * 0.2 * t)
        pad = math.sin(2.0 * math.pi * pad_f * t) * 0.08
        pad_sub = math.sin(2.0 * math.pi * (pad_f * 1.5) * t) * 0.05
        # Breathing envelope
        env = 0.5 + 0.5 * math.sin(2.0 * math.pi * (1.0 / duration) * 2.0 * t)
        val = (pad + pad_sub) * env
        left[i] += val * 0.7
        right[i] += val * 0.7

    write_stereo_wav("music_survivor.wav", left, right)

    # Also convert to OGG and MP3 for universal browser support
    wav_path = os.path.join(AUDIO_DIR, "music_survivor.wav")
    ogg_path = os.path.join(AUDIO_DIR, "music_survivor.ogg")
    mp3_path = os.path.join(AUDIO_DIR, "music_survivor.mp3")
    try:
        subprocess.run(["ffmpeg", "-y", "-i", wav_path, "-c:a", "libvorbis", "-q:a", "4", ogg_path], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        subprocess.run(["ffmpeg", "-y", "-i", wav_path, "-c:a", "libmp3lame", "-q:a", "3", mp3_path], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        print("Converted music to OGG and MP3!")
    except Exception as e:
        print(f"ffmpeg conversion warning: {e}")

if __name__ == "__main__":
    print("Generating SFX...")
    gen_shovel_swing()
    gen_shovel_hit()
    gen_handgun_shot()
    gen_shotgun_shot()
    gen_dry_fire()
    gen_crate_break()
    gen_pickup()
    gen_zombie_groan()
    gen_zombie_hurt()
    gen_zombie_die()
    gen_skeleton_rattle()
    gen_skeleton_die()
    gen_emerge()
    gen_player_hurt()
    gen_player_die()
    gen_dawn_chime()
    gen_ui_clicks()
    print("Generating Atmospheric Survivor Music Track...")
    gen_music_track()
    print("All audio assets generated successfully!")
