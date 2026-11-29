// Ground tileset 'tiles': 48×48 frames, 16 columns (2 rows), indices per TILE in constants.js.
// Seamlessness strategy: every tile family (grass, dirt, stone, water, cliff…) shares one periodic base layer
// (noise / blades / cobble layout wrapped at 48 px) so variants join without seams; variants differ only in
// accents kept away from the tile border.
import { TILE, TILE_SIZE } from '../game/constants.js';
import { makeCanvas, makeRng, makePeriodicFbm, hex2rgb, wrapped, grain, circle, ellipse, blobPath, shade } from './util.js';

const S = TILE_SIZE;

function baseNoise(ctx, ox, oy, colorA, colorB, fbm, contrast = 1, bias = 0) {
    const A = hex2rgb(colorA), B = hex2rgb(colorB);
    const img = ctx.createImageData(S, S);
    const d = img.data;
    for (let y = 0; y < S; y++) {
        for (let x = 0; x < S; x++) {
            let t = (fbm(x / S, y / S) - 0.5) * contrast + 0.5 + bias;
            t = t < 0 ? 0 : t > 1 ? 1 : t;
            const i = (y * S + x) * 4;
            d[i] = A[0] + (B[0] - A[0]) * t; d[i + 1] = A[1] + (B[1] - A[1]) * t; d[i + 2] = A[2] + (B[2] - A[2]) * t; d[i + 3] = 255;
        }
    }
    ctx.putImageData(img, ox, oy);
}

// Grass blades: tiny 1px strokes, wrapped. Same seed → identical shared layer for all grass variants.
function blades(ctx, rng, count, light, dark) {
    for (let i = 0; i < count; i++) {
        const x = rng.float(0, S), y = rng.float(0, S);
        const len = rng.int(2, 4);
        const lean = rng.float(-0.6, 0.6);
        const col = rng.chance(0.55) ? light : dark;
        const a = rng.float(0.35, 0.8);
        wrapped(S, x, y, 4, (xx, yy) => {
            ctx.fillStyle = col; ctx.globalAlpha = a;
            for (let k = 0; k < len; k++) ctx.fillRect(Math.round(xx + lean * k), Math.round(yy - k), 1, 1);
        });
    }
    ctx.globalAlpha = 1;
}

function tuft(ctx, x, y, rng, light, dark, n = 7) {
    for (let i = 0; i < n; i++) {
        const a = -Math.PI / 2 + rng.float(-0.9, 0.9);
        const len = rng.float(3, 6);
        ctx.strokeStyle = i % 2 ? light : dark; ctx.lineWidth = 1;
        ctx.globalAlpha = 0.85;
        ctx.beginPath(); ctx.moveTo(x + rng.float(-2, 2), y);
        ctx.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len); ctx.stroke();
    }
    ctx.globalAlpha = 1;
}

function pebble(ctx, x, y, r, rng, base) {
    blobPath(ctx, x, y, r, r * rng.float(0.65, 0.9), rng, 0.15, 8, rng.float(0, 3));
    ctx.fillStyle = shade(base, -0.3); ctx.fill();
    blobPath(ctx, x - 0.4, y - 0.5, r * 0.85, r * 0.65, rng, 0.1, 8, 0);
    ctx.fillStyle = base; ctx.fill();
    ctx.fillStyle = shade(base, 0.35); ctx.fillRect(Math.round(x - r * 0.4), Math.round(y - r * 0.45), 1, 1);
}

// Wrapped Voronoi: returns per-pixel {d1, d2, id} arrays for a set of points in an S×S periodic domain.
function voronoi(points) {
    const n = S * S;
    const d1 = new Float32Array(n), d2 = new Float32Array(n), id = new Uint8Array(n);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
        let a = 1e9, b = 1e9, ai = 0;
        for (let p = 0; p < points.length; p++) {
            let dx = Math.abs(x + 0.5 - points[p][0]), dy = Math.abs(y + 0.5 - points[p][1]);
            if (dx > S / 2) dx = S - dx; if (dy > S / 2) dy = S - dy;
            const dd = Math.sqrt(dx * dx * (points[p][2] || 1) + dy * dy);
            if (dd < a) { b = a; a = dd; ai = p; } else if (dd < b) b = dd;
        }
        const i = y * S + x; d1[i] = a; d2[i] = b; id[i] = ai;
    }
    return { d1, d2, id };
}

const smoothEdge = (e) => { const t = Math.min(1, Math.max(0, (e - 1) / 9)); return t * t * (3 - 2 * t); };

export function buildTiles() {
    const COLS = 16;
    const count = Math.max(...Object.values(TILE)) + 1;
    const rows = Math.ceil(count / COLS);
    const [c, ctx] = makeCanvas(COLS * S, rows * S);
    const at = (idx) => [(idx % COLS) * S, Math.floor(idx / COLS) * S];
    const tile = (idx, fn) => {
        const [ox, oy] = at(idx);
        ctx.save(); ctx.beginPath(); ctx.rect(ox, oy, S, S); ctx.clip(); ctx.translate(ox, oy);
        fn(ctx, ox, oy);
        ctx.restore();
    };

    // ---- grass family ----
    const grassFbm = makePeriodicFbm(101, 4, 4, 0.55);
    const grassBase = (ctx2, ox, oy, a, b, bl, bd, seed = 7) => {
        baseNoise(ctx2, ox, oy, a, b, grassFbm, 1.6);
        blades(ctx2, makeRng(seed), 150, bl, bd);
    };
    const GA = '#4a6830', GB = '#5c7c3a', GL = '#7b9a50', GD = '#344c26';
    const grassVariant = (idx, accent) => tile(idx, (t, ox, oy) => {
        grassBase(t, ox, oy, GA, GB, GL, GD);
        accent(t, makeRng(1000 + idx));
    });
    grassVariant(TILE.GRASS0, () => {});
    grassVariant(TILE.GRASS1, (t, r) => { for (let i = 0; i < 3; i++) tuft(t, r.float(8, 40), r.float(10, 42), r, GL, GD); });
    grassVariant(TILE.GRASS2, (t, r) => {
        // soft lighter clover patch
        const g = t.createRadialGradient(24, 24, 1, 24, 24, 16);
        g.addColorStop(0, 'rgba(140,170,90,0.18)'); g.addColorStop(1, 'rgba(140,170,90,0)');
        t.fillStyle = g; t.fillRect(0, 0, S, S);
        for (let i = 0; i < 10; i++) {
            const x = r.float(12, 36), y = r.float(12, 36);
            for (let k = 0; k < 3; k++) circle(t, x + Math.cos(k * 2.1) * 1.3, y + Math.sin(k * 2.1) * 1.3, 1.2, '#6f9446');
        }
    });
    grassVariant(TILE.GRASS3, (t, r) => {
        for (let i = 0; i < 3; i++) pebble(t, r.float(8, 40), r.float(8, 40), r.float(1.5, 2.6), r, '#8d8a80');
        tuft(t, r.float(10, 38), r.float(12, 40), r, GL, GD, 5);
    });

    // dark grass / forest floor (needles, moss)
    const DA = '#384e28', DB = '#455e30', DL = '#5c7840', DD = '#28391e';
    const darkVariant = (idx, accent) => tile(idx, (t, ox, oy) => {
        grassBase(t, ox, oy, DA, DB, DL, DD, 9);
        // pine needles (wrapped, shared)
        const rn = makeRng(55);
        for (let i = 0; i < 40; i++) {
            const x = rn.float(0, S), y = rn.float(0, S), a = rn.float(0, Math.PI), l = rn.float(2, 4);
            wrapped(S, x, y, 5, (xx, yy) => {
                t.strokeStyle = rn.chance(0.5) ? '#6d5a3a' : '#5a4a30'; t.globalAlpha = 0.6; t.lineWidth = 1;
                t.beginPath(); t.moveTo(xx, yy); t.lineTo(xx + Math.cos(a) * l, yy + Math.sin(a) * l); t.stroke();
            });
        }
        t.globalAlpha = 1;
        accent(t, makeRng(2000 + idx));
    });
    darkVariant(TILE.GRASS_DARK0, () => {});
    darkVariant(TILE.GRASS_DARK1, (t, r) => {
        for (let i = 0; i < 2; i++) { const x = r.float(10, 38), y = r.float(10, 38); ellipse(t, x, y, 4, 2.5, 'rgba(110,80,50,0.55)', r.float(0, 3)); }
        tuft(t, r.float(12, 36), r.float(14, 38), r, DL, DD, 6);
    });

    // flowers
    const flowerVariant = (idx, colors) => tile(idx, (t, ox, oy) => {
        grassBase(t, ox, oy, GA, GB, GL, GD);
        const r = makeRng(3000 + idx);
        for (let i = 0; i < 9; i++) {
            const x = r.float(6, 42), y = r.float(6, 42);
            const col = r.pick(colors);
            t.fillStyle = '#3f5726'; t.fillRect(Math.round(x), Math.round(y + 1), 1, 2);
            for (let k = 0; k < 4; k++) t.fillStyle = col, t.fillRect(Math.round(x + [-1, 1, 0, 0][k]), Math.round(y + [0, 0, -1, 1][k]), 1, 1);
            t.fillStyle = '#f2d24a'; t.fillRect(Math.round(x), Math.round(y), 1, 1);
        }
    });
    flowerVariant(TILE.FLOWERS0, ['#f1efe4', '#e8e4f0', '#f6f0c8']);
    flowerVariant(TILE.FLOWERS1, ['#a888c8', '#d86a6a', '#f1efe4', '#88a0d8']);

    // ---- dirt family ----
    const dirtFbm = makePeriodicFbm(202, 4, 4, 0.6);
    const RA = '#7a5d3e', RB = '#94744e';
    const dirtBase = (t, ox, oy, a = RA, b = RB) => {
        baseNoise(t, ox, oy, a, b, dirtFbm, 1.5);
        const r = makeRng(33);
        for (let i = 0; i < 70; i++) {
            const x = r.float(0, S), y = r.float(0, S), col = r.chance(0.5) ? '#5e462e' : '#ab8c64';
            wrapped(S, x, y, 1, (xx, yy) => { t.fillStyle = col; t.globalAlpha = 0.6; t.fillRect(Math.round(xx), Math.round(yy), 1, 1); });
        }
        t.globalAlpha = 1;
    };
    tile(TILE.DIRT0, (t, ox, oy) => { dirtBase(t, ox, oy); const r = makeRng(4006); for (let i = 0; i < 3; i++) pebble(t, r.float(8, 40), r.float(8, 40), r.float(1.4, 2.4), r, '#9c9284'); });
    tile(TILE.DIRT1, (t, ox, oy) => {
        dirtBase(t, ox, oy); const r = makeRng(4007);
        // damp darker patch (interior only)
        const g = t.createRadialGradient(24, 26, 2, 24, 26, 20);
        g.addColorStop(0, 'rgba(70,50,32,0.18)'); g.addColorStop(1, 'rgba(70,50,32,0)');
        t.fillStyle = g; t.fillRect(0, 0, S, S);
        for (let i = 0; i < 3; i++) pebble(t, r.float(8, 40), r.float(8, 40), r.float(1, 1.6), r, '#8f877a');
        pebble(t, r.float(10, 38), r.float(10, 38), 2, r, '#a09684');
    });
    tile(TILE.DIRT2, (t, ox, oy) => {
        dirtBase(t, ox, oy); const r = makeRng(4008);
        tuft(t, r.float(10, 38), r.float(14, 40), r, '#7f9a48', '#4e6a2c', 6);
        for (let i = 0; i < 5; i++) pebble(t, r.float(6, 42), r.float(6, 42), r.float(1, 1.8), r, '#8f877a');
    });
    tile(TILE.MUD0, (t, ox, oy) => {
        dirtBase(t, ox, oy, '#4f3a26', '#614832');
        const r = makeRng(4009);
        blobPath(t, 24, 25, 11, 7, r, 0.3, 12, r.float(0, 3));
        t.fillStyle = 'rgba(40,30,22,0.75)'; t.fill();
        blobPath(t, 22, 23, 6, 3, r, 0.3, 10, 0.3);
        t.fillStyle = 'rgba(150,160,170,0.35)'; t.fill(); // wet sheen
        t.fillStyle = 'rgba(220,225,230,0.5)'; t.fillRect(18, 21, 3, 1);
    });
    tile(TILE.GRAVEL0, (t, ox, oy) => {
        dirtBase(t, ox, oy, '#6e6558', '#83796a');
        const r = makeRng(66);
        for (let i = 0; i < 46; i++) {
            const x = r.float(0, S), y = r.float(0, S), rr = r.float(1, 2.2), base = r.pick(['#9a958a', '#87827a', '#aaa498', '#7b766d']);
            const rs = r.next() * 1e9 | 0;
            wrapped(S, x, y, 3, (xx, yy) => pebble(t, xx, yy, rr, makeRng(rs), base));
        }
    });
    tile(TILE.SAND0, (t, ox, oy) => {
        baseNoise(t, ox, oy, '#8e7e5e', '#a08f6c', dirtFbm, 1.2);
        const r = makeRng(77);
        for (let i = 0; i < 60; i++) {
            const x = r.float(0, S), y = r.float(0, S), col = r.chance(0.5) ? '#75664a' : '#b4a682';
            wrapped(S, x, y, 1, (xx, yy) => { t.fillStyle = col; t.fillRect(Math.round(xx), Math.round(yy), 1, 1); });
        }
        for (let i = 0; i < 4; i++) pebble(t, r.float(8, 40), r.float(8, 40), r.float(1.2, 2), r, '#9d9688');
    });

    // ---- stone plaza: wrapped voronoi cobbles (shared layout) ----
    const cr = makeRng(88);
    const pts = [];
    for (let gy = 0; gy < 4; gy++) for (let gx = 0; gx < 4; gx++) pts.push([(gx + 0.5 + cr.float(-0.25, 0.25)) * 12 + (gy % 2) * 6, (gy + 0.5 + cr.float(-0.2, 0.2)) * 12, 1]);
    pts.forEach((p) => { p[0] = ((p[0] % S) + S) % S; });
    const vor = voronoi(pts);
    const stoneCols = pts.map(() => cr.float(-0.12, 0.12));
    const stoneFbm = makePeriodicFbm(303, 6, 3, 0.5);
    const cobbles = (t, ox, oy, mossy) => {
        const img = t.createImageData(S, S); const d = img.data;
        const base = hex2rgb('#8b8a84'), mortar = hex2rgb(mossy ? '#4f5a36' : '#4c4943');
        for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
            const i = y * S + x, edge = vor.d2[i] - vor.d1[i];
            const n = stoneFbm(x / S, y / S) - 0.5;
            const k = 1 + stoneCols[vor.id[i]] + n * 0.25 - Math.max(0, vor.d1[i] - 3) * 0.012;
            let r = base[0] * k, g = base[1] * k, b = base[2] * k;
            if (edge < 1.6) { r = mortar[0]; g = mortar[1]; b = mortar[2]; }
            else if (edge < 2.8) { r *= 0.8; g *= 0.8; b *= 0.8; } // bevel
            const o = i * 4; d[o] = r; d[o + 1] = g; d[o + 2] = b; d[o + 3] = 255;
        }
        t.putImageData(img, ox, oy);
    };
    tile(TILE.STONE0, (t, ox, oy) => { cobbles(t, ox, oy, false); });
    tile(TILE.STONE1, (t, ox, oy) => {
        cobbles(t, ox, oy, true);
        const r = makeRng(5010);
        t.strokeStyle = 'rgba(40,38,34,0.7)'; t.lineWidth = 1;
        t.beginPath(); t.moveTo(18, 20); t.lineTo(22, 24); t.lineTo(21, 29); t.stroke();
        for (let i = 0; i < 4; i++) circle(t, r.float(10, 38), r.float(10, 38), r.float(1, 2), 'rgba(110,130,70,0.55)');
    });

    // ---- water (2 anim frames) ----
    const waterFbm = makePeriodicFbm(404, 3, 3, 0.5);
    const water = (idx, phase) => tile(idx, (t, ox, oy) => {
        baseNoise(t, ox, oy, '#2f5f7c', '#3f7898', (u, v) => waterFbm(u + phase * 0.25, v + phase * 0.125), 1.4);
        const r = makeRng(91);
        for (let i = 0; i < 9; i++) {
            const x = r.float(0, S), y = r.float(0, S), w = r.float(5, 11);
            const dx = phase * 6, dy = phase * 3;
            wrapped(S, x + dx, y + dy, 12, (xx, yy) => {
                t.strokeStyle = 'rgba(170,215,235,0.55)'; t.lineWidth = 1;
                t.beginPath(); t.moveTo(xx - w / 2, yy); t.quadraticCurveTo(xx, yy - 2, xx + w / 2, yy); t.stroke();
            });
        }
        for (let i = 0; i < 5; i++) {
            const x = r.float(0, S), y = r.float(0, S);
            wrapped(S, x - phase * 4, y + phase * 5, 2, (xx, yy) => { t.fillStyle = 'rgba(225,245,255,0.7)'; t.fillRect(Math.round(xx), Math.round(yy), 2, 1); });
        }
    });
    water(TILE.WATER0, 0);
    water(TILE.WATER1, 1);

    // ---- cliff: lit periodic heightmap (fake normals) + ridged cracks; CLIFF1 adds interior snow ----
    const hF = makePeriodicFbm(505, 2, 4, 0.5);
    const crackF = makePeriodicFbm(507, 2, 2, 0.4);
    const H = new Float32Array(S * S), CR = new Float32Array(S * S);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { H[y * S + x] = hF(x / S, y / S); CR[y * S + x] = crackF(x / S, y / S); }
    const cliff = (t, ox, oy, snow) => {
        const img = t.createImageData(S, S); const d = img.data;
        const rock = hex2rgb('#6e6a62'), rockHi = hex2rgb('#9c978c'), rockLo = hex2rgb('#393734');
        for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
            const i = y * S + x;
            const hx = H[y * S + (x + 1) % S] - H[y * S + (x + S - 1) % S];
            const hy = H[((y + 1) % S) * S + x] - H[((y + S - 1) % S) * S + x];
            let l = (hx + hy) * 7; // light from top-left: slopes rising to the right/down face the light
            l = Math.round(l * 2.5) / 2.5; // stylised facets
            l = Math.max(-1, Math.min(1, l));
            const hgt = H[i];
            let r, g, b;
            if (l >= 0) { r = rock[0] + (rockHi[0] - rock[0]) * l; g = rock[1] + (rockHi[1] - rock[1]) * l; b = rock[2] + (rockHi[2] - rock[2]) * l; }
            else { r = rock[0] + (rockLo[0] - rock[0]) * -l; g = rock[1] + (rockLo[1] - rock[1]) * -l; b = rock[2] + (rockLo[2] - rock[2]) * -l; }
            const k = 0.8 + hgt * 0.45; r *= k; g *= k; b *= k;
            // cracks
            const cr = Math.abs(CR[i] - 0.5);
            if (cr < 0.02) { const k2 = 0.82 + cr * 9; r *= k2; g *= k2; b *= k2; } // faint fissure shading
            // moss in low hollows
            if (hgt < 0.4) { const m = Math.min(1, (0.4 - hgt) * 6) * 0.6; r += (78 - r) * m; g += (100 - g) * m; b += (54 - b) * m; }
            if (snow) {
                // one soft drift per tile, broken up by the heightmap, fading out well before the edges
                const dx = (x - 26) / 17, dy = (y - 22) / 13;
                const rad = 1 - Math.sqrt(dx * dx + dy * dy);
                const m = smoothEdge(Math.min(x, S - 1 - x, y, S - 1 - y));
                const a = Math.min(1, Math.max(0, (rad * 1.5 + (hgt - 0.5) * 1.4) * 2.5)) * m * (l >= 0 ? 0.92 : 0.7);
                r += (222 - r) * a; g += (228 - g) * a; b += (236 - b) * a;
            }
            const o = i * 4; d[o] = r; d[o + 1] = g; d[o + 2] = b; d[o + 3] = 255;
        }
        t.putImageData(img, ox, oy);
    };
    const fissures = (t, seed) => {
        const r = makeRng(seed);
        for (let i = 0; i < 2; i++) {
            let x = r.float(10, 38), y = r.float(10, 38);
            t.beginPath(); t.moveTo(x, y);
            for (let k = 0; k < 4; k++) { x += r.float(-6, 6); y += r.float(-6, 6); t.lineTo(Math.max(4, Math.min(44, x)), Math.max(4, Math.min(44, y))); }
            t.strokeStyle = 'rgba(30,28,26,0.7)'; t.lineWidth = 1.2; t.stroke();
            t.translate(1, 1); t.strokeStyle = 'rgba(200,196,186,0.25)'; t.lineWidth = 1; t.stroke(); t.translate(-1, -1);
        }
    };
    tile(TILE.CLIFF0, (t, ox, oy) => { cliff(t, ox, oy, false); fissures(t, 61); });
    tile(TILE.CLIFF1, (t, ox, oy) => { cliff(t, ox, oy, true); });

    // subtle grain over everything except water (keeps water smooth)
    const gr = makeRng(999);
    for (let i = 0; i < count; i++) {
        if (i === TILE.WATER0 || i === TILE.WATER1 || i === TILE.CLIFF0 || i === TILE.CLIFF1) continue;
        const [ox, oy] = at(i);
        grain(ctx, ox, oy, S, S, gr, 7);
    }
    return c;
}

// Large seamless (periodic) rugged mountain-rock texture used by world/GroundBaker.js for the cliff border,
// so the rock does not visibly repeat every 48 px. Wrapped Voronoi rock chunks, each shaded as a faceted
// pyramid lit from the top-left, separated by dark crevices, with moss in low cracks and rare snow.
export function buildCliffRock(size = 384) {
    const [c, ctx] = makeCanvas(size, size);
    const r = makeRng(5150);
    const G = 9, cell = size / G;
    const pts = [];
    for (let gy = 0; gy < G; gy++) for (let gx = 0; gx < G; gx++) {
        const n = r.chance(0.3) ? 2 : 1;
        for (let k = 0; k < n; k++) {
            pts.push({
                x: (gx + r.float(0.1, 0.9)) * cell, y: (gy + r.float(0.1, 0.9)) * cell,
                h: r.next(), tone: r.float(-0.09, 0.09), rot: r.float(0, Math.PI * 2), facets: r.int(3, 5),
                snow: r.chance(0.07), squash: r.float(0.75, 1.3), tilt: r.float(0.6, 1.2)
            });
        }
    }
    const grid = Array.from({ length: G * G }, () => []);
    pts.forEach((p, i) => grid[Math.floor(p.y / cell) * G + Math.floor(p.x / cell)].push(i));
    const fine = makePeriodicFbm(5151, 8, 3, 0.55);
    const big = makePeriodicFbm(5152, 3, 2, 0.5);
    const img = ctx.createImageData(size, size), d = img.data;
    const rock = hex2rgb('#74706a'), hi = hex2rgb('#b4aea2'), lo = hex2rgb('#2e2b28'), moss = hex2rgb('#4e6436');
    const LX = -Math.SQRT1_2, LY = -Math.SQRT1_2; // light comes from the top-left
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
        const gx = Math.floor(x / cell), gy = Math.floor(y / cell);
        let d1 = 1e9, d2 = 1e9, best = -1, bdx = 0, bdy = 0;
        for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
            const list = grid[((gy + oy + G) % G) * G + ((gx + ox + G) % G)];
            for (let k = 0; k < list.length; k++) {
                const p = pts[list[k]];
                let dx = x + 0.5 - p.x, dy = y + 0.5 - p.y;
                if (dx > size / 2) dx -= size; else if (dx < -size / 2) dx += size;
                if (dy > size / 2) dy -= size; else if (dy < -size / 2) dy += size;
                const dd = Math.sqrt(dx * dx * p.squash + dy * dy / p.squash);
                if (dd < d1) { d2 = d1; d1 = dd; best = list[k]; bdx = dx; bdy = dy; } else if (dd < d2) d2 = dd;
            }
        }
        const p = pts[best];
        const u = x / size, v = y / size;
        const nf = fine(u, v) - 0.5, nb = big(u, v) - 0.5;
        const edge = d2 - d1;
        // pyramid facet: quantise the direction from the chunk's peak into a few sectors; each sector is a plane
        const ang = Math.atan2(bdy, bdx) - p.rot;
        const sec = Math.floor(((ang / (Math.PI * 2)) % 1 + 1) % 1 * p.facets);
        const sa = p.rot + (sec + 0.5) / p.facets * Math.PI * 2;
        const dist = Math.min(1, Math.hypot(bdx, bdy) / (cell * 0.35));
        let l = (Math.cos(sa) * LX + Math.sin(sa) * LY) * p.tilt * (0.35 + 0.65 * dist) + nf * 0.5;
        l = Math.max(-1, Math.min(1, l));
        let R, Gc, B;
        if (l >= 0) { R = rock[0] + (hi[0] - rock[0]) * l; Gc = rock[1] + (hi[1] - rock[1]) * l; B = rock[2] + (hi[2] - rock[2]) * l; }
        else { R = rock[0] + (lo[0] - rock[0]) * -l * 0.8; Gc = rock[1] + (lo[1] - rock[1]) * -l * 0.8; B = rock[2] + (lo[2] - rock[2]) * -l * 0.8; }
        const k = 1 + p.tone + nb * 0.22 + (p.h - 0.5) * 0.2;
        R *= k; Gc *= k; B *= k;
        // crevices between chunks
        if (edge < 3) { const kk = 0.28 + edge * 0.1; R *= kk; Gc *= kk; B *= kk; }
        // moss in low crevices
        if (p.h < 0.5 && edge < 8) { const m = (1 - edge / 8) * (0.5 - p.h) * 1.4; R += (moss[0] - R) * m; Gc += (moss[1] - Gc) * m; B += (moss[2] - B) * m; }
        // rare snow on the lit facets of a few high chunks
        if (p.snow && l > 0.15 && edge > 3) {
            const a = Math.min(1, (l - 0.15) * 3 + nf) * 0.85;
            if (a > 0) { R += (226 - R) * a; Gc += (232 - Gc) * a; B += (240 - B) * a; }
        }
        const o = (y * size + x) * 4;
        d[o] = R; d[o + 1] = Gc; d[o + 2] = B; d[o + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    grain(ctx, 0, 0, size, size, makeRng(5153), 10);
    return c;
}
