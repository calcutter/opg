// Music: seamless loops composed in D minor / Phrygian colour. Rendered at D.SR (32 kHz) mono.
// Seamless technique: every note is written modulo the loop length (tails wrap into the start),
// continuous layers use frequencies with an integer number of cycles per loop, and all stateful
// effects (filters, reverb) are run circularly ([x x] → keep 2nd half).
import * as D from './dsp.mjs';
const { db, osc, noise, expEnv, adsr, mul, mix, buf, curve, partials, lp, hp, bp, biquad, reverb, normalize, rr, mtof, pluck, fm, circular } = D;

// ---------------------------------------------------------------- instruments
function musicBox(m, dur = 2.6) {
    const f = mtof(m);
    const out = partials(f, [[1, 1, 0.9], [2, 0.12, 0.35], [3.01, 0.06, 0.2], [5.4, 0.035, 0.08]], dur);
    mix(out, mul(fm(f, 3.5, (t) => 1.6 * Math.exp(-t / 0.05), dur), expEnv(dur, 0.25)), 0, 0.25);
    mix(out, mul(hp(noise(0.004), 4000), 0.15));
    D.fade(out, 0.001, 0.2);
    return out;
}
function pluckNote(m, dur = 2.2, bright = 0.45) {
    const x = pluck(mtof(m), dur, { decay: 0.994, bright, pickPos: 0.17 });
    lp(x, 3200);
    D.fade(x, 0.0005, 0.25);
    return mul(x, 2.2); // KS output is ~10 dB quieter than the music box at equal gain
}
function bassNote(m, dur) {
    const f = mtof(m), out = buf(dur);
    mix(out, osc('triangle', f, dur), 0, 0.6);
    mix(out, osc('sine', f / 2, dur), 0, 0.5);
    lp(out, 380);
    return mul(out, adsr(dur, 0.06, 0.4, 0.55, Math.min(0.8, dur * 0.4)));
}
function heart(gain = 1) {
    const dur = 0.5, out = buf(dur);
    const lub = (g, f0) => {
        const t = mul(osc('sine', curve([[0, f0], [0.12, f0 * 0.62]], 'exp'), dur), expEnv(dur, 0.1, 0.01));
        mix(t, mul(lp(noise(0.08), 180), expEnv(0.08, 0.025, 0.004)), 0, 0.5);
        return mul(t, g);
    };
    mix(out, lub(1, 64), 0);
    return mul(out, gain);
}
function heartbeat(gain) { // lub-dub
    const out = buf(0.9);
    mix(out, heart(1), 0); mix(out, heart(0.6), 0.27);
    return mul(out, gain);
}
function boom(gain = 1) {
    const dur = 2.5, out = buf(dur);
    mix(out, mul(osc('sine', curve([[0, 58], [0.4, 38]], 'exp'), dur), expEnv(dur, 0.7, 0.01)), 0, 1);
    mix(out, mul(lp(noise(dur), 160), expEnv(dur, 0.3, 0.005)), 0, 0.9);
    return mul(out, gain);
}
function stringsPad(notes, dur, tremHz = 6) {
    const out = buf(dur);
    for (const m of notes) {
        for (const det of [-9, 0, 8]) mix(out, osc('saw', mtof(m) * Math.pow(2, det / 1200), dur, { phase: D.rand() }), 0, 0.3);
    }
    lp(out, 1700, 0.8);
    hp(out, 180);
    const tr = rr(0, 1);
    mul(out, (t) => 0.75 + 0.25 * Math.sin(D.TAU * (tremHz * t + tr)));
    return mul(out, adsr(dur, dur * 0.45, 0.1, 1, dur * 0.45));
}
function softPad(notes, dur) {
    const out = buf(dur);
    for (const m of notes) for (const det of [-5, 5]) mix(out, osc('saw', mtof(m) * Math.pow(2, det / 1200), dur, { phase: D.rand() }), 0, 0.25);
    lp(out, 850, 0.7);
    return mul(out, adsr(dur, 1.2, 0.3, 0.85, 1.3));
}
// Exact-periodic drone (integer cycles per loop) → seamless.
function drone(L, notes, gain, cutoff) {
    const out = new Float32Array(D.len(L));
    const q = (f) => Math.round(f * L) / L;
    for (const [m, g, type] of notes) {
        for (const det of [-0.08, 0.08]) {
            const f = q(mtof(m) * (1 + det / 100));
            const lfo = q(rr(0.03, 0.08));
            const ph = D.rand();
            const x = osc(type, (t) => f * (1 + 0.0015 * Math.sin(D.TAU * (lfo * t + ph))), L, { phase: D.rand() });
            mix(out, x, 0, g * 0.5);
        }
    }
    const swell = Math.round(L / 24) / L; // slow breathing, integer cycles
    const out2 = circular(out, (x) => lp(x, cutoff, 0.8));
    return mul(out2, (t) => gain * (0.75 + 0.25 * Math.sin(D.TAU * swell * t)));
}
function wind(L, gain, center = 600) {
    const n = noise(L);
    const a = Math.round(L / 13) / L, b = Math.round(L / 7) / L; // periodic sweeps
    const fc = (t) => center * Math.pow(2, 0.9 * Math.sin(D.TAU * a * t) + 0.4 * Math.sin(D.TAU * b * t + 1));
    const y = circular(n, (x) => bp(bp(x, (t) => fc(t % L), 2.2), (t) => fc(t % L), 1.2));
    return mul(y, (t) => gain * (0.6 + 0.4 * Math.sin(D.TAU * b * t * 0.5 + 2) ** 2));
}

// ---------------------------------------------------------------- mixing / mastering
function debugBars(dry, send, BAR, BARS) {
    const r = (x, b) => { const n = D.len(BAR), o = b * n; let s = 0; for (let i = 0; i < n; i++) s += x[o + i] ** 2; return (10 * Math.log10(s / n + 1e-12)).toFixed(0); };
    let a = 'dry ', c = 'send';
    for (let b = 0; b < BARS; b++) { a += ' ' + r(dry, b).padStart(4); c += ' ' + r(send, b).padStart(4); }
    console.log(a + '\n' + c);
}
function master(dry, send, rv) {
    const wet = circular(send, (x) => reverb(x, { ...rv, dry: 0, mix: 1 }));
    const out = new Float32Array(dry.length);
    for (let i = 0; i < out.length; i++) out[i] = dry[i] + send[i] * 0.55 + wet[i];
    circular(out, (x) => D.dcBlock(x, 18)).forEach((v, i) => { out[i] = v; });
    // loudness-match all loops: scale to a target RMS, then soft-limit peaks to a 0.92 ceiling
    let ss = 0;
    for (let i = 0; i < out.length; i++) ss += out[i] * out[i];
    mul(out, db(TARGET_RMS_DB) / Math.sqrt(ss / out.length));
    const C = 0.92, knee = 0.6;
    for (let i = 0; i < out.length; i++) {
        const v = out[i], a = Math.abs(v);
        if (a > knee) out[i] = Math.sign(v) * (knee + (C - knee) * Math.tanh((a - knee) / (C - knee)));
    }
    return out;
}
const TARGET_RMS_DB = -16;

// Chord / scale data (midi). D3 = 50.
const CH = {
    D: [50, 57, 62, 65], Bb: [46, 53, 58, 62], G: [43, 50, 55, 58], Eb: [51, 58, 63, 67], A: [45, 52, 57, 61]
};
const BASS = { D: 38, Bb: 34, G: 31, Eb: 39, A: 33 };
const DISS = { D: [62, 63], Bb: [58, 57], G: [55, 56], Eb: [63, 62], A: [57, 58] }; // clusters for tension pad

export const MUSIC = {
    music_night() {
        const BEAT = 0.75, BAR = 3, BARS = 32, L = BAR * BARS; // 80 BPM, 96 s
        const N = D.len(L), dry = new Float32Array(N), send = new Float32Array(N);
        const put = (x, t, g, wet = 0.4) => { mix(dry, x, t, g * (1 - wet), true); mix(send, x, t, g * wet, true); };
        const prog = ['D', 'D', 'Bb', 'Bb', 'G', 'G', 'Eb', 'A'];
        const melody = [
            [0, 69, 2], [2, 65, 1], [3, 62, 1], [4, 63, 1.5], [5.5, 62, 2.5], [8, 74, 2], [10, 72, 1], [11, 70, 1], [12, 69, 3],
            [16, 67, 1], [17, 70, 1], [18, 74, 2], [20, 72, 1], [21, 70, 1], [22, 69, 2], [24, 67, 2], [26, 70, 1], [27, 75, 1],
            [28, 74, 1], [29, 73, 1], [30, 69, 2]
        ];
        // continuous beds
        mix(dry, drone(L, [[26, 0.7, 'sine'], [38, 0.5, 'saw'], [45, 0.3, 'saw'], [50, 0.12, 'saw']], 0.3, 420));
        mix(send, wind(L, 0.4, 650));

        for (let bar = 0; bar < BARS; bar++) {
            const t = bar * BAR, sec = bar >> 3, ch = prog[bar & 7];
            // section intensity (A=0 calm, B=1 pulse, C=2 tension, D=3 peak→release)
            const inten = [0, 0.7, 0.9, bar < 28 ? 1 : 1 - (bar - 27) / 5][sec];
            // bass
            if (sec >= 1) put(bassNote(BASS[ch], BAR + 0.4), t, 0.5 * Math.max(0.4, inten), 0.15);
            // pluck ostinato (8ths)
            if (sec >= 1 && inten > 0.15) {
                const pat = [0, 1, 2, 3, 2, 1, 2, 1];
                for (let k = 0; k < 8; k++) {
                    const acc = k === 0 ? 1 : k === 3 || k === 6 ? 0.8 : 0.6;
                    const m = CH[ch][pat[k]] + (sec === 2 && k % 2 === 1 ? 12 : 0);
                    put(pluckNote(m, 1.6, 0.35 + 0.2 * inten), t + k * BEAT / 2 + rr(-0.006, 0.006), 0.55 * acc * inten, 0.35);
                }
            }
            // heartbeat
            if (sec === 1) put(heartbeat(0.8), t, 1, 0.1);
            if (sec === 2) { put(heartbeat(0.85), t, 1, 0.1); put(heartbeat(0.7), t + 2 * BEAT, 1, 0.1); }
            if (sec === 3 && bar < 28) { put(heartbeat(0.95), t, 1, 0.1); put(heartbeat(0.8), t + 2 * BEAT, 1, 0.1); }
            if (sec === 3 && bar >= 28 && bar < 30) put(heartbeat(0.6), t, 1, 0.1);
            // tension strings
            if (sec === 2 || (sec === 3 && bar < 28)) {
                const g = sec === 2 ? 0.08 + 0.02 * (bar - 16) : 0.24 - 0.05 * (bar - 24);
                put(stringsPad(DISS[ch], BAR + 0.8, sec === 2 ? 5 : 7), t, g, 0.55);
            }
        }
        // melodies
        const playMel = (startBar, inst, transpose, gain, wet, keep = () => true) => {
            for (const [b, m, d] of melody) if (keep(b)) put(inst(m + transpose, Math.max(1.6, d * BEAT + 1.4)), startBar * BAR + b * BEAT, gain, wet);
        };
        playMel(0, musicBox, 0, 0.2, 0.6); // A: lone music box
        playMel(8, musicBox, 12, 0.12, 0.75, (b) => b % 4 === 0); // B: distant echoes
        playMel(16, (m, d) => pluckNote(m, d, 0.6), -12, 0.55, 0.35); // C: low pluck lead
        playMel(24, musicBox, 12, 0.24, 0.55); // D: music box octave up
        playMel(24, musicBox, 9, 0.1, 0.6, (b) => b % 2 === 0); // ... with a ghostly sixth below
        put(boom(0.9), 16 * BAR, 1, 0.5);
        put(boom(1.0), 24 * BAR, 1, 0.5);
        put(boom(0.5), 30 * BAR, 1, 0.7);
        if (process.env.MUSIC_DEBUG) debugBars(dry, send, BAR, BARS);
        return master(dry, send, { rt60: 3.2, size: 1.2, damp: 0.5, predelay: 0.03 });
    },

    music_menu() {
        const BEAT = 60 / 72, BAR = BEAT * 4, BARS = 12, L = BAR * BARS; // 72 BPM, 40 s
        const N = D.len(L), dry = new Float32Array(N), send = new Float32Array(N);
        const put = (x, t, g, wet = 0.5) => { mix(dry, x, t, g * (1 - wet), true); mix(send, x, t, g * wet, true); };
        const prog = ['D', 'Bb', 'G', 'A'];
        const lull = [
            [[0, 74, 1], [1, 69, 1], [2, 65, 1], [3, 69, 1], [4, 74, 1.5], [5.5, 72, 0.5], [6, 70, 2], [8, 67, 1], [9, 70, 1], [10, 74, 2], [12, 73, 1], [13, 76, 1], [14, 69, 2]],
            [[0, 74, 1], [1, 69, 1], [2, 65, 1], [3, 69, 1], [4, 74, 1.5], [5.5, 72, 0.5], [6, 70, 2], [8, 67, 1], [9, 70, 1], [10, 74, 1], [11, 77, 1], [12, 76, 1], [13, 73, 1], [14, 69, 2]],
            [[0, 74, 2], [4, 70, 2], [8, 67, 2], [12, 69, 4]]
        ];
        mix(dry, drone(L, [[26, 0.6, 'sine'], [38, 0.35, 'saw'], [45, 0.2, 'saw']], 0.4, 300));
        mix(send, wind(L, 0.35, 500));
        for (let bar = 0; bar < BARS; bar++) {
            const t = bar * BAR, ch = prog[bar & 3];
            put(softPad(CH[ch].map((m) => m + (m < 48 ? 12 : 0)), BAR + 1.6), t, 0.22, 0.6);
            put(pluckNote(BASS[ch] + 12, 3.2, 0.3), t, 0.45, 0.4);
            if (bar % 4 === 3) put(pluckNote(CH[ch][1], 2.2, 0.3), t + 2 * BEAT, 0.2, 0.5);
        }
        lull.forEach((phrase, c) => {
            for (const [b, m, d] of phrase) put(musicBox(m, Math.max(2, d * BEAT + 1.6)), c * 4 * BAR + b * BEAT, c === 2 ? 0.3 : 0.4, 0.6);
        });
        return master(dry, send, { rt60: 3.8, size: 1.3, damp: 0.55, predelay: 0.035 });
    }
};
