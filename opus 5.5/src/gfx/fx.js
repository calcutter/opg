// Light, fog, vignette, swoosh and particle textures.
import { makeCanvas, makeRng, makePeriodicFbm, draw, ellipse, circle, blobPath, smoothstep, softShadow } from './util.js';

// White RGB, alpha = smooth falloff, with ±0.5 LSB dither to kill banding when scaled up & tinted.
export function drawLightRadial(size = 256) {
    const [c, ctx] = makeCanvas(size, size);
    const img = ctx.createImageData(size, size);
    const d = img.data;
    const rng = makeRng(42);
    const h = size / 2;
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
        const dx = (x + 0.5 - h) / h, dy = (y + 0.5 - h) / h;
        const r2 = dx * dx + dy * dy;
        let f = 0;
        if (r2 < 1) { const q = 1 - r2; f = q * q * Math.sqrt(q); } // (1-r²)^2.5: flat core, long soft tail
        const i = (y * size + x) * 4;
        d[i] = d[i + 1] = d[i + 2] = 255;
        d[i + 3] = f > 0 ? Math.max(0, Math.min(255, Math.round(f * 255 + rng.next() - 0.5))) : 0;
    }
    ctx.putImageData(img, 0, 0);
    return c;
}

// light_cone 512×256. Origin (0, 0.5), points +X. Edges reach the texture corners, i.e. in texture space the
// half-angle is atan(128/512) ≈ 14°. Falloff depends on forward distance (x) and on y/x, so non-uniform scale keeps
// the shape: for full angle A and length L use setScale(L/512, L*tan(A/2)/128). (A=60°, L=560 → 1.094, 2.526)
export function drawLightCone(w = 512, h = 256) {
    const [c, ctx] = makeCanvas(w, h);
    const img = ctx.createImageData(w, h);
    const d = img.data;
    const rng = makeRng(43);
    const hh = h / 2;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const fx = (x + 0.5) / w; // 0..1 forward
        const fy = (y + 0.5 - hh) / hh; // -1..1
        const ang = Math.abs(fy) / Math.max(fx, 1e-4); // 0 at axis, 1 at edge
        let edge = 1 - smoothstep(0.55, 1.0, ang);
        // near origin: blend into a soft round bulb so there is no hard point
        const bulbR = Math.sqrt((fx * w) ** 2 + (fy * hh) ** 2) / 44;
        const bulb = bulbR < 1 ? (1 - bulbR * bulbR) ** 2 : 0;
        const dist = Math.pow(1 - fx, 1.6) * smoothstep(0, 0.06, fx) ; // distance falloff, fades in from origin
        let f = Math.max(edge * dist * (0.85 + 0.15 * (1 - ang)), bulb * 0.75);
        f = Math.min(1, f);
        const i = (y * w + x) * 4;
        d[i] = d[i + 1] = d[i + 2] = 255;
        d[i + 3] = f > 0 ? Math.max(0, Math.min(255, Math.round(f * 255 + rng.next() - 0.5))) : 0;
    }
    ctx.putImageData(img, 0, 0);
    return c;
}

// Tileable fog: grey-blue RGB, alpha from domain-warped periodic fbm. Computed at half resolution, then upscaled
// with wrap-around padding so bilinear filtering stays seamless at the edges.
export function drawFog(seed, cells, octaves, lo, hi, maxA, size = 512) {
    const n = size / 2;
    const [small, sctx] = makeCanvas(n, n);
    const img = sctx.createImageData(n, n);
    const d = img.data;
    const fbm = makePeriodicFbm(seed, cells, octaves, 0.55);
    const warp = makePeriodicFbm(seed + 1, 2, 2, 0.5);
    for (let y = 0; y < n; y++) {
        const v = y / n;
        for (let x = 0; x < n; x++) {
            const u = x / n;
            const wu = (warp(u, v) - 0.5) * 0.25; // domain warp (periodic) for a wispy look
            const a = smoothstep(lo, hi, fbm(u + wu, v + wu * 0.6)) * maxA;
            const i = (y * n + x) * 4;
            d[i] = 200; d[i + 1] = 212; d[i + 2] = 228; d[i + 3] = a * 255;
        }
    }
    sctx.putImageData(img, 0, 0);
    // 1px wrapped border so the bilinear upscale samples across the seam correctly
    const [pad, pctx] = makeCanvas(n + 2, n + 2);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) pctx.drawImage(small, 1 + dx * n, 1 + dy * n);
    const [c, ctx] = makeCanvas(size, size);
    ctx.imageSmoothingEnabled = true;
    const k = size / n;
    ctx.drawImage(pad, -k, -k, (n + 2) * k, (n + 2) * k);
    return c;
}

export function drawVignette(w = 512, h = 320) {
    const [c, ctx] = makeCanvas(w, h);
    const img = ctx.createImageData(w, h);
    const d = img.data;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const dx = (x + 0.5) / w * 2 - 1, dy = (y + 0.5) / h * 2 - 1;
        const r = Math.sqrt(dx * dx * 0.9 + dy * dy * 1.0);
        const a = smoothstep(0.55, 1.35, r) * 0.9;
        const i = (y * w + x) * 4;
        d[i] = 4; d[i + 1] = 4; d[i + 2] = 10; d[i + 3] = a * 255;
    }
    ctx.putImageData(img, 0, 0);
    return c;
}

// swoosh 128×128, centre origin = player centre. White crescent on the +X side spanning about −60°..+60°,
// radius ~26..62 px, strongest at the outer leading edge, tapered ends. Scale by (range/62) to match reach.
export function drawSwoosh() {
    const S = 128;
    const [c, ctx] = makeCanvas(S, S);
    const img = ctx.createImageData(S, S);
    const d = img.data;
    const span = (62 * Math.PI) / 180;
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
        const dx = x + 0.5 - 64, dy = y + 0.5 - 64;
        const r = Math.sqrt(dx * dx + dy * dy), a = Math.atan2(dy, dx);
        if (Math.abs(a) > span) continue;
        const t = Math.abs(a) / span; // 0 centre → 1 tip
        const outer = 62, inner = 30 + 24 * t * t; // crescent thins toward tips
        if (r > outer || r < inner) continue;
        const k = (r - inner) / (outer - inner); // 0 inner → 1 outer
        let f = Math.pow(k, 0.9) * (1 - smoothstep(0.9, 1, k) * 0.7) * (1 - smoothstep(0.45, 1, t)) * 0.9;
        const i = (y * S + x) * 4;
        d[i] = d[i + 1] = d[i + 2] = 255; d[i + 3] = Math.min(255, f * 255);
    }
    ctx.putImageData(img, 0, 0);
    return c;
}

export function drawParticles() {
    const rng = makeRng(1700);
    const p = {};
    p.particle_dot = draw(8, 8, (ctx) => {
        const g = ctx.createRadialGradient(4, 4, 0, 4, 4, 4);
        g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.5, 'rgba(255,255,255,0.8)'); g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = g; ctx.fillRect(0, 0, 8, 8);
    });
    p.particle_spark = draw(12, 4, (ctx) => {
        const g = ctx.createLinearGradient(0, 0, 12, 0);
        g.addColorStop(0, 'rgba(255,180,60,0)'); g.addColorStop(0.5, 'rgba(255,220,120,0.9)'); g.addColorStop(1, 'rgba(255,255,240,1)');
        ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(0, 2); ctx.lineTo(10, 0.5); ctx.quadraticCurveTo(12.5, 2, 10, 3.5); ctx.closePath(); ctx.fill();
    });
    p.particle_smoke = draw(32, 32, (ctx) => {
        for (let i = 0; i < 6; i++) {
            const x = 16 + rng.float(-5, 5), y = 16 + rng.float(-5, 5), r = rng.float(7, 11);
            const g = ctx.createRadialGradient(x, y, 0, x, y, r);
            g.addColorStop(0, 'rgba(255,255,255,0.35)'); g.addColorStop(1, 'rgba(255,255,255,0)');
            ctx.fillStyle = g; ctx.fillRect(0, 0, 32, 32);
        }
    });
    p.particle_splinter = draw(10, 4, (ctx) => {
        ctx.fillStyle = '#5a3c22'; ctx.beginPath(); ctx.moveTo(0, 2); ctx.lineTo(3, 0.5); ctx.lineTo(10, 1.5); ctx.lineTo(9, 3); ctx.lineTo(2, 3.5); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#b08a5a'; ctx.fillRect(2, 1, 6, 1);
    });
    p.particle_bone = draw(10, 6, (ctx) => {
        ctx.fillStyle = '#6e685a';
        circle(ctx, 2, 2, 1.9, '#d8d0b8'); circle(ctx, 2, 4, 1.9, '#d8d0b8'); circle(ctx, 8, 2, 1.9, '#d8d0b8'); circle(ctx, 8, 4, 1.9, '#d8d0b8');
        ctx.fillStyle = '#e8e2cc'; ctx.fillRect(2, 2, 6, 2);
        ctx.fillStyle = 'rgba(80,70,55,0.5)'; ctx.fillRect(2, 3.4, 6, 0.8);
    });
    p.particle_blood = draw(10, 10, (ctx) => {
        blobPath(ctx, 5, 5, 4.2, 3.6, rng, 0.25, 9);
        ctx.fillStyle = '#7e1a16'; ctx.fill();
        circle(ctx, 4, 4, 1.4, 'rgba(200,70,60,0.6)');
    });
    p.particle_dirt = draw(8, 8, (ctx) => {
        blobPath(ctx, 4, 4, 3.4, 2.8, rng, 0.3, 7);
        ctx.fillStyle = '#6a4e32'; ctx.fill();
        ctx.fillStyle = '#94724c'; ctx.fillRect(2.5, 2.5, 2, 1);
    });
    // extras
    p.particle_ember = draw(6, 6, (ctx) => {
        const g = ctx.createRadialGradient(3, 3, 0, 3, 3, 3);
        g.addColorStop(0, '#fffbe0'); g.addColorStop(0.5, '#ffb040'); g.addColorStop(1, 'rgba(255,90,20,0)');
        ctx.fillStyle = g; ctx.fillRect(0, 0, 6, 6);
    });
    p.particle_dust = draw(16, 16, (ctx) => {
        const g = ctx.createRadialGradient(8, 8, 0, 8, 8, 8);
        g.addColorStop(0, 'rgba(255,248,230,0.9)'); g.addColorStop(1, 'rgba(255,248,230,0)');
        ctx.fillStyle = g; ctx.fillRect(0, 0, 16, 16);
    });
    p.shell_casing = draw(6, 3, (ctx) => { ctx.fillStyle = '#c89a3a'; ctx.fillRect(0, 0, 6, 3); ctx.fillStyle = '#f0d070'; ctx.fillRect(0, 0, 6, 1); ctx.fillStyle = '#8a6420'; ctx.fillRect(5, 0, 1, 3); });
    // muzzle flash 48×32, origin (0, 0.5), points +X
    p.muzzle_flash = draw(48, 32, (ctx) => {
        const g = ctx.createRadialGradient(8, 16, 0, 8, 16, 26);
        g.addColorStop(0, 'rgba(255,255,235,1)'); g.addColorStop(0.3, 'rgba(255,220,120,0.9)'); g.addColorStop(1, 'rgba(255,140,40,0)');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.moveTo(0, 16);
        const pts = [[10, 4], [18, 11], [46, 16], [18, 21], [10, 28]];
        for (const [x, y] of pts) ctx.lineTo(x, y);
        ctx.closePath(); ctx.fill();
        ellipse(ctx, 9, 16, 6, 4, 'rgba(255,255,255,0.95)');
    });
    // glint 32×32: 4-point star sparkle (flashlight crate)
    p.glint = draw(32, 32, (ctx) => {
        const g = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
        g.addColorStop(0, 'rgba(255,255,240,0.9)'); g.addColorStop(0.25, 'rgba(255,240,190,0.3)'); g.addColorStop(1, 'rgba(255,240,190,0)');
        ctx.fillStyle = g; ctx.fillRect(0, 0, 32, 32);
        ctx.fillStyle = '#fffbea';
        ctx.beginPath(); ctx.moveTo(16, 1); ctx.lineTo(17.5, 14.5); ctx.lineTo(31, 16); ctx.lineTo(17.5, 17.5); ctx.lineTo(16, 31); ctx.lineTo(14.5, 17.5); ctx.lineTo(1, 16); ctx.lineTo(14.5, 14.5); ctx.closePath(); ctx.fill();
    });
    // soft blob shadow 64×32 for characters (place under sprite, depth SHADOW or entity-1, no rotation)
    p.shadow_blob = draw(64, 32, (ctx) => {
        softShadow(ctx, (c) => { c.beginPath(); c.ellipse(32, 16, 20, 9, 0, 0, Math.PI * 2); }, 8, 0.55);
    });
    // decals
    p.decal_blood = draw(48, 48, (ctx) => {
        const r = makeRng(1801);
        blobPath(ctx, 24, 24, 13, 10, r, 0.35, 14, r.float(0, 3)); ctx.fillStyle = 'rgba(96,18,16,0.85)'; ctx.fill();
        for (let i = 0; i < 9; i++) { const a = r.float(0, 6.28), dd = r.float(14, 21); circle(ctx, 24 + Math.cos(a) * dd, 24 + Math.sin(a) * dd, r.float(1, 2.6), 'rgba(96,18,16,0.8)'); }
        blobPath(ctx, 21, 21, 5, 3, r, 0.3, 8); ctx.fillStyle = 'rgba(160,50,40,0.4)'; ctx.fill();
    });
    p.decal_tuft = draw(32, 32, (ctx) => {
        const r = makeRng(1802);
        for (let i = 0; i < 16; i++) {
            const x = 16 + r.float(-8, 8), y = 20 + r.float(-3, 3), a = -Math.PI / 2 + r.float(-0.9, 0.9), l = r.float(5, 11);
            ctx.strokeStyle = r.chance(0.5) ? '#86a64e' : '#4c6a2c'; ctx.lineWidth = 1.2;
            ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); ctx.stroke();
        }
    });
    return p;
}
