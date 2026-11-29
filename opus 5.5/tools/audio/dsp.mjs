// Tiny offline DSP toolkit for tools/gen-audio.mjs. Pure Node, no deps.
// All signals are Float32Array at the module sample rate (setSR). Time params are seconds.
import fs from 'node:fs';

export const TAU = Math.PI * 2;
export let SR = 44100;
export function setSR(v) { SR = v; }

// ---------------------------------------------------------------- basics
export function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}
export let rand = mulberry32(1234);
export function seed(s) { rand = mulberry32(s); }
export const rr = (a, b) => a + (b - a) * rand();

export const len = (sec) => Math.max(1, Math.round(sec * SR));
export const buf = (sec) => new Float32Array(len(sec));
export const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
export const db = (d) => Math.pow(10, d / 20);
const val = (p, t, i) => (typeof p === 'function' ? p(t, i) : p);

// Piecewise curve through [[t, v], ...]. mode 'lin' | 'exp' (exp needs v > 0).
export function curve(points, mode = 'lin') {
    return (t) => {
        if (t <= points[0][0]) return points[0][1];
        for (let k = 1; k < points.length; k++) {
            const [t1, v1] = points[k];
            if (t <= t1) {
                const [t0, v0] = points[k - 1];
                const u = (t - t0) / Math.max(1e-9, t1 - t0);
                return mode === 'exp' ? v0 * Math.pow(v1 / v0, u) : v0 + (v1 - v0) * u;
            }
        }
        return points[points.length - 1][1];
    };
}

// ---------------------------------------------------------------- oscillators
function polyblep(t, dt) {
    if (t < dt) { t /= dt; return t + t - t * t - 1; }
    if (t > 1 - dt) { t = (t - 1) / dt; return t * t + t + t + 1; }
    return 0;
}

// type: sine|saw|square|triangle|noise. freq: number or fn(t). opts: {phase, pw, fm: Float32Array (Hz offset)}
export function osc(type, freq, dur, opts = {}) {
    const n = len(dur), out = new Float32Array(n);
    let ph = opts.phase || 0;
    const pw = opts.pw ?? 0.5;
    const fm = opts.fm;
    for (let i = 0; i < n; i++) {
        const t = i / SR;
        let f = val(freq, t, i);
        if (fm) f += fm[i] || 0;
        const dt = Math.min(0.49, Math.abs(f) / SR);
        let s;
        switch (type) {
            case 'sine': s = Math.sin(TAU * ph); break;
            case 'saw': s = 2 * ph - 1 - polyblep(ph, dt); break;
            case 'square': {
                s = ph < pw ? 1 : -1;
                s += polyblep(ph, dt);
                s -= polyblep((ph + 1 - pw) % 1, dt);
                break;
            }
            case 'triangle': s = 1 - 4 * Math.abs(ph - 0.5); break;
            case 'noise': s = rand() * 2 - 1; break;
            default: s = 0;
        }
        out[i] = s;
        ph += f / SR;
        ph -= Math.floor(ph);
    }
    return out;
}
export const noise = (dur) => osc('noise', 0, dur);

// Simple 2-operator FM: carrier f, modulator f*ratio, index fn(t) (in units of modulator freq).
export function fm(freq, ratio, index, dur) {
    const n = len(dur), out = new Float32Array(n);
    let pc = 0, pm = 0;
    for (let i = 0; i < n; i++) {
        const t = i / SR, f = val(freq, t, i), fmf = f * ratio, I = val(index, t, i);
        out[i] = Math.sin(TAU * pc + I * Math.sin(TAU * pm));
        pc += f / SR; pm += fmf / SR;
        pc -= Math.floor(pc); pm -= Math.floor(pm);
    }
    return out;
}

// Additive partials: [[ratio, amp, decaySec], ...] at base freq with exp decay each.
export function partials(freq, list, dur) {
    const n = len(dur), out = new Float32Array(n);
    for (const [ratio, amp, tau, phase = rand()] of list) {
        const w = TAU * freq * ratio / SR;
        if (freq * ratio >= SR / 2) continue;
        const k = Math.exp(-1 / (tau * SR));
        let e = amp;
        for (let i = 0; i < n; i++) { out[i] += e * Math.sin(w * i + phase * TAU); e *= k; }
    }
    return out;
}

// Karplus-Strong plucked string.
export function pluck(freq, dur, { decay = 0.996, bright = 0.5, pickPos = 0.2 } = {}) {
    const n = len(dur), out = new Float32Array(n);
    const P = SR / freq;
    const wCur = 0.5 + 0.3 * bright, avgDelay = 1 - wCur;
    // loop delay = N - avgDelay (reads one newer sample) + allpass frac
    const N = Math.max(2, Math.floor(P + avgDelay - 0.2)), frac = P - N + avgDelay;
    const line = new Float32Array(N + 2);
    // excitation: lowpassed noise with pick-position comb
    let lp = 0;
    for (let i = 0; i < line.length; i++) { lp += (rand() * 2 - 1 - lp) * (0.25 + 0.7 * bright); line[i] = lp; }
    const pp = Math.max(1, Math.floor(N * pickPos));
    const ex = line.slice();
    for (let i = 0; i < line.length; i++) line[i] = ex[i] - 0.8 * ex[(i + pp) % line.length];
    let idx = 0, prev = 0, ap = 0;
    const apC = (1 - frac) / (1 + frac); // allpass fractional delay tuning
    const L = N;
    for (let i = 0; i < n; i++) {
        const cur = line[idx];
        const nxt = line[(idx + 1) % L];
        // two-point average lowpass (brightness-dependent)
        const avg = cur * wCur + nxt * (1 - wCur);
        const y = apC * (avg - ap) + prev; // first-order allpass for fractional delay
        ap = y; prev = avg;
        line[idx] = y * decay;
        out[i] = cur;
        idx = (idx + 1) % L;
    }
    return out;
}

// ---------------------------------------------------------------- envelopes
export function adsr(dur, a, d, s, r, holdUntil) {
    const n = len(dur), out = new Float32Array(n);
    const rel = holdUntil ?? dur - r;
    for (let i = 0; i < n; i++) {
        const t = i / SR;
        let v;
        if (t < a) v = t / a;
        else if (t < a + d) v = 1 - (1 - s) * ((t - a) / d);
        else v = s;
        if (t > rel) v *= Math.max(0, 1 - (t - rel) / r);
        out[i] = v;
    }
    return out;
}
// Exponential decay env with optional linear attack.
export function expEnv(dur, tau, attack = 0.001) {
    const n = len(dur), out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
        const t = i / SR;
        out[i] = (t < attack ? t / attack : 1) * Math.exp(-Math.max(0, t - attack) / tau);
    }
    return out;
}
export function mul(x, m) {
    if (typeof m === 'number') { for (let i = 0; i < x.length; i++) x[i] *= m; return x; }
    if (typeof m === 'function') { for (let i = 0; i < x.length; i++) x[i] *= m(i / SR, i); return x; }
    for (let i = 0; i < x.length; i++) x[i] *= i < m.length ? m[i] : 0;
    return x;
}

// ---------------------------------------------------------------- filters
function biquadCoefs(type, f, q, gainDb = 0) {
    f = Math.min(Math.max(f, 5), SR * 0.49);
    const w = TAU * f / SR, cw = Math.cos(w), sw = Math.sin(w), alpha = sw / (2 * q);
    const A = Math.pow(10, gainDb / 40);
    let b0, b1, b2, a0, a1, a2;
    switch (type) {
        case 'lp': b0 = (1 - cw) / 2; b1 = 1 - cw; b2 = b0; a0 = 1 + alpha; a1 = -2 * cw; a2 = 1 - alpha; break;
        case 'hp': b0 = (1 + cw) / 2; b1 = -(1 + cw); b2 = b0; a0 = 1 + alpha; a1 = -2 * cw; a2 = 1 - alpha; break;
        case 'bp': b0 = alpha; b1 = 0; b2 = -alpha; a0 = 1 + alpha; a1 = -2 * cw; a2 = 1 - alpha; break; // 0 dB peak
        case 'notch': b0 = 1; b1 = -2 * cw; b2 = 1; a0 = 1 + alpha; a1 = -2 * cw; a2 = 1 - alpha; break;
        case 'peak': b0 = 1 + alpha * A; b1 = -2 * cw; b2 = 1 - alpha * A; a0 = 1 + alpha / A; a1 = -2 * cw; a2 = 1 - alpha / A; break;
        case 'lowshelf': case 'highshelf': {
            const sq = 2 * Math.sqrt(A) * alpha, s = type === 'lowshelf' ? 1 : -1;
            b0 = A * ((A + 1) - s * (A - 1) * cw + sq);
            b1 = 2 * s * A * ((A - 1) - s * (A + 1) * cw);
            b2 = A * ((A + 1) - s * (A - 1) * cw - sq);
            a0 = (A + 1) + s * (A - 1) * cw + sq;
            a1 = -2 * s * ((A - 1) + s * (A + 1) * cw);
            a2 = (A + 1) + s * (A - 1) * cw - sq;
            break;
        }
        default: throw new Error('filter ' + type);
    }
    return [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0];
}
// In-place biquad. freq/q may be functions of t (coefs refreshed every 16 samples).
export function biquad(x, type, freq, q = 0.707, gainDb = 0) {
    const dyn = typeof freq === 'function' || typeof q === 'function';
    let c = biquadCoefs(type, val(freq, 0, 0), val(q, 0, 0), gainDb);
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < x.length; i++) {
        if (dyn && (i & 15) === 0) c = biquadCoefs(type, val(freq, i / SR, i), val(q, i / SR, i), gainDb);
        const x0 = x[i];
        const y0 = c[0] * x0 + c[1] * x1 + c[2] * x2 - c[3] * y1 - c[4] * y2;
        x2 = x1; x1 = x0; y2 = y1; y1 = y0;
        x[i] = y0;
    }
    return x;
}
export const lp = (x, f, q) => biquad(x, 'lp', f, q);
export const hp = (x, f, q) => biquad(x, 'hp', f, q);
export const bp = (x, f, q) => biquad(x, 'bp', f, q);

// Parallel bandpass formant bank: formants = [[freqOrFn, q, gain], ...]. Returns new buffer.
export function formants(x, list) {
    const out = new Float32Array(x.length);
    for (const [f, q, g] of list) {
        const y = bp(x.slice(), f, q);
        for (let i = 0; i < x.length; i++) out[i] += y[i] * g;
    }
    return out;
}

export function dcBlock(x, fc = 15) {
    const R = Math.exp(-TAU * fc / SR);
    let px = 0, py = 0;
    for (let i = 0; i < x.length; i++) { const y = x[i] - px + R * py; px = x[i]; py = y; x[i] = y; }
    return x;
}

// ---------------------------------------------------------------- nonlinear / time effects
export function drive(x, amount = 2, asym = 0) {
    const norm = Math.tanh(amount);
    for (let i = 0; i < x.length; i++) x[i] = Math.tanh(amount * (x[i] + asym)) / norm - Math.tanh(amount * asym) / norm;
    return x;
}

export function delay(x, time, fb = 0.3, mix = 0.3, damp = 0.3) {
    const d = len(time), line = new Float32Array(d);
    let idx = 0, lpz = 0;
    for (let i = 0; i < x.length; i++) {
        const del = line[idx];
        lpz += (del - lpz) * (1 - damp);
        line[idx] = x[i] + lpz * fb;
        x[i] = x[i] + del * mix;
        idx = (idx + 1) % d;
    }
    return x;
}

// Freeverb-style Schroeder reverb (8 damped combs + 4 allpass). Returns new buffer (same length).
// rt60: decay seconds; size scales delay lengths; damp 0..1; mix wet amount; predelay sec.
export function reverb(x, { rt60 = 1.5, size = 1, damp = 0.4, mix = 0.3, predelay = 0.01, dry = 1, spread = 0 } = {}) {
    const sc = SR / 44100 * size;
    const combT = [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617].map((v) => Math.round((v + spread) * sc));
    const apT = [556, 441, 341, 225].map((v) => Math.round((v + spread) * SR / 44100));
    const pd = Math.max(1, len(predelay));
    const n = x.length, wet = new Float32Array(n);
    const pre = new Float32Array(pd); let pi = 0;
    const combs = combT.map((L) => ({ L, line: new Float32Array(L), i: 0, z: 0, g: Math.pow(10, -3 * (L / SR) / rt60) }));
    const aps = apT.map((L) => ({ L, line: new Float32Array(L), i: 0 }));
    for (let k = 0; k < n; k++) {
        const inp = pre[pi]; pre[pi] = x[k]; pi = (pi + 1) % pd;
        let s = 0;
        for (const c of combs) {
            const y = c.line[c.i];
            c.z = y * (1 - damp) + c.z * damp;
            c.line[c.i] = inp + c.z * c.g;
            c.i = (c.i + 1) % c.L;
            s += y;
        }
        s *= 0.125;
        for (const a of aps) {
            const b = a.line[a.i];
            const y = -s + b;
            a.line[a.i] = s + b * 0.5;
            a.i = (a.i + 1) % a.L;
            s = y;
        }
        wet[k] = s;
    }
    // calibrate: steady-state wet RMS ≈ input RMS (raw comb bank gain is ~2–3.5×, more for long rt60)
    const wg = mix / (2 + 0.2 * rt60);
    const out = new Float32Array(n);
    for (let k = 0; k < n; k++) out[k] = x[k] * dry + wet[k] * wg;
    return out;
}

// Process a periodic (loop) signal through an effect seamlessly: run on [x x] and keep the 2nd half.
export function circular(x, fx) {
    const two = new Float32Array(x.length * 2);
    two.set(x); two.set(x, x.length);
    const y = fx(two);
    return y.slice(x.length, x.length * 2);
}

// ---------------------------------------------------------------- mixing
// Add src into dst at offset sec with gain. wrap=true writes modulo dst length (for loops).
export function mix(dst, src, at = 0, gain = 1, wrap = false) {
    const o = Math.round(at * SR), n = dst.length;
    for (let i = 0; i < src.length; i++) {
        let j = o + i;
        if (wrap) j = ((j % n) + n) % n; else if (j >= n) break;
        if (j >= 0) dst[j] += src[i] * gain;
    }
    return dst;
}
export function sum(dur, ...parts) {
    const out = buf(dur);
    for (const p of parts) mix(out, p);
    return out;
}
export function peak(x) { let p = 0; for (let i = 0; i < x.length; i++) p = Math.max(p, Math.abs(x[i])); return p; }
export function normalize(x, target = 0.89) { const p = peak(x); if (p > 0) mul(x, target / p); return x; }
export function fade(x, inSec = 0.002, outSec = 0.01) {
    const a = len(inSec), b = len(outSec), n = x.length;
    for (let i = 0; i < a && i < n; i++) x[i] *= i / a;
    for (let i = 0; i < b && i < n; i++) x[n - 1 - i] *= i / b;
    return x;
}
// Trim trailing near-silence (keeps a little pad) — returns a subarray copy.
export function trimTail(x, thresh = 0.0005, padSec = 0.02) {
    let e = x.length - 1;
    while (e > 0 && Math.abs(x[e]) < thresh) e--;
    return x.slice(0, Math.min(x.length, e + len(padSec)));
}

// ---------------------------------------------------------------- WAV I/O
export function writeWav(path, channels, sr = SR) {
    const nCh = channels.length, n = channels[0].length;
    const dataBytes = n * nCh * 2, b = Buffer.alloc(44 + dataBytes);
    b.write('RIFF', 0); b.writeUInt32LE(36 + dataBytes, 4); b.write('WAVE', 8);
    b.write('fmt ', 12); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(nCh, 22);
    b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * nCh * 2, 28); b.writeUInt16LE(nCh * 2, 32); b.writeUInt16LE(16, 34);
    b.write('data', 36); b.writeUInt32LE(dataBytes, 40);
    let o = 44;
    for (let i = 0; i < n; i++) {
        for (let c = 0; c < nCh; c++) {
            const s = Math.max(-1, Math.min(1, channels[c][i]));
            b.writeInt16LE(Math.round(s < 0 ? s * 32768 : s * 32767), o); o += 2;
        }
    }
    fs.writeFileSync(path, b);
    return b.length;
}

// ---------------------------------------------------------------- analysis
function fftMag(re) { // in-place radix-2 on copy; returns magnitude spectrum (n/2)
    const n = re.length, im = new Float64Array(n), r = Float64Array.from(re);
    for (let i = 1, j = 0; i < n; i++) {
        let bit = n >> 1;
        for (; j & bit; bit >>= 1) j ^= bit;
        j ^= bit;
        if (i < j) { const t = r[i]; r[i] = r[j]; r[j] = t; }
    }
    for (let size = 2; size <= n; size <<= 1) {
        const ang = -TAU / size;
        for (let s = 0; s < n; s += size) {
            for (let k = 0; k < size / 2; k++) {
                const wr = Math.cos(ang * k), wi = Math.sin(ang * k);
                const a = s + k, b2 = a + size / 2;
                const tr = r[b2] * wr - im[b2] * wi, ti = r[b2] * wi + im[b2] * wr;
                r[b2] = r[a] - tr; im[b2] = im[a] - ti; r[a] += tr; im[a] += ti;
            }
        }
    }
    const mag = new Float64Array(n / 2);
    for (let i = 0; i < n / 2; i++) mag[i] = r[i] * r[i] + im[i] * im[i];
    return mag;
}

// Returns {dur, peak, rms, dc, clips, phone (A-weighted share ≥300 Hz), bands:{low<250, mid250-1k, hi1-4k, air>4k} (energy fractions), centroid, seam}
export function analyze(x, sr = SR, isLoop = false) {
    let pk = 0, ss = 0, dc = 0, clips = 0;
    for (let i = 0; i < x.length; i++) {
        const v = x[i], a = Math.abs(v);
        if (a > pk) pk = a;
        if (a >= 0.999) clips++;
        ss += v * v; dc += v;
    }
    const N = 4096, hop = 2048;
    const acc = new Float64Array(N / 2);
    const win = new Float64Array(N);
    for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos(TAU * i / (N - 1));
    const maxFrames = 400, frames = Math.max(1, Math.floor((x.length - N) / hop) + 1);
    const step = Math.max(1, Math.floor(frames / maxFrames));
    const seg = new Float64Array(N);
    for (let f = 0; f < frames; f += step) {
        const o = f * hop;
        for (let i = 0; i < N; i++) seg[i] = (x[o + i] || 0) * win[i];
        const m = fftMag(seg);
        for (let i = 0; i < N / 2; i++) acc[i] += m[i];
    }
    let tot = 0, cen = 0, aTot = 0, aSpk = 0; const bands = { low: 0, mid: 0, hi: 0, air: 0 };
    for (let i = 1; i < N / 2; i++) {
        const hz = i * sr / N, e = acc[i];
        tot += e; cen += e * hz;
        // A-weighting (perceived loudness) → share of loudness a small phone speaker (≥ 300 Hz) can reproduce
        const f2 = hz * hz, ra = (12194 ** 2 * f2 * f2) / ((f2 + 20.6 ** 2) * Math.sqrt((f2 + 107.7 ** 2) * (f2 + 737.9 ** 2)) * (f2 + 12194 ** 2));
        const ea = e * ra * ra; aTot += ea; if (hz >= 300) aSpk += ea;
        if (hz < 250) bands.low += e; else if (hz < 1000) bands.mid += e; else if (hz < 4000) bands.hi += e; else bands.air += e;
    }
    for (const k in bands) bands[k] = tot ? bands[k] / tot : 0;
    let seam = null;
    if (isLoop) {
        // jump across the loop seam relative to the median sample-to-sample step
        const diffs = [];
        for (let i = 1; i < x.length; i += 97) diffs.push(Math.abs(x[i] - x[i - 1]));
        diffs.sort((a, b) => a - b);
        const med = diffs[Math.floor(diffs.length / 2)] || 1e-9;
        const p95 = diffs[Math.floor(diffs.length * 0.99)] || 1e-9;
        seam = { jump: Math.abs(x[0] - x[x.length - 1]), median: med, p99: p95 };
    }
    return { dur: x.length / sr, peak: pk, rms: Math.sqrt(ss / x.length), dc: dc / x.length, clips, bands, centroid: tot ? cen / tot : 0, phone: aTot ? aSpk / aTot : 0, seam };
}
