// FX-owned procedural textures.
// - `fx_beam`: the flashlight beam (always generated here; geometry is baked for FLASHLIGHT.angleDeg so the
//   Lighting module knows exactly how to scale it).
// - `fx_fallback_*`: simple stand-ins used only when the ART agent's texture (same name without the prefix)
//   does not exist, so the FX modules work standalone.
// Everything is generated once per game (texture manager is global), never per frame.
import { FLASHLIGHT } from '../game/constants.js';

export const BEAM_W = 512;
export const BEAM_H = 256;

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Returns `key` if it exists, otherwise the fx fallback key (generating fallbacks if needed). */
export function texKey(scene, key) {
    if (scene.textures.exists(key)) return key;
    ensureFxTextures(scene);
    const fb = 'fx_fallback_' + key;
    return scene.textures.exists(fb) ? fb : '__WHITE';
}

function canvasTex(scene, key, w, h, painter) {
    if (scene.textures.exists(key)) return;
    const ct = scene.textures.createCanvas(key, w, h);
    if (!ct) return;
    const ctx = ct.getContext();
    painter(ctx, w, h);
    ct.refresh();
}

function pixelTex(scene, key, w, h, fn) {
    canvasTex(scene, key, w, h, (ctx) => {
        const img = ctx.createImageData(w, h);
        const d = img.data;
        for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
                const i = (y * w + x) * 4;
                const a = fn(x, y);
                d[i] = 255; d[i + 1] = 255; d[i + 2] = 255;
                d[i + 3] = Math.max(0, Math.min(255, Math.round(a * 255)));
            }
        }
        ctx.putImageData(img, 0, 0);
    });
}

// Tileable fBm value noise in [0,1].
function makeTileNoise(size, seed, baseCells, octaves) {
    let s = seed >>> 0;
    const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
    const out = new Float32Array(size * size);
    let amp = 1, total = 0;
    let cells = baseCells;
    for (let o = 0; o < octaves; o++) {
        const grid = new Float32Array(cells * cells);
        for (let i = 0; i < grid.length; i++) grid[i] = rnd();
        for (let y = 0; y < size; y++) {
            const gy = (y / size) * cells, y0 = Math.floor(gy), fy = gy - y0;
            const sy = fy * fy * (3 - 2 * fy);
            const r0 = (y0 % cells) * cells, r1 = ((y0 + 1) % cells) * cells;
            for (let x = 0; x < size; x++) {
                const gx = (x / size) * cells, x0 = Math.floor(gx), fx = gx - x0;
                const sx = fx * fx * (3 - 2 * fx);
                const c0 = x0 % cells, c1 = (x0 + 1) % cells;
                const a = grid[r0 + c0] + (grid[r0 + c1] - grid[r0 + c0]) * sx;
                const b = grid[r1 + c0] + (grid[r1 + c1] - grid[r1 + c0]) * sx;
                out[y * size + x] += (a + (b - a) * sy) * amp;
            }
        }
        total += amp; amp *= 0.5; cells *= 2;
    }
    for (let i = 0; i < out.length; i++) out[i] /= total;
    return out;
}

let generatedFor = null;

export function ensureFxTextures(scene) {
    const tm = scene.textures;
    if (generatedFor === tm && tm.exists('fx_beam')) return;
    generatedFor = tm;

    // ---- Flashlight beam: apex at (0, H/2) pointing +X. Edges reach the texture corners, so scaling the
    // texture by (len / W, len * tan(half) / (H/2)) gives exactly the wanted cone. ----
    const half = (FLASHLIGHT.angleDeg / 2) * Math.PI / 180;
    const stretch = Math.tan(half) * BEAM_W / (BEAM_H / 2); // world-y per texture-y relative to x
    pixelTex(scene, 'fx_beam', BEAM_W, BEAM_H, (x, y) => {
        const dy = (y + 0.5 - BEAM_H / 2);
        const fx = x + 0.5;
        const a = Math.abs(dy) / (fx * (BEAM_H / 2) / BEAM_W); // 0 centre … 1 cone edge
        if (a >= 1) return 0;
        const r = Math.sqrt(fx * fx + (dy * stretch) * (dy * stretch)) / BEAM_W; // real distance 0..~1.15
        if (r >= 1) return 0;
        const edge = 1 - smooth(0.55, 1.0, a);           // soft edges
        const core = Math.exp(-(a / 0.32) * (a / 0.32)); // bright central core
        const fall = Math.pow(1 - r, 1.15) * (1 - smooth(0.75, 1.0, r)) * 0.85 + 0.15 * (1 - r); // distance falloff
        const nearFade = smooth(0.0, 0.06, r);           // avoid a hard point at the lens
        return edge * (0.5 + 0.5 * core) * fall * (0.6 + 0.4 * nearFade);
    });

    // ---- Fallbacks for the ART contract ----
    pixelTex(scene, 'fx_fallback_light_radial', 256, 256, (x, y) => {
        const dx = (x + 0.5 - 128) / 128, dy = (y + 0.5 - 128) / 128;
        const r = Math.sqrt(dx * dx + dy * dy);
        if (r >= 1) return 0;
        const k = 1 - r * r;
        return k * k * 0.55 + Math.pow(1 - r, 2.2) * 0.45;
    });
    pixelTex(scene, 'fx_fallback_light_cone', 512, 256, (x, y) => {
        const dy = Math.abs(y + 0.5 - 128), fx = x + 0.5;
        const a = dy / (fx * 0.25);
        if (a >= 1) return 0;
        return (1 - smooth(0.6, 1, a)) * (1 - fx / 512);
    });
    canvasTex(scene, 'fx_fallback_vignette', 512, 320, (ctx, w, h) => {
        ctx.save();
        ctx.scale(1, h / w);
        const g = ctx.createRadialGradient(w / 2, w / 2, w * 0.22, w / 2, w / 2, w * 0.62);
        g.addColorStop(0, 'rgba(0,0,0,0)');
        g.addColorStop(0.55, 'rgba(0,0,0,0.35)');
        g.addColorStop(1, 'rgba(0,0,0,1)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, w);
        ctx.restore();
    });
    for (let i = 0; i < 3; i++) {
        const key = 'fx_fallback_fog' + i;
        if (tm.exists(key)) continue;
        const n = makeTileNoise(256, 1234 + i * 777, 3 + i, 5);
        pixelTex(scene, key, 256, 256, (x, y) => {
            const v = n[y * 256 + x];
            return smooth(0.38, 0.85, v) * 0.9;
        });
    }

    // Particles (white, tinted at emit time)
    pixelTex(scene, 'fx_fallback_particle_dot', 8, 8, (x, y) => {
        const dx = (x + 0.5 - 4) / 4, dy = (y + 0.5 - 4) / 4;
        return 1 - smooth(0.35, 1, Math.sqrt(dx * dx + dy * dy));
    });
    pixelTex(scene, 'fx_fallback_particle_spark', 12, 4, (x, y) => {
        const dx = (x + 0.5 - 6) / 6, dy = (y + 0.5 - 2) / 2;
        const r = Math.sqrt(dx * dx * 0.9 + dy * dy);
        return (1 - smooth(0.3, 1, r)) * (0.5 + 0.5 * ((x + 0.5) / 12));
    });
    pixelTex(scene, 'fx_fallback_particle_smoke', 32, 32, (x, y) => {
        const dx = (x + 0.5 - 16) / 16, dy = (y + 0.5 - 16) / 16;
        const r = Math.sqrt(dx * dx + dy * dy);
        const wob = 0.08 * Math.sin(Math.atan2(dy, dx) * 5 + 1.3);
        return Math.pow(1 - smooth(0.0, 1 - Math.abs(wob), r), 1.6) * 0.9;
    });
    canvasTex(scene, 'fx_fallback_particle_splinter', 10, 4, (ctx) => {
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 1, 10, 2); ctx.fillRect(1, 0, 6, 1); ctx.fillRect(3, 3, 6, 1);
    });
    canvasTex(scene, 'fx_fallback_particle_bone', 10, 6, (ctx) => {
        ctx.fillStyle = '#fff';
        ctx.fillRect(2, 2, 6, 2);
        ctx.beginPath(); ctx.arc(2, 1.8, 1.8, 0, 7); ctx.arc(2, 4.2, 1.8, 0, 7); ctx.fill();
        ctx.beginPath(); ctx.arc(8, 1.8, 1.8, 0, 7); ctx.arc(8, 4.2, 1.8, 0, 7); ctx.fill();
    });
    pixelTex(scene, 'fx_fallback_particle_blood', 10, 10, (x, y) => {
        const dx = (x + 0.5 - 5) / 4.5, dy = (y + 0.5 - 5) / 4.5;
        return 1 - smooth(0.6, 1, Math.sqrt(dx * dx + dy * dy));
    });
    canvasTex(scene, 'fx_fallback_particle_dirt', 8, 8, (ctx) => {
        ctx.fillStyle = '#fff';
        ctx.beginPath(); ctx.moveTo(1, 3); ctx.lineTo(4, 0.5); ctx.lineTo(7.5, 2.5); ctx.lineTo(6.5, 7); ctx.lineTo(2, 7.5); ctx.closePath(); ctx.fill();
    });
}
