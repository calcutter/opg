// UI texture lookup with procedural fallbacks.
// uiTex(scene, key) returns the ART texture key if it exists, else a lazily drawn fallback ('uifb_<key>').
// Fallback keys never collide with ART keys, so ART textures win automatically once they exist.

const TAU = Math.PI * 2;

function canvas(w, h) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    return [c, c.getContext('2d')];
}

function roundRect(g, x, y, w, h, r) {
    g.beginPath();
    g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}

// Seeded helper for deterministic fallbacks
function rng(seed) {
    let a = seed >>> 0;
    return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const DRAW = {
    light_radial: () => {
        const [c, g] = canvas(256, 256);
        const gr = g.createRadialGradient(128, 128, 0, 128, 128, 128);
        gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,0.6)');
        gr.addColorStop(0.6, 'rgba(255,255,255,0.18)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
        return c;
    },
    fog0: () => {
        const S = 512; const [c, g] = canvas(S, S); const r = rng(7);
        for (let i = 0; i < 70; i++) {
            const x = r() * S, y = r() * S, rad = 40 + r() * 120, a = 0.05 + r() * 0.09;
            for (let dx = -S; dx <= S; dx += S) for (let dy = -S; dy <= S; dy += S) {
                const gr = g.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, rad);
                gr.addColorStop(0, `rgba(255,255,255,${a})`); gr.addColorStop(1, 'rgba(255,255,255,0)');
                g.fillStyle = gr; g.fillRect(x + dx - rad, y + dy - rad, rad * 2, rad * 2);
            }
        }
        return c;
    },
    joystick_base: () => {
        const [c, g] = canvas(200, 200);
        const gr = g.createRadialGradient(100, 100, 30, 100, 100, 98);
        gr.addColorStop(0, 'rgba(20,18,16,0.15)'); gr.addColorStop(0.85, 'rgba(20,18,16,0.45)'); gr.addColorStop(1, 'rgba(20,18,16,0)');
        g.fillStyle = gr; g.beginPath(); g.arc(100, 100, 98, 0, TAU); g.fill();
        g.strokeStyle = 'rgba(232,224,204,0.55)'; g.lineWidth = 4; g.beginPath(); g.arc(100, 100, 88, 0, TAU); g.stroke();
        g.strokeStyle = 'rgba(240,160,64,0.35)'; g.lineWidth = 2; g.beginPath(); g.arc(100, 100, 80, 0, TAU); g.stroke();
        g.fillStyle = 'rgba(232,224,204,0.5)';
        for (let i = 0; i < 4; i++) {
            const a = i * Math.PI / 2; g.save(); g.translate(100 + Math.cos(a) * 70, 100 + Math.sin(a) * 70); g.rotate(a);
            g.beginPath(); g.moveTo(8, 0); g.lineTo(-4, -7); g.lineTo(-4, 7); g.closePath(); g.fill(); g.restore();
        }
        return c;
    },
    joystick_knob: () => {
        const [c, g] = canvas(96, 96);
        const gr = g.createRadialGradient(40, 36, 4, 48, 48, 44);
        gr.addColorStop(0, 'rgba(250,244,230,0.95)'); gr.addColorStop(0.6, 'rgba(190,178,150,0.85)'); gr.addColorStop(1, 'rgba(90,80,64,0.85)');
        g.fillStyle = gr; g.beginPath(); g.arc(48, 48, 42, 0, TAU); g.fill();
        g.strokeStyle = 'rgba(40,30,20,0.7)'; g.lineWidth = 3; g.stroke();
        return c;
    },
    btn_pause: () => {
        const [c, g] = canvas(72, 72);
        roundRect(g, 3, 3, 66, 66, 14); g.fillStyle = 'rgba(20,18,16,0.6)'; g.fill();
        g.strokeStyle = 'rgba(232,224,204,0.7)'; g.lineWidth = 3; g.stroke();
        g.fillStyle = '#e8e0cc'; g.fillRect(24, 20, 8, 32); g.fillRect(40, 20, 8, 32);
        return c;
    },
    icon_heart: () => {
        const [c, g] = canvas(32, 32);
        g.fillStyle = '#d23a2e';
        g.beginPath(); g.moveTo(16, 28); g.bezierCurveTo(2, 18, 2, 8, 9, 6); g.bezierCurveTo(13, 5, 15, 8, 16, 10);
        g.bezierCurveTo(17, 8, 19, 5, 23, 6); g.bezierCurveTo(30, 8, 30, 18, 16, 28); g.fill();
        g.strokeStyle = '#3a0a08'; g.lineWidth = 2; g.stroke();
        g.fillStyle = 'rgba(255,220,200,0.6)'; g.beginPath(); g.ellipse(10, 11, 3, 2, -0.6, 0, TAU); g.fill();
        return c;
    },
    icon_skull: () => {
        const [c, g] = canvas(32, 32);
        g.fillStyle = '#e8e0cc'; g.beginPath(); g.arc(16, 13, 11, Math.PI, 0); g.lineTo(27, 18);
        g.quadraticCurveTo(24, 22, 22, 22); g.lineTo(22, 28); g.lineTo(10, 28); g.lineTo(10, 22);
        g.quadraticCurveTo(8, 22, 5, 18); g.closePath(); g.fill();
        g.strokeStyle = '#2a2016'; g.lineWidth = 1.5; g.stroke();
        g.fillStyle = '#1a120c'; g.beginPath(); g.ellipse(11, 15, 3.5, 4, 0, 0, TAU); g.ellipse(21, 15, 3.5, 4, 0, 0, TAU); g.fill();
        g.beginPath(); g.moveTo(16, 18); g.lineTo(14, 22); g.lineTo(18, 22); g.closePath(); g.fill();
        g.fillRect(13, 25, 1.5, 3); g.fillRect(16, 25, 1.5, 3); g.fillRect(19, 25, 1.5, 3);
        return c;
    },
    icon_sun: () => {
        const [c, g] = canvas(48, 48);
        const gr = g.createRadialGradient(24, 24, 2, 24, 24, 24);
        gr.addColorStop(0, 'rgba(255,240,180,1)'); gr.addColorStop(0.45, 'rgba(255,190,80,1)'); gr.addColorStop(0.5, 'rgba(255,150,60,0.5)'); gr.addColorStop(1, 'rgba(255,120,40,0)');
        g.fillStyle = gr; g.fillRect(0, 0, 48, 48);
        return c;
    },
    icon_moon: () => {
        const [c, g] = canvas(48, 48);
        const gr = g.createRadialGradient(24, 24, 8, 24, 24, 24);
        gr.addColorStop(0, 'rgba(200,210,255,0.5)'); gr.addColorStop(1, 'rgba(200,210,255,0)');
        g.fillStyle = gr; g.fillRect(0, 0, 48, 48);
        g.fillStyle = '#ece6cf'; g.beginPath(); g.arc(24, 24, 13, 0, TAU); g.fill();
        g.fillStyle = 'rgba(150,140,120,0.5)';
        g.beginPath(); g.arc(20, 20, 3, 0, TAU); g.arc(28, 27, 2.2, 0, TAU); g.arc(19, 29, 1.6, 0, TAU); g.fill();
        return c;
    },
    crosshair: () => {
        const [c, g] = canvas(48, 48);
        const ring = (col, w) => {
            g.strokeStyle = col; g.lineWidth = w;
            g.beginPath(); g.arc(24, 24, 13, 0, TAU); g.stroke();
            g.beginPath();
            g.moveTo(24, 2); g.lineTo(24, 14); g.moveTo(24, 34); g.lineTo(24, 46);
            g.moveTo(2, 24); g.lineTo(14, 24); g.moveTo(34, 24); g.lineTo(46, 24); g.stroke();
        };
        ring('rgba(0,0,0,0.8)', 5); ring('#f4ead2', 2);
        g.fillStyle = '#f0a040'; g.beginPath(); g.arc(24, 24, 2.2, 0, TAU); g.fill();
        return c;
    },
    pickup_handgun: () => {
        const [c, g] = canvas(40, 40);
        g.save(); g.translate(4, 10);
        g.fillStyle = '#4a4a50'; g.fillRect(4, 4, 26, 8); // slide
        g.fillStyle = '#2c2c30'; g.fillRect(4, 12, 20, 3);
        g.fillStyle = '#5a3a22'; g.beginPath(); g.moveTo(6, 14); g.lineTo(14, 14); g.lineTo(12, 26); g.lineTo(3, 26); g.closePath(); g.fill();
        g.strokeStyle = '#2c2c30'; g.lineWidth = 2; g.beginPath(); g.arc(17, 16, 3, 0, Math.PI); g.stroke();
        g.fillStyle = '#9a9aa4'; g.fillRect(6, 5, 22, 2);
        g.restore();
        return c;
    },
    pickup_shotgun: () => {
        const [c, g] = canvas(40, 40);
        g.save(); g.translate(20, 20); g.rotate(-0.5); g.translate(-20, -20);
        g.fillStyle = '#6a4424'; g.beginPath(); g.moveTo(1, 18); g.lineTo(12, 17); g.lineTo(14, 23); g.lineTo(2, 27); g.closePath(); g.fill();
        g.fillStyle = '#3a3a40'; g.fillRect(12, 17, 27, 4);
        g.fillStyle = '#2a2a2e'; g.fillRect(14, 21, 22, 3);
        g.fillStyle = '#7a5030'; g.fillRect(20, 21, 9, 4);
        g.fillStyle = '#9a9aa4'; g.fillRect(13, 17, 25, 1);
        g.restore();
        return c;
    },
    pickup_flashlight: () => {
        const [c, g] = canvas(40, 40);
        g.save(); g.translate(20, 20); g.rotate(-0.6); g.translate(-20, -20);
        const gr = g.createLinearGradient(26, 20, 40, 20); gr.addColorStop(0, 'rgba(255,240,180,0.7)'); gr.addColorStop(1, 'rgba(255,240,180,0)');
        g.fillStyle = gr; g.beginPath(); g.moveTo(28, 15); g.lineTo(40, 9); g.lineTo(40, 31); g.lineTo(28, 25); g.closePath(); g.fill();
        g.fillStyle = '#3a3a40'; g.fillRect(6, 16, 16, 8);
        g.fillStyle = '#56565e'; g.fillRect(22, 13, 7, 14);
        g.fillStyle = '#fff2c0'; g.fillRect(28, 15, 2, 10);
        g.fillStyle = '#d04030'; g.fillRect(12, 17, 4, 2);
        g.restore();
        return c;
    },
    icon_shovel: () => {
        const [c, g] = canvas(40, 40);
        g.save(); g.translate(20, 20); g.rotate(-Math.PI / 4); g.translate(-20, -20);
        g.fillStyle = '#7a5230'; g.fillRect(2, 18, 22, 4);
        g.fillStyle = '#5a3a20'; g.fillRect(0, 16, 4, 8);
        g.fillStyle = '#8a8c90'; g.beginPath(); g.moveTo(23, 13); g.lineTo(33, 13); g.quadraticCurveTo(40, 20, 33, 27); g.lineTo(23, 27); g.closePath(); g.fill();
        g.fillStyle = '#b8bac0'; g.fillRect(24, 14, 8, 2);
        g.restore();
        return c;
    },
    btn_weapon: () => {
        const [c, g] = canvas(110, 110);
        g.fillStyle = 'rgba(20,18,16,0.55)'; g.beginPath(); g.arc(55, 55, 52, 0, TAU); g.fill();
        g.strokeStyle = 'rgba(240,160,64,0.8)'; g.lineWidth = 3; g.stroke();
        return c;
    },
    tree_pine: () => {
        const [c, g] = canvas(160, 160);
        g.fillStyle = '#000';
        for (let i = 0; i < 5; i++) { const y = 20 + i * 26, w = 18 + i * 14; g.beginPath(); g.moveTo(80, y - 18); g.lineTo(80 + w, y + 22); g.lineTo(80 - w, y + 22); g.closePath(); g.fill(); }
        g.fillRect(74, 140, 12, 20);
        return c;
    }
};

/** Get a usable texture key for an ART UI texture, drawing a fallback if ART hasn't provided it. */
export function uiTex(scene, key) {
    const tm = scene.textures;
    if (tm.exists(key)) return key;
    const fb = 'uifb_' + key;
    if (tm.exists(fb)) return fb;
    const draw = DRAW[key];
    if (!draw) return '__WHITE';
    tm.addCanvas(fb, draw());
    return fb;
}

/** Texture used for a weapon icon in the HUD/menus. */
export function weaponIcon(scene, weapon) {
    if (scene.textures.exists('icon_' + weapon)) return 'icon_' + weapon; // ART HUD icons (no glow)
    if (weapon === 'shovel') return uiTex(scene, 'icon_shovel');
    return uiTex(scene, 'pickup_' + weapon);
}

/** Flashlight HUD icon. */
export function flashlightIcon(scene) {
    return scene.textures.exists('icon_flashlight') ? 'icon_flashlight' : uiTex(scene, 'pickup_flashlight');
}

export { canvas, roundRect, rng };
