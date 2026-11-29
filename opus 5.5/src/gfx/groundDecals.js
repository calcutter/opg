// Small ground decals baked into the ground chunks by world/GroundBaker.js (never added as game objects).
// buildGroundDecals() -> { [kind]: Canvas[] } ; every canvas is drawn centred on its anchor point.
import { makeCanvas, makeRng, blobPath, shade, circle, ellipse, softShadow, grain } from './util.js';

function tuftCanvas(seed, light, dark, w = 22, h = 18, n = 11) {
    const [c, ctx] = makeCanvas(w, h);
    const r = makeRng(seed);
    ctx.lineCap = 'round';
    for (let i = 0; i < n; i++) {
        const x = w / 2 + r.float(-w * 0.28, w * 0.28), y = h - 3 + r.float(-1.5, 1.5);
        const a = -Math.PI / 2 + r.float(-0.85, 0.85), l = r.float(h * 0.35, h * 0.75);
        ctx.strokeStyle = i % 3 === 0 ? dark : light; ctx.lineWidth = r.float(1, 1.6); ctx.globalAlpha = r.float(0.75, 1);
        ctx.beginPath(); ctx.moveTo(x, y);
        ctx.quadraticCurveTo(x + Math.cos(a) * l * 0.5, y + Math.sin(a) * l * 0.6, x + Math.cos(a) * l, y + Math.sin(a) * l);
        ctx.stroke();
    }
    ctx.globalAlpha = 1;
    return c;
}

function pebblesCanvas(seed, cols, n = 5, size = 22) {
    const [c, ctx] = makeCanvas(size, size);
    const r = makeRng(seed);
    for (let i = 0; i < n; i++) {
        const x = size / 2 + r.float(-size * 0.3, size * 0.3), y = size / 2 + r.float(-size * 0.3, size * 0.3);
        const rr = r.float(1.2, 2.8), base = r.pick(cols);
        ellipse(ctx, x + 0.6, y + 0.9, rr * 1.05, rr * 0.8, 'rgba(0,0,0,0.3)');
        blobPath(ctx, x, y, rr, rr * r.float(0.65, 0.9), r, 0.15, 8, r.float(0, 3));
        ctx.fillStyle = base; ctx.fill();
        ctx.fillStyle = shade(base, 0.35); ctx.fillRect(Math.round(x - rr * 0.4), Math.round(y - rr * 0.5), 1, 1);
    }
    return c;
}

function flowersCanvas(seed, petals, n = 6, size = 24) {
    const [c, ctx] = makeCanvas(size, size);
    const r = makeRng(seed);
    for (let i = 0; i < n; i++) {
        const x = Math.round(size / 2 + r.float(-size * 0.32, size * 0.32)), y = Math.round(size / 2 + r.float(-size * 0.32, size * 0.32));
        ctx.fillStyle = '#3f5726'; ctx.fillRect(x, y + 1, 1, 3);
        ctx.fillStyle = r.pick(petals);
        ctx.fillRect(x - 1, y, 3, 1); ctx.fillRect(x, y - 1, 1, 3);
        ctx.fillStyle = '#f2d24a'; ctx.fillRect(x, y, 1, 1);
    }
    return c;
}

function leavesCanvas(seed, cols, n = 6, size = 26) {
    const [c, ctx] = makeCanvas(size, size);
    const r = makeRng(seed);
    for (let i = 0; i < n; i++) {
        const x = size / 2 + r.float(-size * 0.3, size * 0.3), y = size / 2 + r.float(-size * 0.3, size * 0.3);
        const col = r.pick(cols), rot = r.float(0, Math.PI);
        ellipse(ctx, x + 0.5, y + 0.8, 3, 1.6, 'rgba(0,0,0,0.25)', rot);
        ellipse(ctx, x, y, 3, 1.6, col, rot);
        ctx.strokeStyle = shade(col, -0.3); ctx.lineWidth = 0.6;
        ctx.beginPath(); ctx.moveTo(x - Math.cos(rot) * 2.6, y - Math.sin(rot) * 2.6); ctx.lineTo(x + Math.cos(rot) * 2.6, y + Math.sin(rot) * 2.6); ctx.stroke();
    }
    return c;
}

function needlesCanvas(seed, size = 28) {
    const [c, ctx] = makeCanvas(size, size);
    const r = makeRng(seed);
    for (let i = 0; i < 26; i++) {
        const x = size / 2 + r.float(-size * 0.4, size * 0.4), y = size / 2 + r.float(-size * 0.4, size * 0.4);
        const a = r.float(0, Math.PI), l = r.float(2.5, 4.5);
        ctx.strokeStyle = r.pick(['#7a6040', '#6a5236', '#8a7048', '#5a4a30']); ctx.globalAlpha = r.float(0.6, 0.95); ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); ctx.stroke();
    }
    ctx.globalAlpha = 1;
    return c;
}

function coneCanvas(seed) {
    const [c, ctx] = makeCanvas(14, 14);
    const r = makeRng(seed);
    const rot = r.float(0, Math.PI);
    ellipse(ctx, 7.6, 8, 4.2, 2.6, 'rgba(0,0,0,0.3)', rot);
    ellipse(ctx, 7, 7, 4, 2.4, '#6a4a2a', rot);
    for (let k = -2; k <= 2; k++) {
        ctx.fillStyle = k % 2 ? '#8a6438' : '#4e361e';
        ctx.fillRect(Math.round(7 + Math.cos(rot) * k * 1.4), Math.round(7 + Math.sin(rot) * k * 1.4), 1, 1);
    }
    return c;
}

function twigCanvas(seed) {
    const [c, ctx] = makeCanvas(30, 30);
    const r = makeRng(seed);
    const a = r.float(0, Math.PI), l = r.float(9, 13);
    const x0 = 15 - Math.cos(a) * l, y0 = 15 - Math.sin(a) * l, x1 = 15 + Math.cos(a) * l, y1 = 15 + Math.sin(a) * l;
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(0,0,0,0.3)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x0 + 1, y0 + 1); ctx.lineTo(x1 + 1, y1 + 1); ctx.stroke();
    ctx.strokeStyle = '#5e4630'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
    const t = r.float(0.3, 0.7), bx = x0 + (x1 - x0) * t, by = y0 + (y1 - y0) * t, ba = a + r.pick([-0.7, 0.7]);
    ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(bx + Math.cos(ba) * 5, by + Math.sin(ba) * 5); ctx.stroke();
    return c;
}

function mossCanvas(seed, size = 26) {
    const [c, ctx] = makeCanvas(size, size);
    const r = makeRng(seed);
    for (let i = 0; i < 5; i++) {
        blobPath(ctx, size / 2 + r.float(-6, 6), size / 2 + r.float(-6, 6), r.float(2, 5), r.float(1.5, 3.5), r, 0.4, 9, r.float(0, 3));
        ctx.fillStyle = r.pick(['rgba(96,124,58,0.75)', 'rgba(80,108,48,0.7)', 'rgba(116,140,70,0.6)']); ctx.fill();
    }
    return c;
}

// Soft worn spot (lighter/darker smudge) for dirt roads.
function smudgeCanvas(seed, rgb, a, size = 40) {
    const [c, ctx] = makeCanvas(size, size);
    const r = makeRng(seed);
    for (let i = 0; i < 4; i++) {
        const x = size / 2 + r.float(-7, 7), y = size / 2 + r.float(-7, 7), rr = r.float(6, 11);
        const g = ctx.createRadialGradient(x, y, 0, x, y, rr);
        g.addColorStop(0, `rgba(${rgb},${a})`); g.addColorStop(1, `rgba(${rgb},0)`);
        ctx.fillStyle = g; ctx.fillRect(0, 0, size, size);
    }
    return c;
}

// Rock outcrop that sits on the cliff edge (top-down, lit from top-left).
function outcropCanvas(seed, size) {
    const [c, ctx] = makeCanvas(size, size);
    const r = makeRng(seed);
    const m = size / 2, R = size * 0.38;
    const base = r.pick(['#77736a', '#6e6b64', '#807b70']);
    softShadow(ctx, (x) => blobPath(x, m + size * 0.07, m + size * 0.09, R, R * 0.8, makeRng(seed), 0.22, 10), size * 0.12, 0.55);
    blobPath(ctx, m, m, R, R * 0.8, makeRng(seed), 0.22, 10);
    ctx.fillStyle = shade(base, -0.45); ctx.fill();
    ctx.save(); ctx.clip();
    blobPath(ctx, m - R * 0.1, m - R * 0.14, R * 0.88, R * 0.66, r, 0.25, 9, r.float(-0.4, 0.4));
    ctx.fillStyle = base; ctx.fill();
    blobPath(ctx, m - R * 0.32, m - R * 0.34, R * 0.48, R * 0.32, r, 0.3, 8, r.float(-0.4, 0.4));
    ctx.fillStyle = shade(base, 0.2); ctx.fill();
    ctx.strokeStyle = shade(base, -0.55); ctx.lineWidth = 1.2;
    for (let i = 0; i < 2; i++) {
        let x = m + r.float(-R * 0.5, R * 0.5), y = m + r.float(-R * 0.5, R * 0.5);
        ctx.beginPath(); ctx.moveTo(x, y);
        for (let k = 0; k < 3; k++) { x += r.float(-R * 0.35, R * 0.35); y += r.float(-R * 0.35, R * 0.35); ctx.lineTo(x, y); }
        ctx.stroke();
    }
    for (let i = 0; i < 3; i++) {
        blobPath(ctx, m + r.float(-R * 0.6, R * 0.6), m + r.float(-R * 0.2, R * 0.6), R * r.float(0.12, 0.25), R * r.float(0.08, 0.16), r, 0.4, 8);
        ctx.fillStyle = 'rgba(90,118,56,0.7)'; ctx.fill();
    }
    if (r.chance(0.4)) { // a dusting of snow on the lit top
        blobPath(ctx, m - R * 0.3, m - R * 0.38, R * 0.4, R * 0.2, r, 0.35, 9, r.float(-0.3, 0.3));
        ctx.fillStyle = 'rgba(226,232,238,0.85)'; ctx.fill();
    }
    ctx.restore();
    grain(ctx, 0, 0, size, size, makeRng(seed + 7), 10);
    return c;
}

export function buildGroundDecals() {
    const D = {};
    D.tuft = [0, 1, 2, 3].map((i) => tuftCanvas(7100 + i, i % 2 ? '#86a64e' : '#7b9a48', '#4c6a2c'));
    D.tuftDark = [0, 1].map((i) => tuftCanvas(7200 + i, '#6a8a42', '#33481f', 20, 16, 9));
    D.tuftDry = [0, 1].map((i) => tuftCanvas(7250 + i, '#a8a060', '#6e6a38', 20, 15, 9));
    D.pebbles = [0, 1, 2].map((i) => pebblesCanvas(7300 + i, ['#9a958a', '#87827a', '#aaa498', '#7b766d'], 4 + i));
    D.pebblesSand = [0, 1].map((i) => pebblesCanvas(7350 + i, ['#a59d8c', '#8c8578', '#bab2a0'], 5));
    D.flowers = [
        flowersCanvas(7400, ['#f1efe4', '#e8e4f0']),
        flowersCanvas(7401, ['#f6e070', '#f1efe4']),
        flowersCanvas(7402, ['#a888c8', '#88a0d8', '#f1efe4']),
        flowersCanvas(7403, ['#d86a6a', '#f1efe4', '#f6e070'])
    ];
    D.leaves = [0, 1, 2].map((i) => leavesCanvas(7500 + i, ['#a8602a', '#c08a30', '#8a5a2a', '#b0702c', '#7a6a2a'], 5 + i));
    D.needles = [0, 1].map((i) => needlesCanvas(7600 + i));
    D.cone = [0, 1].map((i) => coneCanvas(7650 + i));
    D.twig = [0, 1, 2].map((i) => twigCanvas(7700 + i));
    D.moss = [0, 1].map((i) => mossCanvas(7800 + i));
    D.wearLight = [0, 1].map((i) => smudgeCanvas(7900 + i, '176,150,110', 0.22));
    D.wearDark = [0, 1].map((i) => smudgeCanvas(7950 + i, '70,50,30', 0.2));
    D.outcrop = [0, 1, 2, 3, 4, 5].map((i) => outcropCanvas(8000 + i, i < 3 ? 96 : 72));
    // single round pebble used as "stepping stone" in gravel/sand
    D.stone = [0, 1].map((i) => { const [c, ctx] = makeCanvas(12, 12); circle(ctx, 6.5, 7, 4, 'rgba(0,0,0,0.3)'); circle(ctx, 6, 6, 4, i ? '#8f897c' : '#9e998e'); ctx.fillStyle = '#c0bbb0'; ctx.fillRect(4, 4, 2, 1); return c; });
    return D;
}
