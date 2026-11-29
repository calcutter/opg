// Sound-effect recipes. Each returns a mono Float32Array at D.SR (44.1 kHz), normalised.
import * as D from './dsp.mjs';
const { osc, noise, expEnv, adsr, mul, mix, buf, curve, partials, lp, hp, bp, biquad, drive, reverb, normalize, formants, rr, mtof, fm } = D;

// ---- shared building blocks
// Pitch-dropping sine "thump"
function thump(f0, f1, sweep, tau, dur = tau * 6) {
    return mul(osc('sine', curve([[0, f0], [sweep, f1]], 'exp'), dur), expEnv(dur, tau, 0.002));
}
// Filtered noise burst
function burst(dur, tau, type, f, q = 0.707, attack = 0.0005) {
    const n = biquad(noise(dur), type, f, q);
    return mul(n, expEnv(dur, tau, attack));
}
// Mechanical click: bandpassed transient + metallic pings
function mechClick(gain = 1, f = 2500, pings = [3100, 4700], tau = 0.02) {
    const out = buf(0.09);
    mix(out, burst(0.05, 0.004, 'bp', f, 3), 0, 1.4);
    mix(out, burst(0.05, 0.012, 'bp', f * 0.36, 2), 0, 0.6);
    mix(out, partials(1, pings.map((p, i) => [p, 0.35 / (i + 1), tau / (1 + i * 0.4)]), 0.09), 0, 1);
    return mul(out, gain);
}
// Random woody/bony grain
function grain(fLo, fHi, gain, tauLo = 0.002, tauHi = 0.007, q = 3) {
    return mul(burst(0.03, rr(tauLo, tauHi), 'bp', rr(fLo, fHi), q), gain);
}
// Formant-filtered voice-like source (no words; used for groans)
function moan({ dur, f0, fry = 0, fryHz = 28, breath = 0.25, f1, f2, f3 = 2400, envFn, jitter = 0.015 }) {
    const n = D.len(dur);
    // pitch with vibrato + random walk jitter
    let walk = 0;
    const jit = new Float32Array(n);
    for (let i = 0; i < n; i++) { if ((i & 63) === 0) walk = walk * 0.97 + (D.rand() * 2 - 1) * jitter; jit[i] = walk; }
    const vibHz = rr(4.2, 6.0);
    const freq = (t, i) => f0(t) * (1 + 0.025 * Math.sin(D.TAU * vibHz * t) + jit[i]);
    const src = osc('saw', freq, dur);
    const sq = osc('square', freq, dur, { pw: 0.3 });
    for (let i = 0; i < n; i++) src[i] = src[i] * 0.7 + sq[i] * 0.3 + (D.rand() * 2 - 1) * breath;
    if (fry) { // vocal-fry AM (growl)
        for (let i = 0; i < n; i++) { const t = i / D.SR; src[i] *= 1 - fry + fry * Math.abs(Math.sin(Math.PI * fryHz * t + 0.6 * Math.sin(D.TAU * 3 * t))); }
    }
    let v = formants(src, [[f1, 5, 1], [f2, 7, 0.45], [f3, 9, 0.1]]);
    v = lp(v, 1400, 0.7);
    mul(v, envFn);
    return v;
}

export const SFX = {
    sfx_shovel_swing() {
        const dur = 0.32;
        const env = (t) => Math.pow(Math.sin(Math.PI * Math.min(1, t / dur)), 2) * (t < 0.11 ? 1 : Math.exp(-(t - 0.11) / 0.12) * 0.6 + 0.4);
        const a = mul(bp(noise(dur), curve([[0, 450], [0.12, 1900], [dur, 650]], 'exp'), 1.3), env);
        const b = mul(bp(noise(dur), curve([[0, 900], [0.12, 3600], [dur, 1200]], 'exp'), 2), env);
        const c = mul(lp(noise(dur), 320), env);
        const out = buf(dur);
        mix(out, a, 0, 1); mix(out, b, 0, 0.35); mix(out, c, 0, 0.8);
        return normalize(out, 0.7);
    },

    sfx_shovel_hit() {
        const dur = 0.42, out = buf(dur);
        mix(out, thump(170, 68, 0.09, 0.065), 0, 1);
        mix(out, partials(1, [[523, 0.32, 0.13], [1187, 0.26, 0.09], [1951, 0.2, 0.07], [2733, 0.13, 0.05], [3810, 0.08, 0.035]], dur), 0, 0.9);
        mix(out, drive(burst(0.07, 0.014, 'lp', 3800), 3), 0, 0.55);
        mix(out, burst(0.12, 0.03, 'bp', 700, 1.5), 0.004, 0.4); // dirt crunch
        drive(out, 1.4);
        return normalize(reverb(out, { rt60: 0.35, size: 0.5, mix: 0.12 }), 0.88);
    },

    sfx_handgun() {
        const dur = 0.6, out = buf(dur);
        mix(out, burst(0.02, 0.0035, 'hp', 1800), 0, 1.6);
        mix(out, thump(400, 80, 0.04, 0.03), 0, 0.7);
        mix(out, mul(lp(noise(0.3), curve([[0, 9000], [0.12, 1800]], 'exp')), expEnv(0.3, 0.035)), 0, 1.1);
        mix(out, burst(0.15, 0.03, 'bp', 900, 1), 0, 0.6);
        drive(out, 2.6);
        return normalize(reverb(out, { rt60: 0.9, size: 0.8, damp: 0.5, mix: 0.45, predelay: 0.006 }), 0.9);
    },

    sfx_shotgun() {
        const dur = 0.9, boomBus = buf(dur);
        mix(boomBus, mul(lp(noise(0.6), curve([[0, 8000], [0.4, 700]], 'exp')), expEnv(0.6, 0.085)), 0, 1.5);
        mix(boomBus, burst(0.3, 0.06, 'bp', 600, 1), 0, 1.2);
        mix(boomBus, thump(115, 32, 0.25, 0.14, 0.8), 0, 0.7);
        mix(boomBus, burst(0.03, 0.006, 'hp', 1000), 0, 0.9);
        drive(boomBus, 3.2);
        const out = reverb(boomBus, { rt60: 1.2, size: 1, damp: 0.55, mix: 0.45, predelay: 0.008 });
        // pump: slide back + forward
        mix(out, mechClick(0.32, 2400, [3100, 4700, 6100], 0.025), 0.5);
        mix(out, mul(bp(noise(0.08), 3200, 0.9), adsr(0.08, 0.02, 0.05, 0.3, 0.02)), 0.51, 0.05);
        mix(out, mechClick(0.4, 1900, [2700, 4100], 0.03), 0.64);
        mix(out, thump(200, 120, 0.02, 0.015), 0.64, 0.12);
        return normalize(out, 0.92);
    },

    sfx_empty_click() {
        const out = buf(0.1);
        mix(out, burst(0.01, 0.0015, 'hp', 2500), 0, 1);
        mix(out, partials(1, [[3300, 0.4, 0.012], [5100, 0.2, 0.008]], 0.08), 0, 1);
        mix(out, thump(650, 500, 0.01, 0.006), 0, 0.3);
        return normalize(out, 0.6);
    },

    sfx_reload() {
        const dur = 0.42, out = buf(dur);
        mix(out, mechClick(0.8, 1800, [2600, 3900], 0.03), 0);
        mix(out, mul(bp(noise(0.12), 3000, 1), adsr(0.12, 0.03, 0.05, 0.4, 0.06)), 0.02, 0.12); // slide scrape
        mix(out, mechClick(1.1, 1400, [2200, 3400, 5200], 0.04), 0.17);
        mix(out, thump(190, 120, 0.02, 0.03), 0.17, 0.4);
        return normalize(reverb(out, { rt60: 0.25, size: 0.4, mix: 0.1 }), 0.75);
    },

    sfx_pickup() {
        const dur = 0.5, out = buf(dur);
        const note = (f) => partials(f, [[1, 1, 0.17], [2, 0.28, 0.08], [3, 0.12, 0.05], [4.2, 0.05, 0.03]], 0.4);
        mix(out, note(mtof(88)), 0, 0.8); // E6
        mix(out, note(mtof(95)), 0.07, 0.9); // B6
        mix(out, partials(mtof(100), [[1, 0.25, 0.06]], 0.2), 0.1, 1); // sparkle
        return normalize(reverb(out, { rt60: 0.6, size: 0.6, mix: 0.35 }), 0.7);
    },

    sfx_health() {
        const dur = 1.0, out = buf(dur);
        const note = (m) => mul(partials(mtof(m), [[1, 1, 0.38], [2, 0.32, 0.2], [3, 0.14, 0.11], [4, 0.05, 0.07]], 0.7), expEnv(0.7, 10, 0.008));
        [72, 76, 79, 84].forEach((m, i) => mix(out, note(m), i * 0.075, 0.6 + i * 0.1));
        const pad = buf(0.9);
        mix(pad, osc('sine', mtof(60), 0.9)); mix(pad, osc('sine', mtof(67), 0.9), 0, 0.6);
        mix(out, mul(pad, adsr(0.9, 0.15, 0.2, 0.5, 0.35)), 0, 0.25);
        return normalize(reverb(out, { rt60: 1.0, size: 0.8, mix: 0.5, damp: 0.5 }), 0.7);
    },

    sfx_flashlight() {
        const out = buf(0.12);
        const click = (g, f) => {
            const c = buf(0.04);
            mix(c, burst(0.01, 0.0012, 'hp', 2000), 0, 1);
            mix(c, partials(1, [[f, 0.45, 0.008], [f * 1.6, 0.25, 0.006]], 0.04));
            return mul(c, g);
        };
        mix(out, click(1, 1800), 0); mix(out, click(0.6, 2400), 0.045);
        return normalize(out, 0.6);
    },

    sfx_crate_break() {
        const dur = 0.62, out = buf(dur);
        [[0, 1], [0.012, 0.8], [0.03, 0.65], [0.055, 0.5]].forEach(([t, g]) => {
            mix(out, burst(0.09, rr(0.014, 0.028), 'bp', rr(700, 1600), 2.5), t, 1.3 * g);
            mix(out, partials(rr(0.9, 1.1), [[210, 0.5, 0.06], [480, 0.35, 0.05], [930, 0.25, 0.035], [1650, 0.15, 0.02]], 0.2), t, 0.5 * g);
        });
        mix(out, thump(125, 60, 0.05, 0.05), 0, 0.6);
        for (let k = 0; k < 22; k++) {
            const t = 0.06 + Math.pow(D.rand(), 1.6) * 0.48;
            const g = 0.55 * (1 - (t - 0.06) / 0.5) + 0.05;
            mix(out, grain(1400, 4500, g), t);
            if (D.rand() < 0.35) mix(out, partials(1, [[rr(800, 2000), 0.2 * g, 0.012]], 0.05), t);
        }
        drive(out, 1.5);
        return normalize(reverb(out, { rt60: 0.4, size: 0.5, mix: 0.1 }), 0.85);
    },

    sfx_enemy_hit() {
        const dur = 0.26, out = buf(dur);
        mix(out, thump(220, 90, 0.08, 0.05), 0, 0.45);
        mix(out, mul(bp(noise(0.2), curve([[0, 1500], [0.12, 260]], 'exp'), 2), expEnv(0.2, 0.045)), 0, 1.4);
        mix(out, burst(0.04, 0.01, 'bp', 1200, 1), 0, 0.5);
        mix(out, burst(0.1, 0.03, 'lp', 500), 0, 0.6);
        drive(out, 2);
        return normalize(out, 0.85);
    },

    sfx_zombie_groan_1() {
        const dur = 1.55;
        const v = moan({
            dur, f0: curve([[0, 92], [0.3, 112], [0.9, 100], [dur, 76]]),
            f1: curve([[0, 420], [0.45, 700], [1.1, 520], [dur, 430]]),
            f2: curve([[0, 850], [0.45, 1100], [1.1, 820], [dur, 760]]),
            fry: 0.35, fryHz: 31, envFn: adsr(dur, 0.28, 0.4, 0.75, 0.55)
        });
        drive(v, 1.6);
        return normalize(reverb(v, { rt60: 0.5, size: 0.6, mix: 0.12 }), 0.85);
    },

    sfx_zombie_groan_2() {
        const dur = 1.75;
        const env = (t) => {
            const h1 = t < 0.75 ? Math.pow(Math.sin(Math.PI * t / 0.75), 1.2) : 0;
            const h2 = t > 0.82 ? Math.pow(Math.sin(Math.PI * Math.min(1, (t - 0.82) / (dur - 0.82))), 0.9) * 0.9 : 0;
            return h1 + h2;
        };
        const v = moan({
            dur, f0: curve([[0, 70], [0.4, 84], [0.75, 66], [0.85, 80], [1.3, 72], [dur, 56]]),
            f1: curve([[0, 340], [0.4, 560], [0.75, 380], [0.9, 450], [1.4, 600], [dur, 380]]),
            f2: curve([[0, 700], [0.4, 920], [0.8, 680], [1.4, 950], [dur, 650]]),
            fry: 0.6, fryHz: 22, breath: 0.35, envFn: env
        });
        drive(v, 2);
        return normalize(reverb(v, { rt60: 0.55, size: 0.6, mix: 0.12 }), 0.85);
    },

    sfx_skeleton_rattle() {
        const dur = 0.56, out = buf(dur);
        let t = 0;
        while (t < 0.44) {
            const cluster = 0.6 + 0.4 * Math.sin(t * 38) ** 2; // chattering accents
            const g = cluster * (1 - t / 0.6) * rr(0.5, 1);
            const c = buf(0.04);
            mix(c, burst(0.025, rr(0.002, 0.005), 'bp', rr(1800, 4200), rr(4, 8)), 0, 1);
            mix(c, partials(1, [[rr(650, 1150), 0.5, 0.012], [rr(1500, 2600), 0.3, 0.008]], 0.04));
            mix(out, c, t, g);
            if (D.rand() < 0.3) mix(out, c, t + rr(0.006, 0.012), g * 0.6); // jaw double-clack
            t += rr(0.016, 0.048);
        }
        hp(out, 300);
        return normalize(reverb(out, { rt60: 0.3, size: 0.4, mix: 0.1 }), 0.8);
    },

    sfx_enemy_die() {
        const dur = 0.75, out = buf(dur);
        mix(out, thump(105, 38, 0.1, 0.09), 0, 0.7);
        mix(out, drive(burst(0.12, 0.05, 'lp', 1200), 2.5), 0, 0.6);
        const m = moan({
            dur: 0.55, f0: curve([[0, 125], [0.55, 52]], 'exp'), f1: curve([[0, 620], [0.55, 380]]), f2: curve([[0, 1000], [0.55, 700]]),
            fry: 0.5, fryHz: 26, envFn: adsr(0.55, 0.03, 0.2, 0.6, 0.3)
        });
        mix(out, m, 0.02, 1.1);
        for (let k = 0; k < 12; k++) mix(out, mul(burst(0.03, 0.006, 'bp', rr(600, 2500), 1.2), rr(0.2, 0.45)), rr(0.1, 0.5));
        return normalize(out, 0.85);
    },

    sfx_emerge() {
        const dur = 1.15, out = buf(dur);
        const env = curve([[0, 0], [0.38, 1], [0.8, 0.6], [dur, 0]]);
        mix(out, mul(lp(lp(noise(dur), 130, 0.9), 160), env), 0, 4);
        mix(out, mul(osc('sine', (t) => 38 + 6 * t + 2 * Math.sin(D.TAU * 7 * t), dur), env), 0, 0.5);
        mix(out, mul(bp(noise(dur), 450, 0.8), env), 0, 1.0); // gravel
        for (let k = 0; k < 34; k++) {
            const t = 0.15 + Math.pow(D.rand(), 0.7) * 0.85;
            mix(out, mul(burst(0.03, 0.006, 'bp', rr(700, 2600), 1.5), rr(0.3, 0.6)), t);
        }
        drive(out, 1.3);
        return normalize(out, 0.8);
    },

    sfx_player_hurt() {
        const dur = 0.36, out = buf(dur);
        mix(out, thump(220, 90, 0.07, 0.05), 0, 0.5);
        mix(out, mul(osc('triangle', curve([[0, 130], [0.2, 98]], 'exp'), 0.3), adsr(0.3, 0.005, 0.15, 0.3, 0.12)), 0, 0.5);
        mix(out, burst(0.08, 0.03, 'lp', 1500), 0, 0.7);
        const g = formants(osc('saw', curve([[0, 145], [0.15, 108]], 'exp'), 0.18), [[500, 4, 1], [900, 6, 0.3]]);
        mix(out, mul(g, adsr(0.18, 0.015, 0.1, 0.5, 0.06)), 0.005, 1.0);
        drive(out, 1.5);
        return normalize(out, 0.85);
    },

    sfx_player_die() {
        const dur = 2.2, out = buf(dur);
        mix(out, thump(120, 34, 0.25, 0.2, 1.2), 0, 1);
        const tone = (f0) => mul(lp(osc('saw', curve([[0, f0], [1.4, f0 / 4]], 'exp'), 1.6), curve([[0, 1600], [1.4, 280]], 'exp')), adsr(1.6, 0.02, 0.4, 0.6, 0.6));
        mix(out, tone(220), 0.02, 0.4);
        mix(out, tone(233.1), 0.02, 0.3); // minor-second rub
        mix(out, burst(0.3, 0.08, 'lp', 600), 0, 0.5);
        drive(out, 1.3);
        return normalize(D.trimTail(reverb(out, { rt60: 1.8, size: 1.1, mix: 0.6, damp: 0.5 })), 0.85);
    },

    sfx_ui_click() {
        const out = buf(0.07);
        mix(out, mul(osc('sine', curve([[0, 1400], [0.02, 900]], 'exp'), 0.06), expEnv(0.06, 0.012)), 0, 1);
        mix(out, burst(0.01, 0.002, 'hp', 3000), 0, 0.4);
        return normalize(out, 0.6);
    },

    sfx_ui_hover() {
        const out = mul(osc('sine', 2200, 0.06), expEnv(0.06, 0.015, 0.003));
        mix(out, mul(osc('sine', 3300, 0.06), expEnv(0.06, 0.008, 0.003)), 0, 0.2);
        return normalize(out, 0.3);
    },

    sfx_wave() {
        const dur = 6.5, out = buf(dur);
        const f = 146.83; // D3 prime (matches the D-minor score)
        const list = [[0.5, 0.18, 4.2], [1, 0.4, 2.8], [1.19, 0.5, 2.1], [1.5, 0.3, 1.5], [2, 1.0, 2.2], [2.52, 0.45, 1.3], [3.0, 0.45, 1.1], [4.07, 0.25, 0.8], [5.43, 0.15, 0.5], [6.79, 0.08, 0.35], [8.2, 0.05, 0.25]];
        mix(out, partials(f, list, dur));
        mix(out, partials(f + 0.6, list.map(([r, a, t]) => [r, a * 0.5, t])), 0, 1); // beating warble
        mix(out, burst(0.05, 0.01, 'bp', 1500, 2), 0, 0.6); // clapper strike
        mix(out, mul(lp(noise(dur), 80), curve([[0, 0], [0.5, 1], [dur, 0]])), 0, 0.4); // rumble
        lp(out, 2400);
        return normalize(D.trimTail(reverb(out, { rt60: 4, size: 1.3, damp: 0.6, mix: 1.1, predelay: 0.04 }), 0.0008, 0.05), 0.85);
    },

    sfx_victory() {
        const dur = 4.2, out = buf(dur);
        const chord = [50, 57, 62, 66, 69, 74]; // D major, warm voicing
        for (const m of chord) {
            const v = buf(dur);
            for (const det of [-6, 0, 7]) mix(v, osc('saw', mtof(m) * Math.pow(2, det / 1200), dur, { phase: D.rand() }), 0, 0.33);
            lp(v, curve([[0, 500], [1.2, 2200], [dur, 1200]], 'exp'), 0.8);
            mix(out, mul(v, adsr(dur, 0.9, 0.5, 0.8, 1.4)), 0, m < 60 ? 0.3 : 0.22);
        }
        [74, 78, 81, 86].forEach((m, i) => mix(out, partials(mtof(m), [[1, 1, 0.6], [2, 0.2, 0.25]], 1.2), 0.35 + i * 0.12, 0.25));
        for (let k = 0; k < 9; k++) { // dawn birds
            const t0 = rr(1.0, 3.5), n = D.rand() < 0.4 ? 3 : 1;
            for (let j = 0; j < n; j++) {
                const cd = rr(0.05, 0.11), a = rr(2600, 3300), b = rr(4000, 5200);
                const ch = mul(osc('sine', curve([[0, a], [cd * 0.6, b], [cd, a * 1.1]], 'exp'), cd), adsr(cd, 0.008, 0.02, 0.7, cd * 0.4));
                mix(out, ch, t0 + j * cd * 0.9, 0.12);
            }
        }
        return normalize(D.trimTail(reverb(out, { rt60: 2, size: 1.1, mix: 0.6, damp: 0.45 })), 0.85);
    },

    sfx_footstep() {
        const out = buf(0.14);
        mix(out, burst(0.12, 0.025, 'lp', 700, 1), 0, 1);
        mix(out, thump(120, 80, 0.03, 0.03), 0, 0.3);
        mix(out, burst(0.03, 0.005, 'hp', 2000), 0.003, 0.15);
        return normalize(out, 0.5);
    }
};
