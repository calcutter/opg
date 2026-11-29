// World props, weapons, pickups. All centre-origin unless noted.
import { makeCanvas, makeRng, draw, dome, ellipse, circle, limb, blobPath, shade, outlined, grain, roundRect, softShadow } from './util.js';

const OUT = '#14110d';

// ---------------- trees ----------------
// tree_pine / tree_oak 160×160 canopies (centre over trunk), drawn above the player (depth CANOPY).
export function drawPine(seed = 1) {
    const rng = makeRng(700 + seed);
    const c = draw(160, 160, (ctx) => {
        const cx = 80, cy = 80;
        softShadow(ctx, (x) => { x.beginPath(); x.arc(cx + 5, cy + 7, 50, 0, Math.PI * 2); }, 16, 0.3);
        // whorls from bottom (big, dark) to top (small, light); each branch = a tapered frond
        const whorls = [
            { r: 70, n: 22, col: '#1f3a2a' },
            { r: 58, n: 19, col: '#264430' },
            { r: 46, n: 16, col: '#2d4f36' },
            { r: 34, n: 13, col: '#355a3d' },
            { r: 22, n: 10, col: '#3f6645' },
            { r: 11, n: 7, col: '#4b734d' }
        ];
        const frond = (a, len, wid, col) => {
            const ex = cx + Math.cos(a) * len, ey = cy + Math.sin(a) * len;
            const nx = -Math.sin(a) * wid, ny = Math.cos(a) * wid;
            const mx = cx + Math.cos(a) * len * 0.55, my = cy + Math.sin(a) * len * 0.55;
            ctx.beginPath();
            ctx.moveTo(cx + nx * 0.3, cy + ny * 0.3);
            ctx.quadraticCurveTo(mx + nx, my + ny, ex, ey);
            ctx.quadraticCurveTo(mx - nx, my - ny, cx - nx * 0.3, cy - ny * 0.3);
            ctx.closePath();
            ctx.fillStyle = col; ctx.fill();
        };
        for (const W of whorls) {
            const rot = rng.float(0, Math.PI * 2);
            for (let i = 0; i < W.n; i++) {
                const a = rot + (i / W.n) * Math.PI * 2 + rng.float(-0.18, 0.18);
                const len = W.r * rng.float(0.78, 1.08), wid = Math.max(3, W.r * rng.float(0.13, 0.18));
                frond(a + 0.04, len, wid, shade(W.col, -0.4));          // shadow side
                frond(a, len * 0.97, wid * 0.85, W.col);
                // lit ridge + needle ticks
                ctx.strokeStyle = shade(W.col, 0.18, 0.55); ctx.lineWidth = 1;
                for (let k = 0.45; k < 0.95; k += 0.12) {
                    const px = cx + Math.cos(a) * len * k, py = cy + Math.sin(a) * len * k;
                    for (const sd of [-1, 1]) {
                        ctx.beginPath(); ctx.moveTo(px, py);
                        ctx.lineTo(px + Math.cos(a + sd * 0.7) * wid * 1.1, py + Math.sin(a + sd * 0.7) * wid * 1.1); ctx.stroke();
                    }
                }
            }
        }
        // top-left sky light
        const g = ctx.createRadialGradient(cx - 22, cy - 22, 2, cx - 10, cy - 10, 70);
        g.addColorStop(0, 'rgba(200,230,170,0.2)'); g.addColorStop(1, 'rgba(200,230,170,0)');
        ctx.globalCompositeOperation = 'source-atop'; ctx.fillStyle = g; ctx.fillRect(0, 0, 160, 160);
        ctx.globalCompositeOperation = 'source-over';
    });
    grain(c.getContext('2d'), 0, 0, 160, 160, rng, 10);
    return c;
}

export function drawOak(seed = 1) {
    const rng = makeRng(800 + seed);
    const c = draw(160, 160, (ctx) => {
        const cx = 80, cy = 80;
        softShadow(ctx, (x) => { x.beginPath(); x.arc(cx + 5, cy + 7, 50, 0, Math.PI * 2); }, 14, 0.28);
        const clumps = [];
        for (let i = 0; i < 16; i++) {
            const a = rng.float(0, Math.PI * 2), d = rng.float(10, 50);
            clumps.push([cx + Math.cos(a) * d, cy + Math.sin(a) * d, rng.float(17, 25)]);
        }
        clumps.push([cx, cy, 30]);
        // dark under-layer, then mid, then lit tops (offset to top-left)
        for (const [x, y, r] of clumps) { blobPath(ctx, x, y, r, r, rng, 0.12, 12); ctx.fillStyle = '#34502a'; ctx.fill(); }
        for (const [x, y, r] of clumps) { blobPath(ctx, x - 2, y - 2, r * 0.86, r * 0.86, rng, 0.14, 12); ctx.fillStyle = '#4b6e34'; ctx.fill(); }
        for (const [x, y, r] of clumps) {
            blobPath(ctx, x - 5, y - 5, r * 0.55, r * 0.5, rng, 0.2, 10);
            ctx.fillStyle = '#5f8640'; ctx.fill();
            blobPath(ctx, x - 7, y - 7, r * 0.25, r * 0.22, rng, 0.25, 8);
            ctx.fillStyle = '#7aa154'; ctx.fill();
        }
        // leaf speckles
        for (let i = 0; i < 260; i++) {
            const a = rng.float(0, Math.PI * 2), d = Math.sqrt(rng.next()) * 70;
            const x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d;
            ctx.fillStyle = rng.chance(0.5) ? 'rgba(140,180,90,0.5)' : 'rgba(30,50,25,0.45)';
            ctx.globalCompositeOperation = 'source-atop';
            ctx.fillRect(x | 0, y | 0, 2, 1);
        }
        ctx.globalCompositeOperation = 'source-over';
    });
    grain(c.getContext('2d'), 0, 0, 160, 160, rng, 10);
    return c;
}

export function drawTrunk() {
    const rng = makeRng(901);
    return draw(32, 32, (ctx) => {
        // roots
        for (let i = 0; i < 5; i++) {
            const a = rng.float(0, Math.PI * 2);
            limb(ctx, 16, 16, 16 + Math.cos(a) * 13, 16 + Math.sin(a) * 13, 4, '#4a3624');
            limb(ctx, 16, 16, 16 + Math.cos(a) * 12, 16 + Math.sin(a) * 12, 2.5, '#5e4630');
        }
        circle(ctx, 16, 16, 9, '#3a2a1c');
        dome(ctx, 16, 16, 8, 8, '#6a4e34', { light: 0.15, dark: -0.3 });
        // rings (stump-ish top)
        ctx.strokeStyle = 'rgba(40,28,18,0.5)'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(16, 16, 5, 0, Math.PI * 2); ctx.stroke();
        ctx.beginPath(); ctx.arc(16, 16, 2.5, 0, Math.PI * 2); ctx.stroke();
    });
}

export function drawShrub() {
    const rng = makeRng(911);
    const c = draw(56, 56, (ctx) => {
        softShadow(ctx, (x) => { x.beginPath(); x.arc(30, 31, 19, 0, Math.PI * 2); }, 6, 0.3);
        const cl = [];
        for (let i = 0; i < 7; i++) { const a = (i / 7) * Math.PI * 2 + rng.float(-0.3, 0.3); cl.push([28 + Math.cos(a) * 11, 28 + Math.sin(a) * 11, rng.float(8, 11)]); }
        cl.push([28, 28, 12]);
        for (const [x, y, r] of cl) { blobPath(ctx, x, y, r, r, rng, 0.15, 10); ctx.fillStyle = '#3a5a2c'; ctx.fill(); }
        for (const [x, y, r] of cl) { blobPath(ctx, x - 1.5, y - 1.5, r * 0.75, r * 0.7, rng, 0.2, 9); ctx.fillStyle = '#527a3a'; ctx.fill(); }
        for (const [x, y, r] of cl) { circle(ctx, x - 3, y - 3, r * 0.3, '#6c9648'); }
        // berries
        for (let i = 0; i < 6; i++) circle(ctx, rng.float(14, 42), rng.float(14, 42), 1.3, '#9c3a4a');
    });
    grain(c.getContext('2d'), 0, 0, 56, 56, rng, 10);
    return outlined(c, 'rgba(20,28,16,0.8)', 1);
}

// ---------------- rocks ----------------
function rockShape(size, seed, base, moss = true, r0 = 0.4) {
    const rng = makeRng(seed);
    const c = draw(size, size, (ctx) => {
        const m = size / 2, R = size * r0;
        softShadow(ctx, (x) => { blobPath(x, m + size * 0.05, m + size * 0.07, R, R * 0.85, makeRng(seed), 0.18, 11); }, size * 0.1, 0.5);
        blobPath(ctx, m, m, R, R * 0.85, makeRng(seed), 0.18, 11);
        ctx.fillStyle = shade(base, -0.4); ctx.fill();
        ctx.save(); ctx.clip();
        // facets: lit top-left plane, darker lower right
        blobPath(ctx, m - R * 0.12, m - R * 0.14, R * 0.86, R * 0.7, rng, 0.2, 9);
        ctx.fillStyle = base; ctx.fill();
        blobPath(ctx, m - R * 0.3, m - R * 0.32, R * 0.45, R * 0.34, rng, 0.25, 8);
        ctx.fillStyle = shade(base, 0.22); ctx.fill();
        // cracks
        ctx.strokeStyle = shade(base, -0.5); ctx.lineWidth = Math.max(1, size / 48);
        for (let i = 0; i < 2; i++) {
            ctx.beginPath(); let x = m + rng.float(-R * 0.5, R * 0.5), y = m + rng.float(-R * 0.5, R * 0.5); ctx.moveTo(x, y);
            for (let k = 0; k < 3; k++) { x += rng.float(-R * 0.3, R * 0.3); y += rng.float(-R * 0.3, R * 0.3); ctx.lineTo(x, y); }
            ctx.stroke();
        }
        if (moss) {
            for (let i = 0; i < 4; i++) {
                blobPath(ctx, m + rng.float(-R * 0.6, R * 0.6), m + rng.float(-R * 0.6, R * 0.2), R * rng.float(0.15, 0.3), R * rng.float(0.1, 0.2), rng, 0.4, 8);
                ctx.fillStyle = 'rgba(96,128,60,0.8)'; ctx.fill();
            }
        }
        ctx.restore();
    });
    grain(c.getContext('2d'), 0, 0, size, size, makeRng(seed + 1), 12);
    return outlined(c, OUT, size > 60 ? 1.6 : 1.1);
}
export const drawRock = () => rockShape(40, 1001, '#8a877e', true, 0.36);
export const drawBoulder = () => rockShape(96, 1002, '#807d74', true, 0.42);

export function drawGrave() {
    const c = draw(32, 40, (ctx) => {
        // low mound + headstone seen slightly from the south (readable "tombstone" shape)
        ellipse(ctx, 16, 31, 12, 7, 'rgba(70,55,38,0.9)');
        ellipse(ctx, 16, 30, 10, 5, '#5f4a32');
        roundRect(ctx, 7, 4, 18, 26, 8); ctx.fillStyle = '#5c5a55'; ctx.fill();
        ctx.beginPath(); ctx.moveTo(7, 12); ctx.arc(16, 12, 9, Math.PI, 0); ctx.lineTo(25, 30); ctx.lineTo(7, 30); ctx.closePath();
        const g = ctx.createLinearGradient(7, 0, 25, 0);
        g.addColorStop(0, '#a7a49b'); g.addColorStop(1, '#7c7972');
        ctx.fillStyle = g; ctx.fill();
        ctx.fillStyle = '#4e4c47'; ctx.fillRect(15, 9, 2, 12); ctx.fillRect(11.5, 12.5, 9, 2); // engraved cross
        ctx.fillStyle = 'rgba(96,124,60,0.8)'; ctx.fillRect(7, 25, 6, 5); ctx.fillRect(20, 27, 5, 3);
    });
    grain(c.getContext('2d'), 0, 0, 32, 40, makeRng(3), 10);
    return outlined(c, OUT, 1.1);
}

// ---------------- torch ----------------
// torch 24×40: post + bracket + flame (origin suggestion: (0.5, 0.9) = foot of post).
export function drawTorch() {
    const c = draw(24, 40, (ctx) => {
        ellipse(ctx, 12, 37, 6, 2.5, 'rgba(0,0,0,0.35)');
        ctx.fillStyle = '#4a3422'; ctx.fillRect(10, 12, 4, 26);
        ctx.fillStyle = '#6b4c30'; ctx.fillRect(10, 12, 2, 26);
        ctx.fillStyle = '#2e2e32'; ctx.fillRect(8, 11, 8, 3); // iron cup
        ctx.fillStyle = '#55555c'; ctx.fillRect(8, 11, 8, 1);
        drawFlameInto(ctx, 12, 12, 1, 0);
    });
    return outlined(c, OUT, 1);
}
function drawFlameInto(ctx, x, baseY, s, f) {
    const h = 12 * s, w = 5 * s;
    const lean = f ? 1.2 : -1.0;
    const g = ctx.createRadialGradient(x, baseY - h * 0.3, 0.5, x, baseY - h * 0.35, h * 0.9);
    g.addColorStop(0, '#fff6c0'); g.addColorStop(0.35, '#ffc24a'); g.addColorStop(0.75, '#f06a1c'); g.addColorStop(1, 'rgba(200,40,10,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(x - w, baseY);
    ctx.quadraticCurveTo(x - w * 1.1, baseY - h * 0.5, x + lean, baseY - h);
    ctx.quadraticCurveTo(x + w * 1.1, baseY - h * 0.5, x + w, baseY);
    ctx.closePath(); ctx.fill();
    ellipse(ctx, x, baseY - h * 0.25, w * 0.4, h * 0.22, 'rgba(255,255,230,0.85)');
}
export function drawTorchFlameFrames() {
    return [0, 1].map((f) => draw(16, 24, (ctx) => drawFlameInto(ctx, 8, 22, 1.6, f)));
}

// ---------------- well ----------------
export function drawWell() {
    const c = draw(72, 72, (ctx) => {
        softShadow(ctx, (x) => { x.beginPath(); x.arc(39, 40, 30, 0, Math.PI * 2); }, 8, 0.5);
        // stone ring
        circle(ctx, 36, 36, 30, '#5a5852');
        const rng = makeRng(1201);
        for (let i = 0; i < 14; i++) {
            const a0 = (i / 14) * Math.PI * 2, a1 = a0 + (Math.PI * 2) / 14 - 0.06;
            ctx.beginPath(); ctx.arc(36, 36, 29, a0, a1); ctx.arc(36, 36, 19, a1, a0, true); ctx.closePath();
            ctx.fillStyle = shade('#8f8c84', rng.float(-0.15, 0.12)); ctx.fill();
        }
        // dark water
        const g = ctx.createRadialGradient(36, 36, 2, 36, 36, 18);
        g.addColorStop(0, '#16303c'); g.addColorStop(1, '#070d12');
        circle(ctx, 36, 36, 18, g);
        ellipse(ctx, 31, 32, 4, 1.4, 'rgba(160,200,220,0.4)');
        // wooden crossbeam + posts + rope + bucket
        ctx.fillStyle = '#3e2c1c'; ctx.fillRect(4, 32, 64, 8);
        ctx.fillStyle = '#6e5034'; ctx.fillRect(4, 32, 64, 5);
        ctx.fillStyle = '#4a3624'; ctx.fillRect(2, 29, 7, 14); ctx.fillRect(63, 29, 7, 14);
        ctx.fillStyle = '#c4a46a'; ctx.fillRect(34, 33, 4, 6);
        dome(ctx, 44, 46, 5, 5, '#7a5a38', { light: 0.2, dark: -0.4 });
        circle(ctx, 44, 46, 3, '#2a1e14');
    });
    grain(c.getContext('2d'), 0, 0, 72, 72, makeRng(9), 10);
    return outlined(c, OUT, 1.2);
}

// ---------------- fences ----------------
// fence_h 48×16 (rails along X, posts at both ends so segments chain), fence_v 16×48.
export function drawFenceH() {
    const c = draw(48, 16, (ctx) => {
        ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(0, 9, 48, 4);
        for (const y of [4, 9]) { ctx.fillStyle = '#5a4026'; ctx.fillRect(0, y, 48, 3); ctx.fillStyle = '#86643e'; ctx.fillRect(0, y, 48, 1); }
        for (const x of [2, 46]) { circle(ctx, x, 8, 3.6, '#3e2c1a'); circle(ctx, x - 0.6, 7.4, 2.4, '#7a5a38'); }
    });
    return c;
}
export function drawFenceV() {
    const c = draw(16, 48, (ctx) => {
        ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(9, 0, 4, 48);
        for (const x of [4, 9]) { ctx.fillStyle = '#5a4026'; ctx.fillRect(x, 0, 3, 48); ctx.fillStyle = '#86643e'; ctx.fillRect(x, 0, 1, 48); }
        for (const y of [2, 46]) { circle(ctx, 8, y, 3.6, '#3e2c1a'); circle(ctx, 7.4, y - 0.6, 2.4, '#7a5a38'); }
    });
    return c;
}

// bridge 48×48: planks laid along Y (boards run vertically, seams vertical) – walk across in X.
// For a vertical (N–S) bridge rotate by 90°. Tiles seamlessly in Y; repeat in X.
export function drawBridge() {
    const rng = makeRng(1301);
    const c = draw(48, 48, (ctx) => {
        for (let i = 0; i < 4; i++) {
            const x = i * 12;
            ctx.fillStyle = shade('#7d5c3a', rng.float(-0.12, 0.1)); ctx.fillRect(x, 0, 12, 48);
            ctx.fillStyle = 'rgba(40,26,14,0.8)'; ctx.fillRect(x + 11, 0, 1, 48);
            ctx.fillStyle = 'rgba(255,230,190,0.12)'; ctx.fillRect(x, 0, 1, 48);
            for (let k = 0; k < 4; k++) { ctx.fillStyle = 'rgba(60,40,24,0.35)'; ctx.fillRect(x + rng.int(2, 9), rng.int(0, 46), 1, rng.int(6, 14)); }
            // nails
            ctx.fillStyle = '#2c2c30'; ctx.fillRect(x + 3, 4, 1, 1); ctx.fillRect(x + 8, 4, 1, 1); ctx.fillRect(x + 3, 43, 1, 1); ctx.fillRect(x + 8, 43, 1, 1);
        }
    });
    grain(c.getContext('2d'), 0, 0, 48, 48, rng, 10);
    return c;
}

// ---------------- crate ----------------
export function drawCrate() {
    const c = draw(44, 44, (ctx) => {
        softShadow(ctx, (x) => { x.beginPath(); x.rect(5, 6, 36, 36); }, 5, 0.5);
        ctx.fillStyle = '#4a3420'; ctx.fillRect(3, 3, 38, 38);
        const rng = makeRng(1401);
        for (let i = 0; i < 4; i++) {
            ctx.fillStyle = shade('#9a7244', rng.float(-0.1, 0.08));
            ctx.fillRect(6, 6 + i * 8.2, 32, 7.4);
            ctx.fillStyle = 'rgba(60,40,20,0.35)'; ctx.fillRect(6 + rng.int(2, 24), 7 + i * 8.2, rng.int(5, 9), 1);
        }
        // frame & diagonal brace
        ctx.fillStyle = '#6e4e2c';
        ctx.fillRect(3, 3, 38, 4); ctx.fillRect(3, 37, 38, 4); ctx.fillRect(3, 3, 4, 38); ctx.fillRect(37, 3, 4, 38);
        ctx.save(); ctx.translate(22, 22); ctx.rotate(Math.PI / 4); ctx.fillRect(-23, -2.5, 46, 5);
        ctx.fillStyle = 'rgba(255,230,180,0.18)'; ctx.fillRect(-23, -2.5, 46, 1); ctx.restore();
        ctx.fillStyle = 'rgba(255,225,170,0.25)'; ctx.fillRect(3, 3, 38, 1); ctx.fillRect(3, 3, 1, 38);
        // iron corners
        for (const [x, y] of [[3, 3], [35, 3], [3, 35], [35, 35]]) {
            ctx.fillStyle = '#3a3a40'; ctx.fillRect(x, y, 6, 6);
            ctx.fillStyle = '#8a8a92'; ctx.fillRect(x + 2, y + 2, 2, 2);
        }
    });
    grain(c.getContext('2d'), 0, 0, 44, 44, makeRng(4), 10);
    return outlined(c, OUT, 1);
}

// ---------------- weapons (origin left-centre = grip) ----------------
export function drawShovel() {
    const c = draw(56, 16, (ctx) => {
        // D-grip
        ctx.strokeStyle = '#5e4128'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(6, 4); ctx.lineTo(2, 4); ctx.lineTo(2, 12); ctx.lineTo(6, 12); ctx.stroke();
        // handle
        ctx.fillStyle = '#6b4a2c'; ctx.fillRect(5, 6.5, 32, 3);
        ctx.fillStyle = '#9a7248'; ctx.fillRect(5, 6.5, 32, 1);
        // ferrule
        ctx.fillStyle = '#4a4a52'; ctx.fillRect(35, 5.5, 5, 5);
        // blade (spade)
        ctx.beginPath(); ctx.moveTo(39, 2); ctx.lineTo(50, 2); ctx.quadraticCurveTo(56, 8, 50, 14); ctx.lineTo(39, 14); ctx.closePath();
        const g = ctx.createLinearGradient(0, 2, 0, 14);
        g.addColorStop(0, '#c4c6c8'); g.addColorStop(0.5, '#8e9296'); g.addColorStop(1, '#5d6266');
        ctx.fillStyle = g; ctx.fill();
        ctx.fillStyle = 'rgba(120,70,40,0.5)'; ctx.fillRect(44, 10, 4, 2); // rust/dirt
        ctx.fillStyle = 'rgba(255,255,255,0.6)'; ctx.fillRect(40, 3, 9, 1);
    });
    return outlined(c, OUT, 1);
}
export function drawHandgun() {
    const c = draw(40, 14, (ctx) => {
        ctx.fillStyle = '#3c2a1c'; ctx.fillRect(2, 4, 10, 6); // grip (seen from above, held forward)
        ctx.fillStyle = '#2a2b30'; ctx.fillRect(10, 3.5, 26, 7);
        ctx.fillStyle = '#5a5c64'; ctx.fillRect(10, 4, 26, 2);
        ctx.fillStyle = '#18191c'; ctx.fillRect(35, 5.5, 3, 3);
        ctx.fillStyle = '#7a7c84'; ctx.fillRect(14, 6.5, 14, 1);
    });
    return outlined(c, OUT, 1);
}
export function drawShotgun() {
    const c = draw(56, 14, (ctx) => {
        ctx.fillStyle = '#5c3c22'; ctx.beginPath(); ctx.moveTo(1, 3); ctx.lineTo(16, 4.5); ctx.lineTo(16, 9.5); ctx.lineTo(1, 11); ctx.closePath(); ctx.fill(); // stock
        ctx.fillStyle = '#7e5634'; ctx.fillRect(2, 4.5, 14, 1.5);
        ctx.fillStyle = '#2e2f34'; ctx.fillRect(15, 4, 12, 6); // receiver
        ctx.fillStyle = '#25262a'; ctx.fillRect(26, 4, 28, 2.6); ctx.fillRect(26, 7.4, 28, 2.6); // double barrel
        ctx.fillStyle = '#6a6c74'; ctx.fillRect(26, 4, 28, 1); ctx.fillRect(26, 7.4, 28, 1);
        ctx.fillStyle = '#6b4a2c'; ctx.fillRect(30, 3.5, 10, 7); // fore-end
        ctx.fillStyle = '#8a6440'; ctx.fillRect(30, 3.5, 10, 1.5);
    });
    return outlined(c, OUT, 1);
}

// ---------------- projectiles ----------------
export function drawBullet() {
    return draw(16, 6, (ctx) => {
        const g = ctx.createLinearGradient(0, 0, 16, 0);
        g.addColorStop(0, 'rgba(255,200,80,0)'); g.addColorStop(0.6, 'rgba(255,220,120,0.85)'); g.addColorStop(1, 'rgba(255,255,230,1)');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.moveTo(0, 3); ctx.lineTo(12, 0.8); ctx.quadraticCurveTo(16.5, 3, 12, 5.2); ctx.closePath(); ctx.fill();
        ellipse(ctx, 13, 3, 2.5, 1.3, '#ffffff');
    });
}
export function drawPellet() {
    return draw(8, 8, (ctx) => {
        const g = ctx.createRadialGradient(4, 4, 0, 4, 4, 4);
        g.addColorStop(0, '#ffffff'); g.addColorStop(0.4, '#ffe08a'); g.addColorStop(1, 'rgba(255,170,60,0)');
        ctx.fillStyle = g; ctx.fillRect(0, 0, 8, 8);
    });
}

// ---------------- dirt mound (emerge) ----------------
export function drawDirtMound() {
    const rng = makeRng(1501);
    const c = draw(64, 48, (ctx) => {
        blobPath(ctx, 32, 25, 27, 18, rng, 0.12, 16); ctx.fillStyle = '#5e4630'; ctx.fill();
        blobPath(ctx, 32, 24, 22, 14, rng, 0.15, 14); ctx.fillStyle = '#7a5c3c'; ctx.fill();
        // hole
        blobPath(ctx, 32, 25, 13, 8, rng, 0.2, 12);
        const g = ctx.createRadialGradient(32, 26, 1, 32, 25, 13);
        g.addColorStop(0, '#0e0a07'); g.addColorStop(1, '#3a2a1c');
        ctx.fillStyle = g; ctx.fill();
        for (let i = 0; i < 14; i++) {
            const a = rng.float(0, Math.PI * 2), d = rng.float(15, 26);
            const x = 32 + Math.cos(a) * d, y = 25 + Math.sin(a) * d * 0.65;
            blobPath(ctx, x, y, rng.float(1.5, 3), rng.float(1.2, 2.4), rng, 0.3, 7); ctx.fillStyle = rng.chance(0.5) ? '#6a4e34' : '#8e6c48'; ctx.fill();
        }
        // grass tufts torn up
        ctx.strokeStyle = '#5f7d3a'; ctx.lineWidth = 1;
        for (let i = 0; i < 8; i++) { const a = rng.float(0, Math.PI * 2), x = 32 + Math.cos(a) * 20, y = 25 + Math.sin(a) * 13; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + rng.float(-3, 3), y - 3); ctx.stroke(); }
    });
    grain(c.getContext('2d'), 0, 0, 64, 48, rng, 10);
    return c;
}

// ---------------- pickups (40×40 icons) ----------------
function pickupBase(ctx, ring) {
    // soft glowing disc so pickups pop on any ground
    const g = ctx.createRadialGradient(20, 20, 4, 20, 20, 20);
    g.addColorStop(0, ring.replace('A', '0.45')); g.addColorStop(0.7, ring.replace('A', '0.18')); g.addColorStop(1, ring.replace('A', '0'));
    ctx.fillStyle = g; ctx.fillRect(0, 0, 40, 40);
}
export function drawPickups() {
    const out = {};
    const make = (fn, ring, iconKey) => {
        const [c, ctx] = makeCanvas(40, 40);
        const [ic, ictx] = makeCanvas(40, 40);
        fn(ictx);
        const ol = outlined(ic, OUT, 1.5);
        pickupBase(ctx, ring);
        ctx.drawImage(ol, 0, 0);
        if (iconKey) { // plain 48×48 HUD icon (no glow), scaled 1.2×
            const [hc, hctx] = makeCanvas(48, 48);
            hctx.drawImage(ol, 0, 0, 40, 40, 0, 0, 48, 48);
            out[iconKey] = hc;
        }
        return c;
    };
    out.pickup_handgun = make((ctx) => {
        ctx.save(); ctx.translate(20, 21); ctx.rotate(-0.35);
        ctx.fillStyle = '#3c3e46'; ctx.fillRect(-12, -6, 24, 7); // slide (side view)
        ctx.fillStyle = '#6c6e78'; ctx.fillRect(-12, -6, 24, 2);
        ctx.fillStyle = '#5a3c26'; ctx.beginPath(); ctx.moveTo(-10, 1); ctx.lineTo(-3, 1); ctx.lineTo(-5, 11); ctx.lineTo(-12, 11); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = '#2a2b30'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(-1, 3, 3, 0, Math.PI); ctx.stroke();
        ctx.restore();
    }, 'rgba(240,200,110,A)', 'icon_handgun');
    out.pickup_shotgun = make((ctx) => {
        ctx.save(); ctx.translate(20, 20); ctx.rotate(-0.6);
        ctx.fillStyle = '#6a4428'; ctx.beginPath(); ctx.moveTo(-18, -2); ctx.lineTo(-7, -2.5); ctx.lineTo(-7, 3); ctx.lineTo(-18, 6); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#2e3036'; ctx.fillRect(-8, -3, 8, 5);
        ctx.fillStyle = '#3a3c44'; ctx.fillRect(0, -3, 18, 2.2); ctx.fillRect(0, -0.6, 18, 2.2);
        ctx.fillStyle = '#7a7c86'; ctx.fillRect(0, -3, 18, 0.8);
        ctx.fillStyle = '#7e5634'; ctx.fillRect(2, -3.4, 7, 5.6);
        ctx.restore();
    }, 'rgba(240,160,80,A)', 'icon_shotgun');
    const shell = (ctx, x, y, body, cap) => {
        ctx.fillStyle = body; ctx.fillRect(x, y, 5, 10);
        ctx.fillStyle = shade(body, 0.3); ctx.fillRect(x, y, 1.5, 10);
        ctx.fillStyle = cap; ctx.fillRect(x, y + 10, 5, 3);
    };
    out.pickup_ammo_handgun = make((ctx) => {
        ctx.fillStyle = '#4c5a3a'; ctx.fillRect(8, 18, 24, 14); ctx.fillStyle = '#6a7a52'; ctx.fillRect(8, 18, 24, 3);
        for (let i = 0; i < 4; i++) {
            const x = 10 + i * 5.5;
            ctx.fillStyle = '#d6a640'; ctx.fillRect(x, 10, 4, 9);
            ctx.fillStyle = '#b07c38'; ctx.beginPath(); ctx.arc(x + 2, 10, 2, Math.PI, 0); ctx.fill();
        }
        ctx.fillStyle = '#e8e0cc'; ctx.fillRect(12, 25, 16, 2);
    }, 'rgba(240,210,120,A)');
    out.pickup_ammo_shotgun = make((ctx) => {
        shell(ctx, 9, 10, '#b83a2c', '#d6a640'); shell(ctx, 17.5, 8, '#b83a2c', '#d6a640'); shell(ctx, 26, 11, '#b83a2c', '#d6a640');
        ctx.fillStyle = '#3a2a1c'; ctx.fillRect(7, 23, 26, 9); ctx.fillStyle = '#5a4430'; ctx.fillRect(7, 23, 26, 2);
    }, 'rgba(240,120,80,A)');
    out.pickup_health = make((ctx) => {
        roundRect(ctx, 8, 9, 24, 22, 4); ctx.fillStyle = '#e8e2d2'; ctx.fill();
        ctx.fillStyle = '#c9c0aa'; ctx.fillRect(8, 26, 24, 5);
        ctx.fillStyle = '#7a5434'; ctx.fillRect(16, 6, 8, 4);
        ctx.fillStyle = '#d0302a'; ctx.fillRect(17.5, 12, 5, 15); ctx.fillRect(12.5, 17, 15, 5);
    }, 'rgba(230,90,80,A)');
    out.pickup_flashlight = make((ctx) => {
        ctx.save(); ctx.translate(20, 20); ctx.rotate(-0.6);
        ctx.fillStyle = '#2c3038'; ctx.fillRect(-14, -4, 18, 8);
        ctx.fillStyle = '#5c6270'; ctx.fillRect(-14, -4, 18, 2);
        ctx.fillStyle = '#3a3e48'; ctx.beginPath(); ctx.moveTo(4, -4); ctx.lineTo(12, -7); ctx.lineTo(12, 7); ctx.lineTo(4, 4); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#fff4b8'; ctx.fillRect(11, -6, 2.5, 12);
        ctx.fillStyle = '#c8a040'; ctx.fillRect(-6, -2, 3, 4);
        ctx.restore();
    }, 'rgba(255,240,170,A)', 'icon_flashlight');
    return out;
}
