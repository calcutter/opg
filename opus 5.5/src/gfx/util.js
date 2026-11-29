// Shared Canvas2D helpers for procedural art. Pure browser JS, no Phaser.
import { makeRng } from '../game/rng.js';

export { makeRng };

export function makeCanvas(w, h) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    return [c, ctx];
}

// ---------- colour ----------
export function hex2rgb(hex) {
    const n = typeof hex === 'number' ? hex : parseInt(hex.replace('#', ''), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const clamp255 = (v) => (v < 0 ? 0 : v > 255 ? 255 : v | 0);
export const css = (r, g, b, a = 1) => `rgba(${clamp255(r)},${clamp255(g)},${clamp255(b)},${a})`;
// amt > 0 lightens toward white, < 0 darkens toward black
export function shade(hex, amt, a = 1) {
    const [r, g, b] = hex2rgb(hex);
    if (amt >= 0) return css(r + (255 - r) * amt, g + (255 - g) * amt, b + (255 - b) * amt, a);
    const k = 1 + amt;
    return css(r * k, g * k, b * k, a);
}
export function mix(a, b, t, alpha = 1) {
    const A = hex2rgb(a), B = hex2rgb(b);
    return css(A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t, alpha);
}
export const smoothstep = (e0, e1, x) => {
    const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
    return t * t * (3 - 2 * t);
};

// ---------- periodic value noise / fbm ----------
// Returns fn(u, v) -> 0..1 for u,v in "periods" (wraps every 1.0). baseCells lattice cells per period at octave 0.
export function makePeriodicFbm(seed, baseCells, octaves = 4, gain = 0.5) {
    const rng = makeRng(seed);
    const layers = [];
    let cells = baseCells, amp = 1, total = 0;
    for (let o = 0; o < octaves; o++) {
        const grid = new Float32Array(cells * cells);
        for (let i = 0; i < grid.length; i++) grid[i] = rng.next();
        layers.push({ cells, grid, amp });
        total += amp; amp *= gain; cells *= 2;
    }
    return (u, v) => {
        let sum = 0;
        for (let l = 0; l < layers.length; l++) {
            const { cells: n, grid, amp: a } = layers[l];
            let x = u * n, y = v * n;
            x -= Math.floor(x / n) * n; y -= Math.floor(y / n) * n;
            const xi = x | 0, yi = y | 0;
            let fx = x - xi, fy = y - yi;
            fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
            const x1 = (xi + 1) % n, y1 = (yi + 1) % n;
            const r0 = yi * n, r1 = y1 * n;
            const a0 = grid[r0 + xi], b0 = grid[r0 + x1], a1 = grid[r1 + xi], b1 = grid[r1 + x1];
            const top = a0 + (b0 - a0) * fx, bot = a1 + (b1 - a1) * fx;
            sum += (top + (bot - top) * fy) * a;
        }
        return sum / total;
    };
}

// Fill a w×h area pixel-by-pixel: fn(x, y) -> [r,g,b,a] written into out array param.
export function fillPixels(ctx, w, h, fn, ox = 0, oy = 0) {
    const img = ctx.createImageData(w, h);
    const d = img.data;
    const px = [0, 0, 0, 255];
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            px[3] = 255;
            fn(x, y, px);
            const i = (y * w + x) * 4;
            d[i] = px[0]; d[i + 1] = px[1]; d[i + 2] = px[2]; d[i + 3] = px[3];
        }
    }
    ctx.putImageData(img, ox, oy);
}

// Per-pixel brightness jitter on existing pixels (keeps alpha). Gives a subtle hand-painted grain.
export function grain(ctx, x0, y0, w, h, rng, amount = 10) {
    const img = ctx.getImageData(x0, y0, w, h);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] === 0) continue;
        const j = (rng.next() - 0.5) * amount;
        d[i] = clamp255(d[i] + j); d[i + 1] = clamp255(d[i + 1] + j); d[i + 2] = clamp255(d[i + 2] + j);
    }
    ctx.putImageData(img, x0, y0);
}

// Call fn(x, y) at (x,y) plus wrapped copies so a stamp crossing a tile edge reappears on the other side.
export function wrapped(size, x, y, margin, fn) {
    for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
            const xx = x + dx * size, yy = y + dy * size;
            if (xx < -margin || xx > size + margin || yy < -margin || yy > size + margin) continue;
            fn(xx, yy);
        }
    }
}

// ---------- shapes ----------
export function ellipse(ctx, x, y, rx, ry, fill, rot = 0) {
    ctx.beginPath(); ctx.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2);
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
}
export function circle(ctx, x, y, r, fill) { ellipse(ctx, x, y, r, r, fill); }

// Dome-shaded ellipse: bright centre slightly toward the light (lx,ly offset), darker rim. Rotation-friendly.
export function dome(ctx, x, y, rx, ry, base, { light = 0.25, dark = -0.35, lx = -0.25, ly = -0.25, rot = 0 } = {}) {
    ctx.save();
    ctx.translate(x, y); ctx.rotate(rot); ctx.scale(1, ry / rx);
    const g = ctx.createRadialGradient(lx * rx, ly * rx, rx * 0.05, 0, 0, rx);
    g.addColorStop(0, shade(base, light));
    g.addColorStop(0.55, shade(base, 0));
    g.addColorStop(1, shade(base, dark));
    ctx.beginPath(); ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.fillStyle = g; ctx.fill();
    ctx.restore();
}

// Irregular closed blob path around (x,y). Does not fill.
export function blobPath(ctx, x, y, rx, ry, rng, jag = 0.2, n = 14, rot = 0) {
    ctx.beginPath();
    const pts = [];
    for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        const k = 1 + (rng.next() - 0.5) * 2 * jag;
        const px = Math.cos(a) * rx * k, py = Math.sin(a) * ry * k;
        pts.push([x + px * Math.cos(rot) - py * Math.sin(rot), y + px * Math.sin(rot) + py * Math.cos(rot)]);
    }
    // smooth through midpoints
    for (let i = 0; i < n; i++) {
        const p = pts[i], q = pts[(i + 1) % n];
        const mx = (p[0] + q[0]) / 2, my = (p[1] + q[1]) / 2;
        if (i === 0) ctx.moveTo(mx, my); else ctx.quadraticCurveTo(p[0], p[1], mx, my);
    }
    const p = pts[0], q = pts[1];
    ctx.quadraticCurveTo(p[0], p[1], (p[0] + q[0]) / 2, (p[1] + q[1]) / 2);
    ctx.closePath();
}

export function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
}

// Thick rounded stroke from a to b (limb / handle).
export function limb(ctx, x1, y1, x2, y2, width, color) {
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2);
    ctx.lineCap = 'round'; ctx.lineWidth = width; ctx.strokeStyle = color; ctx.stroke();
}

// ---------- post-processing ----------
// Returns a new canvas: src with a solid outline of `px` pixels in `color` behind it.
export function outlined(src, color = '#15110d', px = 1.5) {
    const w = src.width, h = src.height;
    const [sil, sctx] = makeCanvas(w, h);
    sctx.drawImage(src, 0, 0);
    sctx.globalCompositeOperation = 'source-in';
    sctx.fillStyle = color; sctx.fillRect(0, 0, w, h);
    const [out, octx] = makeCanvas(w, h);
    const steps = 12;
    for (let i = 0; i < steps; i++) {
        const a = (i / steps) * Math.PI * 2;
        octx.drawImage(sil, Math.cos(a) * px, Math.sin(a) * px);
    }
    octx.drawImage(src, 0, 0);
    return out;
}

// White silhouette of a canvas (hit-flash).
export function silhouette(src, color = '#ffffff') {
    const [c, ctx] = makeCanvas(src.width, src.height);
    ctx.drawImage(src, 0, 0);
    ctx.globalCompositeOperation = 'source-in';
    ctx.fillStyle = color; ctx.fillRect(0, 0, c.width, c.height);
    return c;
}

// Soft shadow of a shape: draws `pathFn(ctx)` filled black off-canvas, with the blurred shadow projected in.
export function softShadow(ctx, pathFn, blur, alpha = 0.5, color = '0,0,0') {
    ctx.save();
    const off = 10000;
    ctx.translate(-off, 0);
    ctx.shadowColor = `rgba(${color},${alpha})`;
    ctx.shadowBlur = blur;
    ctx.shadowOffsetX = off;
    pathFn(ctx);
    ctx.fillStyle = '#000';
    ctx.fill();
    ctx.restore();
}

// ---------- Phaser registration ----------
export function addTex(scene, key, canvas) {
    const tm = scene.textures;
    if (tm.exists(key)) return key;
    tm.addCanvas(key, canvas);
    return key;
}

// frames: array of canvases (all same size) → horizontal strip sprite sheet, frames 0..n-1
export function addSheet(scene, key, frames) {
    const tm = scene.textures;
    if (tm.exists(key)) return key;
    const fw = frames[0].width, fh = frames[0].height;
    const [c, ctx] = makeCanvas(fw * frames.length, fh);
    frames.forEach((f, i) => ctx.drawImage(f, i * fw, 0));
    tm.addSpriteSheet(key, c, { frameWidth: fw, frameHeight: fh });
    return key;
}

// Build a single frame canvas with a draw callback.
export function draw(w, h, fn) {
    const [c, ctx] = makeCanvas(w, h);
    fn(ctx, c);
    return c;
}
