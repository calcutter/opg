// Procedural app icon generator (no dependencies): a moon over a pine silhouette with "OPG".
// Writes build/icon.png (1024, rounded macOS-style), build/icon-square.png (1024 full-bleed, no alpha),
// build/icon.ico (Windows), build/icon.icns (macOS, via iconutil if available), build/icons/*.png (Linux),
// and — if the native projects exist — the iOS AppIcon + splash and Android mipmaps/splash.
// Usage: node scripts/gen-icons.mjs
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = (...p) => path.join(ROOT, ...p);

// ---------- PNG encoder ----------
const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
    return t;
})();
function crc32(buf) { let c = 0xffffffff; for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function chunk(type, data) {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, crc]);
}
function encodePNG(w, h, rgba, alpha = true) {
    const ch = alpha ? 4 : 3;
    const raw = Buffer.alloc((w * ch + 1) * h);
    for (let y = 0; y < h; y++) {
        raw[y * (w * ch + 1)] = 0;
        for (let x = 0; x < w; x++) {
            const s = (y * w + x) * 4, d = y * (w * ch + 1) + 1 + x * ch;
            raw[d] = rgba[s]; raw[d + 1] = rgba[s + 1]; raw[d + 2] = rgba[s + 2]; if (alpha) raw[d + 3] = rgba[s + 3];
        }
    }
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = alpha ? 6 : 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

// ---------- scene ----------
const hex = (h) => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];
const C = {
    skyTop: hex('#04050c'), skyLow: hex('#1d2a4f'), glow: hex('#6d7fb8'), moon: hex('#f4ead0'), crater: hex('#d9cba6'),
    ridge: hex('#121a33'), pineBack: hex('#0a1022'), pineFront: hex('#020309'), text: hex('#ffcf7a'), star: hex('#dfe6ff'),
};
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
function hash(n) { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); }

const STARS = Array.from({ length: 70 }, (_, i) => ({ x: hash(i * 3.1), y: hash(i * 7.7) * 0.6, r: 0.0025 + hash(i * 1.3) * 0.004 }));
const MOON = { x: 0.62, y: 0.33, r: 0.19 };
const CRATERS = [[-0.06, -0.05, 0.035], [0.05, 0.03, 0.05], [-0.02, 0.08, 0.025], [0.08, -0.08, 0.02]];
function ridgeY(x) { return 0.6 + 0.035 * Math.sin(x * 9.0 + 1.2) + 0.02 * Math.sin(x * 23.0) ; }
// pines: [cx, baseY, height, halfWidth]
const PINES_BACK = [];
for (let i = 0; i < 14; i++) { const x = i / 13; PINES_BACK.push([x + (hash(i + 40) - 0.5) * 0.05, 0.78, 0.17 + hash(i + 50) * 0.1, 0.055]); }
const PINES_FRONT = [[0.06, 0.86, 0.42, 0.11], [0.2, 0.86, 0.3, 0.085], [0.86, 0.86, 0.36, 0.1], [0.97, 0.86, 0.46, 0.11], [0.74, 0.86, 0.22, 0.07], [0.33, 0.86, 0.2, 0.065]];
function inPine(px, py, [cx, by, h, hw]) {
    if (py > by || py < by - h) { // trunk
        return py > by && py < by + 0.03 && Math.abs(px - cx) < hw * 0.12;
    }
    // three stacked tiers
    const t = (by - py) / h; // 0 at base, 1 at tip
    for (let k = 0; k < 3; k++) {
        const t0 = k * 0.28, t1 = t0 + 0.5;
        if (t >= t0 && t <= t1) {
            const local = (t - t0) / (t1 - t0);
            const w = hw * (1 - k * 0.25) * (1 - local);
            if (Math.abs(px - cx) < w) return true;
        }
    }
    return false;
}
function segDist(px, py, ax, ay, bx, by) {
    const pax = px - ax, pay = py - ay, bax = bx - ax, bay = by - ay;
    const h = clamp01((pax * bax + pay * bay) / (bax * bax + bay * bay));
    return Math.hypot(pax - bax * h, pay - bay * h);
}
function roundBoxSd(px, py, cx, cy, bx, by, r) {
    const qx = Math.abs(px - cx) - bx + r, qy = Math.abs(py - cy) - by + r;
    return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}
// Letters OPG
const LH = 0.15, LW = 0.115, ST = 0.03, GAP = 0.04, TY = 0.885;
const TX0 = 0.5 - (3 * LW + 2 * GAP) / 2;
function inText(px, py) {
    const half = ST / 2;
    // O
    let cx = TX0 + LW / 2;
    if (Math.abs(roundBoxSd(px, py, cx, TY, LW / 2 - half, LH / 2 - half, LW / 2 - half)) < half) return true;
    // P
    let x0 = TX0 + LW + GAP + half;
    if (segDist(px, py, x0, TY - LH / 2 + half, x0, TY + LH / 2 - half) < half) return true;
    const bowlH = LH * 0.62;
    const bcx = x0 + (LW - ST) / 2, bcy = TY - LH / 2 + bowlH / 2;
    if (px >= x0 && Math.abs(roundBoxSd(px, py, bcx, bcy, (LW - ST) / 2, bowlH / 2 - half, bowlH / 2 - half)) < half) return true;
    // G
    cx = TX0 + 2 * (LW + GAP) + LW / 2;
    if (Math.abs(roundBoxSd(px, py, cx, TY, LW / 2 - half, LH / 2 - half, LW / 2 - half)) < half) {
        if (!(px > cx + LW * 0.2 && py < TY - half * 0.2 && py > TY - LH * 0.3)) return true;
    }
    if (segDist(px, py, cx + LW * 0.08, TY + half * 0.3, cx + LW / 2 - half, TY + half * 0.3) < half) return true;
    return false;
}

function shade(px, py) {
    // sky
    let col = mix(C.skyTop, C.skyLow, clamp01(py / 0.75) ** 1.4);
    const dm = Math.hypot(px - MOON.x, py - MOON.y);
    col = mix(col, C.glow, 0.55 * Math.exp(-((dm - MOON.r) ** 2) / 0.012) * (dm > MOON.r ? 1 : 0));
    for (const s of STARS) if (Math.hypot(px - s.x, py - s.y) < s.r && Math.hypot(px - MOON.x, py - MOON.y) > MOON.r * 1.5) col = mix(col, C.star, 0.85);
    if (dm < MOON.r) {
        col = C.moon;
        for (const [ox, oy, r] of CRATERS) if (Math.hypot(px - MOON.x - ox, py - MOON.y - oy) < r) col = C.crater;
        // soft terminator
        col = mix(col, C.crater, clamp01((px - MOON.x + MOON.r) / (2 * MOON.r)) * 0.25);
    }
    if (py > ridgeY(px)) col = C.ridge;
    for (const p of PINES_BACK) if (inPine(px, py, p)) { col = C.pineBack; break; }
    if (py > 0.8) col = mix(C.pineBack, C.pineFront, clamp01((py - 0.8) / 0.06));
    for (const p of PINES_FRONT) if (inPine(px, py, p)) { col = C.pineFront; break; }
    if (inText(px, py)) col = C.text;
    return col;
}

// mode: 'square' (full bleed, opaque) | 'rounded' (macOS-style squircle with transparent margin)
//       | 'circle' | 'fg' (adaptive-icon foreground: art scaled into the safe zone, opaque) | 'splash'
function render(size, mode = 'square', ss = 3) {
    const px = new Uint8ClampedArray(size * size * 4);
    const inset = mode === 'rounded' ? 100 / 1024 : 0;
    const body = 1 - inset * 2, rad = 185 / 1024;
    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            let r = 0, g = 0, b = 0, a = 0;
            for (let sy = 0; sy < ss; sy++) for (let sx = 0; sx < ss; sx++) {
                let u = (x + (sx + 0.5) / ss) / size, v = (y + (sy + 0.5) / ss) / size;
                let cov = 1;
                if (mode === 'rounded') {
                    if (roundBoxSd(u, v, 0.5, 0.5, body / 2, body / 2, rad) > 0) cov = 0;
                    u = (u - inset) / body; v = (v - inset) / body;
                } else if (mode === 'circle') {
                    if (Math.hypot(u - 0.5, v - 0.5) > 0.5) cov = 0;
                } else if (mode === 'fg') {
                    u = (u - 0.5) * 1.12 + 0.5; v = (v - 0.5) * 1.12 + 0.5; // safe zone is ~66% of 108dp; show the core
                }
                if (!cov) continue;
                const c = shade(u, v);
                r += c[0]; g += c[1]; b += c[2]; a += 1;
            }
            const n = ss * ss, i = (y * size + x) * 4;
            if (a > 0) { px[i] = (r / a) * 255; px[i + 1] = (g / a) * 255; px[i + 2] = (b / a) * 255; }
            px[i + 3] = (a / n) * 255;
        }
    }
    return px;
}
function writePNG(file, size, mode, alpha = true) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const buf = encodePNG(size, size, render(size, mode, size <= 64 ? 4 : size >= 1024 ? 2 : 3), alpha);
    fs.writeFileSync(file, buf);
    return buf;
}
// Splash: dark field with a small centered icon (rendered as rounded art).
function writeSplash(file, w, h, iconSize) {
    const icon = render(iconSize, 'rounded', 2);
    const bg = [5, 6, 10];
    const px = new Uint8ClampedArray(w * h * 4);
    const ox = Math.floor((w - iconSize) / 2), oy = Math.floor((h - iconSize) / 2);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        let r = bg[0], g = bg[1], b = bg[2];
        const ix = x - ox, iy = y - oy;
        if (ix >= 0 && iy >= 0 && ix < iconSize && iy < iconSize) {
            const j = (iy * iconSize + ix) * 4, a = icon[j + 3] / 255;
            r = r + (icon[j] - r) * a; g = g + (icon[j + 1] - g) * a; b = b + (icon[j + 2] - b) * a;
        }
        px[i] = r; px[i + 1] = g; px[i + 2] = b; px[i + 3] = 255;
    }
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, encodePNG(w, h, px, false));
}

// ---------- outputs ----------
const t0 = Date.now();
writePNG(out('build/icon.png'), 1024, 'rounded');
writePNG(out('build/icon-square.png'), 1024, 'square', false);

// Windows .ico (PNG-compressed entries)
const icoSizes = [16, 24, 32, 48, 64, 128, 256];
const icoImgs = icoSizes.map((s) => encodePNG(s, s, render(s, 'rounded', s <= 64 ? 4 : 3)));
{
    const header = Buffer.alloc(6); header.writeUInt16LE(0, 0); header.writeUInt16LE(1, 2); header.writeUInt16LE(icoSizes.length, 4);
    const dir = Buffer.alloc(16 * icoSizes.length);
    let offset = 6 + dir.length;
    icoSizes.forEach((s, i) => {
        const o = i * 16;
        dir[o] = s >= 256 ? 0 : s; dir[o + 1] = s >= 256 ? 0 : s; dir[o + 2] = 0; dir[o + 3] = 0;
        dir.writeUInt16LE(1, o + 4); dir.writeUInt16LE(32, o + 6);
        dir.writeUInt32LE(icoImgs[i].length, o + 8); dir.writeUInt32LE(offset, o + 12);
        offset += icoImgs[i].length;
    });
    fs.writeFileSync(out('build/icon.ico'), Buffer.concat([header, dir, ...icoImgs]));
}

// Linux icon set
for (const s of [16, 32, 48, 64, 128, 256, 512]) writePNG(out(`build/icons/${s}x${s}.png`), s, 'rounded');

// macOS .icns via iconutil
try {
    const iconset = out('build/icon.iconset');
    fs.rmSync(iconset, { recursive: true, force: true });
    fs.mkdirSync(iconset, { recursive: true });
    for (const s of [16, 32, 128, 256, 512]) {
        writePNG(path.join(iconset, `icon_${s}x${s}.png`), s, 'rounded');
        writePNG(path.join(iconset, `icon_${s}x${s}@2x.png`), s * 2, 'rounded');
    }
    execFileSync('iconutil', ['-c', 'icns', iconset, '-o', out('build/icon.icns')]);
    fs.rmSync(iconset, { recursive: true, force: true });
} catch (e) { console.warn('iconutil unavailable — build/icon.icns not written (electron-builder will derive it from icon.png)'); }


// iOS (if the Capacitor project exists)
const iosAssets = out('ios/App/App/Assets.xcassets');
if (fs.existsSync(iosAssets)) {
    const appIcon = path.join(iosAssets, 'AppIcon.appiconset');
    fs.rmSync(appIcon, { recursive: true, force: true });
    fs.mkdirSync(appIcon, { recursive: true });
    fs.copyFileSync(out('build/icon-square.png'), path.join(appIcon, 'AppIcon-1024.png'));
    fs.writeFileSync(path.join(appIcon, 'Contents.json'), JSON.stringify({
        images: [{ filename: 'AppIcon-1024.png', idiom: 'universal', platform: 'ios', size: '1024x1024' }],
        info: { author: 'xcode', version: 1 },
    }, null, 2));
    const splash = path.join(iosAssets, 'Splash.imageset');
    fs.rmSync(splash, { recursive: true, force: true });
    fs.mkdirSync(splash, { recursive: true });
    writeSplash(path.join(splash, 'splash-2732x2732.png'), 2732, 2732, 360);
    fs.writeFileSync(path.join(splash, 'Contents.json'), JSON.stringify({
        images: [{ idiom: 'universal', filename: 'splash-2732x2732.png', scale: '1x' }, { idiom: 'universal', filename: 'splash-2732x2732.png', scale: '2x' }, { idiom: 'universal', filename: 'splash-2732x2732.png', scale: '3x' }],
        info: { version: 1, author: 'xcode' },
    }, null, 2));
}

// Android (if the Capacitor project exists)
const res = out('android/app/src/main/res');
if (fs.existsSync(res)) {
    const dens = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
    for (const [d, k] of Object.entries(dens)) {
        writePNG(path.join(res, `mipmap-${d}/ic_launcher.png`), Math.round(48 * k), 'square');
        writePNG(path.join(res, `mipmap-${d}/ic_launcher_round.png`), Math.round(48 * k), 'circle');
        writePNG(path.join(res, `mipmap-${d}/ic_launcher_foreground.png`), Math.round(108 * k), 'fg');
    }
    // splash drawables (Capacitor default theme references @drawable/splash)
    for (const dir of fs.readdirSync(res).filter((n) => n.startsWith('drawable'))) {
        const f = path.join(res, dir, 'splash.png');
        if (!fs.existsSync(f)) continue;
        const land = dir.includes('land');
        const [w, h] = dir.includes('xxxhdpi') ? [1920, 1280] : dir.includes('xxhdpi') ? [1600, 960] : dir.includes('xhdpi') ? [1280, 720] : dir.includes('hdpi') ? [800, 480] : dir.includes('mdpi') ? [480, 320] : [960, 640];
        writeSplash(f, land ? w : h, land ? h : w, Math.round(Math.min(w, h) * 0.3));
    }
    const bg = path.join(res, 'values/ic_launcher_background.xml');
    if (fs.existsSync(bg)) fs.writeFileSync(bg, '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#05060A</color>\n</resources>\n');
}
console.log(`icons generated in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
