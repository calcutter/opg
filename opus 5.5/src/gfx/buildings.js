// Per-footprint building roofs (top-down). makeBuildingTexture(scene, key, w, h, kind, roofVariant)
// Creates `key` (w×h roof), `${key}_shadow` ((w+48)×(h+48) soft drop shadow, place centred on the building centre
// offset by (+10, +14)), and `${key}_base` (w×h floor/wall plan, for when the roof is faded out).
import { makeCanvas, makeRng, shade, grain, softShadow, circle } from './util.js';

const ROOFS = [
    { name: 'slate', base: '#5e6670', light: '#7d8792', dark: '#424951', line: '#2f343a' },
    { name: 'thatch', base: '#a98a52', light: '#c6a86c', dark: '#7d6438', line: '#5e4a28' },
    { name: 'tile', base: '#9c4c36', light: '#bb6a4c', dark: '#723524', line: '#4e2418' }
];

function hashKey(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }

// Draw one roof plane (rectangle) with courses parallel to the ridge. `along` = 'x' means ridge runs along X.
function roofPlane(ctx, x, y, w, h, pal, lit, along, variant, rng, towardRidge) {
    ctx.save();
    ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
    const base = lit ? pal.light : pal.dark;
    // gradient: darker toward eave (away from ridge)
    const g = towardRidge === 'down' ? ctx.createLinearGradient(0, y, 0, y + h)
        : towardRidge === 'up' ? ctx.createLinearGradient(0, y + h, 0, y)
            : towardRidge === 'right' ? ctx.createLinearGradient(x, 0, x + w, 0) : ctx.createLinearGradient(x + w, 0, x, 0);
    g.addColorStop(0, shade(base, -0.18)); g.addColorStop(1, shade(base, 0.06));
    ctx.fillStyle = g; ctx.fillRect(x, y, w, h);
    const len = along === 'x' ? w : h, depth = along === 'x' ? h : w;
    const course = variant === 1 ? 5 : 7;
    for (let d = 0; d < depth; d += course) {
        const off = (Math.floor(d / course) % 2) * (variant === 2 ? 5 : 6);
        if (variant === 1) {
            // thatch: dense straw strokes perpendicular to courses + bundle line
            for (let s = 0; s < len; s += 2) {
                const L = rng.float(3, 7);
                ctx.fillStyle = rng.chance(0.5) ? shade(base, rng.float(0.05, 0.2)) : shade(base, -rng.float(0.1, 0.3));
                if (along === 'x') ctx.fillRect(x + s, y + d + rng.float(0, 2), 1, L); else ctx.fillRect(x + d + rng.float(0, 2), y + s, L, 1);
            }
            ctx.fillStyle = 'rgba(60,40,20,0.35)';
            if (along === 'x') ctx.fillRect(x, y + d, w, 1); else ctx.fillRect(x + d, y, 1, h);
            continue;
        }
        // course line (shadow under overlapping row)
        ctx.fillStyle = pal.line; ctx.globalAlpha = 0.6;
        if (along === 'x') ctx.fillRect(x, y + d, w, 1); else ctx.fillRect(x + d, y, 1, h);
        ctx.globalAlpha = 1;
        const unit = variant === 2 ? 10 : 12;
        for (let s = -off; s < len; s += unit) {
            const tint = rng.float(-0.1, 0.1);
            ctx.fillStyle = shade(base, tint);
            if (along === 'x') ctx.fillRect(x + s + 1, y + d + 1, unit - 1, course - 1); else ctx.fillRect(x + d + 1, y + s + 1, course - 1, unit - 1);
            // vertical joint
            ctx.fillStyle = pal.line; ctx.globalAlpha = 0.45;
            if (along === 'x') ctx.fillRect(x + s, y + d, 1, course); else ctx.fillRect(x + d, y + s, course, 1);
            ctx.globalAlpha = 1;
            if (variant === 2) {
                // curved clay tile highlight
                ctx.fillStyle = 'rgba(255,200,170,0.18)';
                if (along === 'x') ctx.fillRect(x + s + 2, y + d + 1, 3, course - 2); else ctx.fillRect(x + d + 1, y + s + 2, course - 2, 3);
            } else if (rng.chance(0.08)) {
                // mossy slate
                ctx.fillStyle = 'rgba(100,130,70,0.45)';
                if (along === 'x') ctx.fillRect(x + s + 2, y + d + 2, 5, 3); else ctx.fillRect(x + d + 2, y + s + 2, 3, 5);
            }
        }
    }
    ctx.restore();
}

function chimney(ctx, x, y, s = 1) {
    softShadow(ctx, (c) => { c.beginPath(); c.rect(x + 3 * s, y + 4 * s, 12 * s, 12 * s); }, 4, 0.6);
    ctx.fillStyle = '#4a3a34'; ctx.fillRect(x, y, 12 * s, 12 * s);
    ctx.fillStyle = '#7a6258'; ctx.fillRect(x, y, 12 * s, 3 * s); ctx.fillRect(x, y, 3 * s, 12 * s);
    ctx.fillStyle = '#6a544a';
    for (let i = 0; i < 3; i++) ctx.fillRect(x + 1, y + 3 * s + i * 3 * s, 10 * s, 1);
    ctx.fillStyle = '#141010'; ctx.fillRect(x + 3 * s, y + 3 * s, 6 * s, 6 * s);
}

function drawRoof(w, h, kind, variant, seed) {
    const rng = makeRng(seed);
    const pal = ROOFS[variant % 3];
    const [c, ctx] = makeCanvas(w, h);
    const along = w >= h ? 'x' : 'y';
    const eave = 3;
    // overhang rim (dark eave shadow line)
    ctx.fillStyle = shade(pal.dark, -0.45); ctx.fillRect(0, 0, w, h);
    const ix = eave, iy = eave, iw = w - eave * 2, ih = h - eave * 2;
    if (along === 'x') {
        const mid = Math.round(iy + ih / 2);
        roofPlane(ctx, ix, iy, iw, mid - iy, pal, true, 'x', variant, rng, 'down');
        roofPlane(ctx, ix, mid, iw, iy + ih - mid, pal, false, 'x', variant, rng, 'up');
        // hipped ends for houses: triangular end planes
        if (kind !== 'barn') {
            const hip = Math.min(ih / 2, iw / 4);
            for (const side of [0, 1]) {
                ctx.save();
                ctx.beginPath();
                if (side === 0) { ctx.moveTo(ix, iy); ctx.lineTo(ix + hip, mid); ctx.lineTo(ix, iy + ih); }
                else { ctx.moveTo(ix + iw, iy); ctx.lineTo(ix + iw - hip, mid); ctx.lineTo(ix + iw, iy + ih); }
                ctx.closePath(); ctx.clip();
                roofPlane(ctx, side ? ix + iw - hip : ix, iy, hip, ih, pal, side === 0, 'y', variant, rng, side ? 'left' : 'right');
                ctx.fillStyle = side === 0 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.18)'; ctx.fillRect(ix, iy, iw, ih);
                ctx.restore();
                ctx.strokeStyle = shade(pal.dark, -0.4); ctx.lineWidth = 2;
                ctx.beginPath();
                if (side === 0) { ctx.moveTo(ix, iy); ctx.lineTo(ix + hip, mid); ctx.lineTo(ix, iy + ih); }
                else { ctx.moveTo(ix + iw, iy); ctx.lineTo(ix + iw - hip, mid); ctx.lineTo(ix + iw, iy + ih); }
                ctx.stroke();
            }
            ridge(ctx, ix + hip, mid, ix + iw - hip, mid, pal, variant);
        } else {
            ridge(ctx, ix, mid, ix + iw, mid, pal, variant);
        }
    } else {
        const mid = Math.round(ix + iw / 2);
        roofPlane(ctx, ix, iy, mid - ix, ih, pal, true, 'y', variant, rng, 'right');
        roofPlane(ctx, mid, iy, ix + iw - mid, ih, pal, false, 'y', variant, rng, 'left');
        if (kind !== 'barn') {
            const hip = Math.min(iw / 2, ih / 4);
            for (const side of [0, 1]) {
                ctx.save(); ctx.beginPath();
                if (side === 0) { ctx.moveTo(ix, iy); ctx.lineTo(mid, iy + hip); ctx.lineTo(ix + iw, iy); }
                else { ctx.moveTo(ix, iy + ih); ctx.lineTo(mid, iy + ih - hip); ctx.lineTo(ix + iw, iy + ih); }
                ctx.closePath(); ctx.clip();
                roofPlane(ctx, ix, side ? iy + ih - hip : iy, iw, hip, pal, side === 0, 'x', variant, rng, side ? 'up' : 'down');
                ctx.fillStyle = side === 0 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.18)'; ctx.fillRect(ix, iy, iw, ih);
                ctx.restore();
                ctx.strokeStyle = shade(pal.dark, -0.4); ctx.lineWidth = 2;
                ctx.beginPath();
                if (side === 0) { ctx.moveTo(ix, iy); ctx.lineTo(mid, iy + hip); ctx.lineTo(ix + iw, iy); }
                else { ctx.moveTo(ix, iy + ih); ctx.lineTo(mid, iy + ih - hip); ctx.lineTo(ix + iw, iy + ih); }
                ctx.stroke();
            }
            ridge(ctx, mid, iy + hip, mid, iy + ih - hip, pal, variant);
        } else ridge(ctx, mid, iy, mid, iy + ih, pal, variant);
    }
    // inner eave shadow
    const eg = 6;
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.fillRect(ix, iy + ih - eg / 2, iw, eg / 2); ctx.fillRect(ix + iw - eg / 2, iy, eg / 2, ih);
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.fillRect(ix, iy, iw, 2); ctx.fillRect(ix, iy, 2, ih);

    if (kind === 'house') {
        // chimney on the lit plane, toward one end
        const cx = along === 'x' ? Math.round(w * (rng.chance(0.5) ? 0.7 : 0.3)) : Math.round(w * 0.25);
        const cy = along === 'x' ? Math.round(h * 0.22) : Math.round(h * (rng.chance(0.5) ? 0.68 : 0.32));
        chimney(ctx, cx - 6, cy - 6);
    } else if (kind === 'barn') {
        // ventilation cupola on the ridge + hay patches
        const mx = w / 2, my = h / 2;
        softShadow(ctx, (cc) => { cc.beginPath(); cc.rect(mx - 8, my - 6, 20, 20); }, 5, 0.6);
        ctx.fillStyle = '#5a3a26'; ctx.fillRect(mx - 10, my - 10, 20, 20);
        ctx.fillStyle = '#7a5236'; ctx.fillRect(mx - 10, my - 10, 20, 10);
        ctx.strokeStyle = '#2e1e14'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(mx - 10, my - 10); ctx.lineTo(mx + 10, my + 10); ctx.moveTo(mx + 10, my - 10); ctx.lineTo(mx - 10, my + 10); ctx.stroke();
        for (let i = 0; i < 3; i++) { ctx.fillStyle = 'rgba(200,170,90,0.35)'; ctx.fillRect(rng.float(8, w - 20), rng.float(8, h - 14), 10, 4); }
    } else if (kind === 'chapel') {
        // square bell tower at one end with pyramid roof and cross
        const ts = Math.max(30, Math.min(56, Math.min(w, h) * 0.62)) | 0;
        const tx = along === 'x' ? 4 : (w - ts) / 2, ty = along === 'x' ? (h - ts) / 2 : 4;
        softShadow(ctx, (cc) => { cc.beginPath(); cc.rect(tx + 6, ty + 8, ts, ts); }, 8, 0.65);
        ctx.fillStyle = '#5c5850'; ctx.fillRect(tx, ty, ts, ts);
        const tcx = tx + ts / 2, tcy = ty + ts / 2, m = 3;
        const tri = (ax, ay, bx, by, col) => { ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.lineTo(tcx, tcy); ctx.closePath(); ctx.fillStyle = col; ctx.fill(); };
        const tp = ROOFS[0];
        tri(tx + m, ty + m, tx + ts - m, ty + m, tp.light);
        tri(tx + m, ty + m, tx + m, ty + ts - m, shade(tp.light, -0.05));
        tri(tx + ts - m, ty + m, tx + ts - m, ty + ts - m, tp.dark);
        tri(tx + m, ty + ts - m, tx + ts - m, ty + ts - m, shade(tp.dark, -0.12));
        ctx.strokeStyle = tp.line; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(tx + m, ty + m); ctx.lineTo(tx + ts - m, ty + ts - m); ctx.moveTo(tx + ts - m, ty + m); ctx.lineTo(tx + m, ty + ts - m); ctx.stroke();
        // cross (seen from above, with its own little shadow)
        ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.fillRect(tcx - 1, tcy - 5, 4, 14); ctx.fillRect(tcx - 4, tcy - 1, 10, 4);
        ctx.fillStyle = '#d8c27a'; ctx.fillRect(tcx - 2, tcy - 7, 3, 14); ctx.fillRect(tcx - 5, tcy - 3, 11, 3);
        // small round window (rose) at the other end
        const rx = along === 'x' ? w - 14 : w / 2, ry = along === 'x' ? h / 2 : h - 14;
        circle(ctx, rx, ry, 4, '#2a2420');
    }
    grain(ctx, 0, 0, w, h, rng, 9);
    return c;
}

function ridge(ctx, x1, y1, x2, y2, pal, variant) {
    ctx.lineCap = 'butt';
    ctx.strokeStyle = shade(pal.dark, -0.45); ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    ctx.strokeStyle = variant === 1 ? '#8a7040' : shade(pal.base, 0.05); ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.22)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(x1, y1 - (y1 === y2 ? 1 : 0)); ctx.lineTo(x2, y2 - (y1 === y2 ? 1 : 0)); ctx.stroke();
}

function drawShadow(w, h) {
    const p = 24;
    const [c, ctx] = makeCanvas(w + p * 2, h + p * 2);
    softShadow(ctx, (cc) => { cc.beginPath(); cc.rect(p, p, w, h); }, 14, 0.55);
    return c;
}

function drawBase(w, h, kind, seed) {
    const rng = makeRng(seed + 7);
    const [c, ctx] = makeCanvas(w, h);
    // stone walls
    ctx.fillStyle = kind === 'barn' ? '#5a3e28' : '#6e6a62'; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < (w + h) / 3; i++) { ctx.fillStyle = shade('#7e7a70', rng.float(-0.2, 0.15)); ctx.fillRect(rng.float(0, w), rng.float(0, h), 6, 4); }
    // wooden floor inside
    const t = 6;
    ctx.fillStyle = '#6a4c30'; ctx.fillRect(t, t, w - t * 2, h - t * 2);
    for (let x = t; x < w - t; x += 8) { ctx.fillStyle = 'rgba(40,26,14,0.5)'; ctx.fillRect(x, t, 1, h - t * 2); }
    // door gap at the bottom wall
    ctx.fillStyle = '#4a3420'; ctx.fillRect(w / 2 - 8, h - t, 16, t);
    return c;
}

export function makeBuildingTexture(scene, key, w, h, kind = 'house', roofVariant = 0) {
    w = Math.max(16, Math.round(w)); h = Math.max(16, Math.round(h));
    const tm = scene.textures;
    if (tm.exists(key)) return key;
    const seed = hashKey(`${key}|${w}|${h}|${kind}|${roofVariant}`);
    tm.addCanvas(key, drawRoof(w, h, kind, roofVariant, seed));
    if (!tm.exists(key + '_shadow')) tm.addCanvas(key + '_shadow', drawShadow(w, h));
    if (!tm.exists(key + '_base')) tm.addCanvas(key + '_base', drawBase(w, h, kind, seed));
    return key;
}
