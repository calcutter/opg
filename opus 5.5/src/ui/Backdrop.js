// Animated haunted-mountain-village backdrop used by Menu and GameOver.
// palettes: 'night' (menu), 'dawn' (victory), 'blood' (defeat).
import Phaser from 'phaser';
import { canvas, rng, uiTex } from './uiTextures.js';

const PAL = {
    night: {
        sky: [[0, '#020309'], [0.4, '#0a0f2c'], [0.75, '#1a1c45'], [1, '#2e2752']],
        stars: 1, moon: true, moonTint: 0xffffff, glow: 0x9fb0ff,
        mtn: ['#1e2449', '#161b3a', '#10132a'], rim: ['#7d88c8', '#5a64a0', '#3a3f6a'],
        fog: 0x8a98c8, fogA: [0.16, 0.2], fg: '#040509', win: 0xffb050, winA: 1
    },
    dawn: {
        sky: [[0, '#191d48'], [0.3, '#4a3670'], [0.58, '#b65a78'], [0.82, '#f49a5a'], [1, '#ffd79a']],
        stars: 0.18, sun: true, glow: 0xffb070,
        mtn: ['#6a4064', '#41284c', '#22152a'], rim: ['#ffc890', '#f0a070', '#c07050'],
        fog: 0xffc8a8, fogA: [0.12, 0.16], fg: '#130a12', win: 0xffc070, winA: 0.45
    },
    blood: {
        sky: [[0, '#020203'], [0.45, '#0c0710'], [0.8, '#260b17'], [1, '#3a0e1e']],
        stars: 0.6, moon: true, moonTint: 0xff7a60, glow: 0xd03a2a,
        mtn: ['#14101f', '#0d0a16', '#07060c'], rim: ['#a03a3a', '#7a2a30', '#4a1a22'],
        fog: 0x8a3040, fogA: [0.14, 0.18], fg: '#030203', win: 0xff6030, winA: 0.55
    }
};

function mixHex(a, b, t) {
    const A = parseInt(a.slice(1), 16), B = parseInt(b.slice(1), 16);
    const ch = (sh) => Math.round(((A >> sh) & 255) * (1 - t) + ((B >> sh) & 255) * t);
    return '#' + ((1 << 24) | (ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).slice(1);
}
const ridgeFloor = (p, i) => mixHex(p.mtn[i], p.fg, 0.3);

function skyTex(scene, name) {
    const key = `uifb_sky_${name}`;
    if (!scene.textures.exists(key)) {
        const [c, g] = canvas(4, 512);
        const gr = g.createLinearGradient(0, 0, 0, 512);
        for (const [s, col] of PAL[name].sky) gr.addColorStop(s, col);
        g.fillStyle = gr; g.fillRect(0, 0, 4, 512);
        scene.textures.addCanvas(key, c);
    }
    return key;
}

function moonTex(scene) {
    const key = 'uifb_moon_big';
    if (!scene.textures.exists(key)) {
        const S = 256; const [c, g] = canvas(S, S); const r = rng(42);
        const R = 120;
        let gr = g.createRadialGradient(S * 0.42, S * 0.4, 10, S / 2, S / 2, R);
        gr.addColorStop(0, '#fffbe8'); gr.addColorStop(0.7, '#e6dfc4'); gr.addColorStop(1, '#b8b09a');
        g.fillStyle = gr; g.beginPath(); g.arc(S / 2, S / 2, R, 0, Math.PI * 2); g.fill();
        g.save(); g.beginPath(); g.arc(S / 2, S / 2, R, 0, Math.PI * 2); g.clip();
        for (let i = 0; i < 26; i++) {
            const x = S / 2 + (r() - 0.5) * R * 1.8, y = S / 2 + (r() - 0.5) * R * 1.8, cr = 4 + r() * 22;
            gr = g.createRadialGradient(x + cr * 0.2, y + cr * 0.2, 0, x, y, cr);
            gr.addColorStop(0, 'rgba(120,112,96,0.35)'); gr.addColorStop(0.8, 'rgba(120,112,96,0.18)'); gr.addColorStop(1, 'rgba(120,112,96,0)');
            g.fillStyle = gr; g.beginPath(); g.arc(x, y, cr, 0, Math.PI * 2); g.fill();
        }
        // terminator shading
        gr = g.createLinearGradient(S * 0.2, S * 0.2, S * 0.95, S * 0.9);
        gr.addColorStop(0, 'rgba(0,0,20,0)'); gr.addColorStop(0.7, 'rgba(0,0,20,0.08)'); gr.addColorStop(1, 'rgba(0,0,30,0.4)');
        g.fillStyle = gr; g.fillRect(0, 0, S, S);
        g.restore();
        scene.textures.addCanvas(key, c);
    }
    return key;
}

function ridgeTex(scene, i, name) {
    const key = `uifb_ridge_${name}_${i}`;
    if (scene.textures.exists(key)) return key;
    const W = 1024, H = 420;
    const [c, g] = canvas(W, H);
    const p = PAL[name];
    const r = rng(100 + i * 17);
    const harm = [];
    const n = 4 + i;
    for (let k = 0; k < n; k++) harm.push({ f: [1, 2, 3, 5, 7, 11, 13][k] + (i === 0 ? 0 : Math.floor(r() * 2)), a: (1 / (k + 1)) * (0.6 + r() * 0.6), ph: r() * Math.PI });
    const base = [H * 0.7, H * 0.55, H * 0.45][i];
    const amp = [H * 0.55, H * 0.36, H * 0.22][i];
    const hAt = (x) => {
        let s = 0, tot = 0;
        for (const h of harm) { s += h.a * (1 - Math.abs(Math.sin(Math.PI * h.f * x / W + h.ph))); tot += h.a; }
        s /= tot;
        return base - Math.pow(s, i === 0 ? 1.7 : 1.3) * amp - (r() * 2) * (i === 2 ? 1 : 0);
    };
    const pts = [];
    for (let x = 0; x <= W; x += 4) pts.push([x, hAt(x)]);
    pts[pts.length - 1][1] = pts[0][1];
    g.beginPath(); g.moveTo(0, H);
    for (const [x, y] of pts) g.lineTo(x, y);
    g.lineTo(W, H); g.closePath();
    const gr = g.createLinearGradient(0, H * 0.1, 0, H);
    gr.addColorStop(0, p.mtn[i]); gr.addColorStop(1, ridgeFloor(p, i));
    g.fillStyle = gr; g.fill();
    // snow / rim light along ridge
    g.save(); g.clip();
    g.strokeStyle = p.rim[i]; g.globalAlpha = [0.55, 0.35, 0.22][i]; g.lineWidth = [3, 2, 2][i];
    g.beginPath(); pts.forEach(([x, y], j) => (j ? g.lineTo(x, y + 1) : g.moveTo(x, y + 1))); g.stroke();
    if (i === 0) { // snow caps on the far range
        g.globalAlpha = 0.18; g.fillStyle = p.rim[0];
        const snowLine = base - amp * 0.62;
        g.beginPath(); g.moveTo(0, snowLine);
        for (const [x, y] of pts) g.lineTo(x, Math.min(snowLine + Math.sin(x * 0.07) * 6, Math.max(y, snowLine - 200)));
        g.lineTo(W, snowLine); g.closePath(); g.fill();
    }
    g.restore();
    if (i === 2) { // small pines along the near ridge
        g.fillStyle = PAL[name].fg; g.globalAlpha = 0.85;
        for (let x = 0; x < W; x += 6 + r() * 10) {
            const y = hAt(x) + 4, h = 10 + r() * 22;
            g.beginPath(); g.moveTo(x, y - h); g.lineTo(x + h * 0.28, y); g.lineTo(x - h * 0.28, y); g.closePath(); g.fill();
        }
    }
    scene.textures.addCanvas(key, c);
    return key;
}

function pine(g, x, y, h, col) {
    g.fillStyle = col;
    const tiers = Math.max(4, Math.round(h / 22));
    for (let t = 0; t < tiers; t++) {
        const ty = y - h + (t / tiers) * h * 0.9;
        const w = h * (0.1 + 0.26 * (t + 1) / tiers);
        g.beginPath(); g.moveTo(x, ty - h * 0.06); g.lineTo(x + w, ty + h / tiers * 1.5); g.lineTo(x - w, ty + h / tiers * 1.5); g.closePath(); g.fill();
    }
    g.fillRect(x - h * 0.025, y - h * 0.12, h * 0.05, h * 0.14);
}

// Foreground: hill, pines and village roofs. Returns {key, windows:[{x,y,w,h}]} in texture px.
function foregroundTex(scene, W, H, name) {
    const key = `uifb_fg_${name}_${W}x${H}`;
    const cacheKey = key + '_win';
    if (scene.textures.exists(key) && scene.registry.get(cacheKey)) return { key, windows: scene.registry.get(cacheKey) };
    const [c, g] = canvas(W, H);
    const col = PAL[name].fg;
    const r = rng(9 + W);
    const groundY = (x) => H * 0.72 + Math.sin(x / W * Math.PI * 2 + 0.6) * H * 0.07 + Math.sin(x / W * Math.PI * 5) * H * 0.025;
    const windows = [];
    // back pines (slightly lighter for depth)
    const back = mixHex(PAL[name].mtn[2], col, 0.7);
    for (let x = -20; x < W + 20; x += 14 + r() * 26) {
        const edge = Math.min(x, W - x) / W; // 0 at edges
        if (edge > 0.22 && r() < 0.55) continue;
        pine(g, x, groundY(x) - H * 0.04, H * (0.32 + r() * 0.3) * (edge < 0.15 ? 1.25 : 0.8), back);
    }
    // houses
    const houses = [];
    const slots = [0.2, 0.3, 0.38, 0.62, 0.7, 0.8, 0.88];
    for (const s of slots) if (r() < 0.85) houses.push(s * W + (r() - 0.5) * W * 0.03);
    const chapelX = W * (0.5 + (r() - 0.5) * 0.06);
    const drawHouse = (hx, scale, isChapel) => {
        const gy = groundY(hx) + 6;
        const hw = (isChapel ? 120 : 90 + r() * 70) * scale, hh = (isChapel ? 100 : 60 + r() * 30) * scale;
        const roofH = hw * (0.55 + r() * 0.2);
        g.fillStyle = col;
        g.fillRect(hx - hw / 2, gy - hh, hw, hh + 20);
        g.beginPath(); g.moveTo(hx - hw / 2 - 10 * scale, gy - hh + 2); g.lineTo(hx, gy - hh - roofH); g.lineTo(hx + hw / 2 + 10 * scale, gy - hh + 2); g.closePath(); g.fill();
        if (isChapel) {
            const tw = 34 * scale, th = 120 * scale;
            g.fillRect(hx - tw / 2, gy - hh - roofH * 0.5 - th, tw, th);
            g.beginPath(); g.moveTo(hx - tw / 2 - 4, gy - hh - roofH * 0.5 - th); g.lineTo(hx, gy - hh - roofH * 0.5 - th - 80 * scale); g.lineTo(hx + tw / 2 + 4, gy - hh - roofH * 0.5 - th); g.closePath(); g.fill();
            const cy = gy - hh - roofH * 0.5 - th - 80 * scale;
            g.fillRect(hx - 2 * scale, cy - 30 * scale, 4 * scale, 30 * scale); g.fillRect(hx - 10 * scale, cy - 22 * scale, 20 * scale, 4 * scale);
            windows.push({ x: hx - 5 * scale, y: gy - hh - roofH * 0.5 - th * 0.7, w: 10 * scale, h: 20 * scale, round: true });
            windows.push({ x: hx - 7 * scale, y: gy - hh * 0.75, w: 14 * scale, h: 28 * scale, round: true });
        } else {
            // chimney
            if (r() < 0.8) { const cx = hx + (r() < 0.5 ? -1 : 1) * hw * 0.25; g.fillRect(cx - 7 * scale, gy - hh - roofH * 0.75, 14 * scale, roofH * 0.5); }
            const nw = r() < 0.5 ? 1 : 2;
            for (let k = 0; k < nw; k++) {
                if (r() < 0.25) continue;
                const wx = hx + (nw === 1 ? 0 : (k ? 1 : -1) * hw * 0.24);
                windows.push({ x: wx - 8 * scale, y: gy - hh * 0.72, w: 16 * scale, h: 18 * scale });
            }
            if (r() < 0.4) windows.push({ x: hx - 5 * scale, y: gy - hh - roofH * 0.45, w: 10 * scale, h: 10 * scale });
        }
    };
    const sc = H / 380;
    for (const hx of houses) drawHouse(hx, sc * (0.75 + r() * 0.3), false);
    drawHouse(chapelX, sc * 0.85, true);
    // ground hill
    g.fillStyle = col;
    g.beginPath(); g.moveTo(0, H);
    for (let x = 0; x <= W; x += 8) g.lineTo(x, groundY(x));
    g.lineTo(W, H); g.closePath(); g.fill();
    // fence posts & graves near chapel
    for (let x = chapelX + 90 * sc; x < chapelX + 220 * sc; x += 22 * sc) {
        const y = groundY(x);
        g.fillRect(x, y - 16 * sc, 5 * sc, 18 * sc);
    }
    for (let k = 0; k < 4; k++) {
        const x = chapelX - 110 * sc - k * 34 * sc, y = groundY(x) + 2;
        g.beginPath(); g.arc(x, y - 14 * sc, 8 * sc, Math.PI, 0); g.lineTo(x + 8 * sc, y); g.lineTo(x - 8 * sc, y); g.fill();
    }
    // front pines at edges framing the scene
    for (let x = -30; x < W + 30; x += 18 + r() * 30) {
        const edge = Math.min(x, W - x) / W;
        if (edge > 0.16) continue;
        pine(g, x, H + 10, H * (0.7 + r() * 0.5) * (1 - edge * 2.2), col);
    }
    if (scene.textures.exists(key)) scene.textures.remove(key);
    scene.textures.addCanvas(key, c);
    scene.registry.set(cacheKey, windows);
    return { key, windows };
}

function vignetteTex(scene) {
    const key = 'uifb_vignette';
    if (!scene.textures.exists(key)) {
        const [c, g] = canvas(512, 320);
        const gr = g.createRadialGradient(256, 150, 60, 256, 160, 330);
        gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(0.6, 'rgba(0,0,0,0.25)'); gr.addColorStop(1, 'rgba(0,0,0,0.85)');
        g.fillStyle = gr; g.fillRect(0, 0, 512, 320);
        scene.textures.addCanvas(key, c);
    }
    return key;
}

// Horizontally tileable fog band with a soft vertical envelope (no hard edges).
function fogStripTex(scene) {
    const key = 'uifb_fogstrip';
    if (scene.textures.exists(key)) return key;
    const W = 512, H = 256;
    const [c, g] = canvas(W, H); const r = rng(77);
    for (let i = 0; i < 90; i++) {
        const x = r() * W, y = H * (0.25 + r() * 0.5), rad = 30 + r() * 90, a = 0.05 + r() * 0.08;
        for (const dx of [-W, 0, W]) {
            const gr = g.createRadialGradient(x + dx, y, 0, x + dx, y, rad);
            gr.addColorStop(0, `rgba(255,255,255,${a})`); gr.addColorStop(1, 'rgba(255,255,255,0)');
            g.fillStyle = gr; g.fillRect(x + dx - rad, y - rad, rad * 2, rad * 2);
        }
    }
    // vertical envelope
    g.globalCompositeOperation = 'destination-in';
    const gr = g.createLinearGradient(0, 0, 0, H);
    gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(0.35, 'rgba(0,0,0,1)'); gr.addColorStop(0.65, 'rgba(0,0,0,1)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(0, 0, W, H);
    scene.textures.addCanvas(key, c);
    return key;
}

function windowTex(scene) {
    const key = 'uifb_window';
    if (!scene.textures.exists(key)) {
        const [c, g] = canvas(16, 16);
        const gr = g.createLinearGradient(0, 0, 0, 16);
        gr.addColorStop(0, '#ffe0a0'); gr.addColorStop(1, '#ff9a30');
        g.fillStyle = gr; g.fillRect(0, 0, 16, 16);
        g.fillStyle = 'rgba(40,20,5,0.8)'; g.fillRect(7, 0, 2, 16); g.fillRect(0, 7, 16, 2);
        scene.textures.addCanvas(key, c);
    }
    return key;
}

/**
 * Build the backdrop into a container (depth 0). Returns { root, update(time, delta), sunY, moon }.
 * @param {Phaser.Scene} scene
 * @param {'night'|'dawn'|'blood'} name
 */
export function buildBackdrop(scene, name = 'night') {
    const W = scene.scale.width, H = scene.scale.height;
    const p = PAL[name];
    const root = scene.add.container(0, 0).setDepth(0);
    const add = (o) => { root.add(o); return o; };
    const r = rng(1234);
    const S = H / 900; // vertical scale

    add(scene.add.image(0, 0, skyTex(scene, name)).setOrigin(0).setDisplaySize(W, H));

    // stars
    const radial = uiTex(scene, 'light_radial');
    if (p.stars > 0) {
        const gfx = add(scene.add.graphics());
        const n = Math.round((W * H) / 9000 * p.stars);
        for (let i = 0; i < n; i++) {
            const y = Math.pow(r(), 1.6) * H * 0.62;
            gfx.fillStyle(0xffffff, (0.15 + r() * 0.55) * (1 - y / (H * 0.7)) * Math.min(1, p.stars * 1.5));
            gfx.fillCircle(r() * W, y, r() < 0.92 ? 1 : 1.8);
        }
        const tw = Math.round(28 * p.stars);
        for (let i = 0; i < tw; i++) {
            const s = add(scene.add.image(r() * W, Math.pow(r(), 1.4) * H * 0.5, radial).setScale(0.04 + r() * 0.05).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0.2));
            scene.tweens.add({ targets: s, alpha: { from: 0.15, to: 0.9 * p.stars + 0.1 }, duration: 900 + r() * 2200, yoyo: true, repeat: -1, delay: r() * 3000, ease: 'Sine.easeInOut' });
        }
    }

    const out = { root };
    // moon / sun
    if (p.moon) {
        const mx = W * 0.84, my = H * 0.2, mr = 78 * S;
        const glow = add(scene.add.image(mx, my, radial).setScale(mr * 7 / 256).setTint(p.glow).setAlpha(0.35).setBlendMode(Phaser.BlendModes.ADD));
        const glow2 = add(scene.add.image(mx, my, radial).setScale(mr * 3 / 256).setTint(0xffffff).setAlpha(0.25).setBlendMode(Phaser.BlendModes.ADD));
        const moon = add(scene.add.image(mx, my, moonTex(scene)).setDisplaySize(mr * 2.1, mr * 2.1).setTint(p.moonTint));
        scene.tweens.add({ targets: glow, alpha: 0.45, scale: glow.scale * 1.06, duration: 3500, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
        scene.tweens.add({ targets: [moon, glow, glow2], y: my + 10 * S, duration: 12000, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
        out.moon = moon;
    }
    if (p.sun) {
        const sx = W * 0.5, sy = H * 0.66, sr = 120 * S;
        const g1 = add(scene.add.image(sx, sy, radial).setScale(sr * 12 / 256).setTint(0xff9a50).setAlpha(0.55).setBlendMode(Phaser.BlendModes.ADD));
        const g2 = add(scene.add.image(sx, sy, radial).setScale(sr * 4 / 256).setTint(0xffd080).setAlpha(0.7).setBlendMode(Phaser.BlendModes.ADD));
        const sun = add(scene.add.circle(sx, sy, sr, 0xffe6a8));
        const rays = add(scene.add.graphics({ x: sx, y: sy }).setBlendMode(Phaser.BlendModes.ADD));
        for (let i = 0; i < 18; i++) {
            const a = (i / 18) * Math.PI * 2; const len = sr * (3.5 + (i % 3));
            rays.fillStyle(0xffc070, 0.07);
            rays.beginPath(); rays.moveTo(0, 0);
            rays.lineTo(Math.cos(a - 0.05) * len, Math.sin(a - 0.05) * len); rays.lineTo(Math.cos(a + 0.05) * len, Math.sin(a + 0.05) * len);
            rays.closePath(); rays.fillPath();
        }
        scene.tweens.add({ targets: rays, angle: 360, duration: 120000, repeat: -1 });
        scene.tweens.add({ targets: [g1, g2], alpha: '+=0.12', duration: 2600, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
        out.sun = sun; out.sunParts = [sun, g1, g2, rays];
    }

    // mountain ranges (tileable, drifting)
    const ridges = [];
    const ridgeBase = [H * 0.64, H * 0.71, H * 0.77];
    const fogKey = fogStripTex(scene);
    for (let i = 0; i < 3; i++) {
        const key = ridgeTex(scene, i, name);
        const sc = S * [1.25, 1.15, 1.0][i];
        const ts = add(scene.add.tileSprite(0, ridgeBase[i] + 2, W / sc + 4, 420, key).setOrigin(0, 1).setScale(sc));
        add(scene.add.rectangle(0, ridgeBase[i], W, H - ridgeBase[i], Phaser.Display.Color.HexStringToColor(ridgeFloor(p, i)).color).setOrigin(0));
        ts.tilePositionX = r() * 1024;
        ridges.push({ ts, speed: [3, 7, 13][i] / sc });
        if (i === 1) {
            const f = add(scene.add.tileSprite(0, H * 0.5, W / (H * 0.3 / 256), 256, fogKey).setOrigin(0).setScale(H * 0.3 / 256).setTint(p.fog).setAlpha(p.fogA[0] * 2.2).setBlendMode(Phaser.BlendModes.ADD));
            ridges.push({ ts: f, speed: 10, fog: true });
        }
    }

    // valley haze behind the village so roof silhouettes read
    const vhS = H * 0.34 / 256;
    const vh = add(scene.add.tileSprite(0, H * 0.6, W / vhS, 256, fogKey).setOrigin(0).setScale(vhS).setTint(p.fog).setAlpha(0.55).setBlendMode(Phaser.BlendModes.ADD));
    ridges.push({ ts: vh, speed: 6, fog: true });

    // foreground village
    const fgH = Math.round(H * 0.42);
    const fg = foregroundTex(scene, Math.round(W), fgH, name);
    const fgY = H - fgH;
    add(scene.add.image(0, fgY, fg.key).setOrigin(0));
    const winKey = windowTex(scene);
    const lights = [];
    for (const w of fg.windows) {
        const wx = w.x + w.w / 2, wy = fgY + w.y + w.h / 2;
        const glow = add(scene.add.image(wx, wy, radial).setScale(Math.max(w.w, w.h) * 4 / 256).setTint(p.win).setAlpha(0.45 * p.winA).setBlendMode(Phaser.BlendModes.ADD));
        const pane = add(scene.add.image(wx, wy, winKey).setDisplaySize(w.w, w.h).setTint(p.win).setAlpha(p.winA));
        lights.push({ glow, pane, base: p.winA, t: r() * 10, sp: 2 + r() * 4, out: r() < 0.15 });
    }

    // front fog
    const ffS = H * 0.36 / 256;
    const ff = add(scene.add.tileSprite(0, H * 0.7, W / ffS, 256, fogKey).setOrigin(0).setScale(ffS).setTint(p.fog).setAlpha(p.fogA[1] * 2.2).setBlendMode(Phaser.BlendModes.ADD));
    ff.tilePositionX = 200;
    ridges.push({ ts: ff, speed: 22, fog: true });

    // fireflies / drifting motes
    const motes = [];
    for (let i = 0; i < 14; i++) {
        const m = add(scene.add.image(r() * W, H * (0.6 + r() * 0.35), radial).setScale(0.05 + r() * 0.04).setTint(name === 'dawn' ? 0xffe0b0 : 0xd8ff90).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0));
        motes.push({ m, bx: m.x, by: m.y, ph: r() * 10, sp: 0.2 + r() * 0.5, amp: 30 + r() * 60 });
    }

    add(scene.add.image(0, 0, vignetteTex(scene)).setOrigin(0).setDisplaySize(W, H));

    let flickT = 0;
    out.update = (time, delta) => {
        const dt = delta / 1000;
        for (const rd of ridges) rd.ts.tilePositionX += rd.speed * dt;
        flickT += dt;
        for (const L of lights) {
            L.t += dt * L.sp;
            let a = L.base * (0.82 + 0.12 * Math.sin(L.t) + 0.06 * Math.sin(L.t * 3.7));
            if (L.out) a *= (Math.sin(flickT * 0.3 + L.sp) > 0.6 ? 0.1 : 1); // a lamp that goes out now & then
            L.pane.alpha = a; L.glow.alpha = a * 0.5;
        }
        const ts = time / 1000;
        for (const M of motes) {
            M.m.x = M.bx + Math.sin(ts * M.sp + M.ph) * M.amp;
            M.m.y = M.by + Math.cos(ts * M.sp * 0.7 + M.ph) * M.amp * 0.4;
            M.m.alpha = Math.max(0, Math.sin(ts * M.sp * 2 + M.ph)) * 0.7;
        }
    };
    out.destroy = () => root.destroy();
    return out;
}
