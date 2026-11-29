// Gameplay support: optional-module loading (other modules may still be stubs), safe wrappers,
// fallback textures and a fallback world so the Game scene always runs.
import Phaser from 'phaser';
import { WORLD_W, WORLD_H, TILE_SIZE, MAP_COLS, MAP_ROWS, DEPTH, CRATE } from '../game/constants.js';
import { makeRng } from '../game/rng.js';
import { AudioManager } from '../audio/AudioManager.js';

// ---------------------------------------------------------------------------------------------
// Optional modules (glob → an absent file simply yields nothing; Vite picks files up when they land)
const mods = import.meta.glob(['../world/MapGen.js', '../world/World.js', '../fx/Lighting.js', '../fx/Fog.js', '../fx/Particles.js'], { eager: true });
const pick = (path, name) => { const m = mods[path]; return m && typeof m[name] === 'function' ? m[name] : null; };
export const optional = {
    generateMap: pick('../world/MapGen.js', 'generateMap'),
    World: pick('../world/World.js', 'World'),
    Lighting: pick('../fx/Lighting.js', 'Lighting'),
    Fog: pick('../fx/Fog.js', 'Fog'),
    Particles: pick('../fx/Particles.js', 'Particles')
};

const warned = new Set();
const warnOnce = (k, e) => { if (!warned.has(k)) { warned.add(k); console.warn('[gameplay] ' + k, e); } };

/** Wrap any object so every method call is guarded (missing → no-op, throwing → logged once). */
export function safe(obj, label) {
    const cache = new Map();
    return new Proxy({}, {
        get(_, prop) {
            if (prop === '__raw') return obj;
            if (cache.has(prop)) return cache.get(prop);
            const v = obj ? obj[prop] : undefined;
            if (typeof v !== 'function') {
                if (v !== undefined) return v;
                const noop = () => undefined;
                cache.set(prop, noop);
                return noop;
            }
            const fn = (...a) => {
                try { return obj[prop](...a); } catch (e) { warnOnce(`${label}.${String(prop)} threw`, e); return undefined; }
            };
            cache.set(prop, fn);
            return fn;
        }
    });
}

export function construct(Cls, label, ...args) {
    if (!Cls) return null;
    try { return new Cls(...args); } catch (e) { warnOnce(`${label} constructor threw`, e); return null; }
}

// ---------------------------------------------------------------------------------------------
// Audio helper with throttling + distance attenuation
const lastPlay = new Map();
export function sfx(key, opts = {}) {
    try {
        if (opts.throttleMs) {
            const now = performance.now();
            const t = lastPlay.get(key) || 0;
            if (now - t < opts.throttleMs) return;
            lastPlay.set(key, now);
        }
        AudioManager.sfx(key, opts);
    } catch (e) { warnOnce('AudioManager.sfx threw', e); }
}

// ---------------------------------------------------------------------------------------------
// Fallback textures (only generated if ART hasn't provided the key)
function canvasTex(scene, key, w, h, draw, frames) {
    if (scene.textures.exists(key)) return;
    const c = document.createElement('canvas');
    c.width = w * (frames || 1); c.height = h;
    const g = c.getContext('2d');
    for (let f = 0; f < (frames || 1); f++) { g.save(); g.translate(f * w, 0); draw(g, f); g.restore(); }
    const tex = scene.textures.addCanvas(key, c);
    if (frames) for (let f = 0; f < frames; f++) tex.add(f, 0, f * w, 0, w, h);
}
const circle = (g, x, y, r, col) => { g.fillStyle = col; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); };

export function ensureTextures(scene) {
    canvasTex(scene, 'player', 64, 64, (g) => {
        circle(g, 32, 32, 15, '#5a4a3a'); circle(g, 32, 32, 11, '#c9a27a');
        circle(g, 44, 24, 5, '#c9a27a'); circle(g, 44, 40, 5, '#c9a27a');
        g.fillStyle = '#3b2c1e'; g.fillRect(24, 22, 10, 20);
    });
    canvasTex(scene, 'shovel', 56, 16, (g) => {
        g.fillStyle = '#7a5530'; g.fillRect(0, 6, 40, 4);
        g.fillStyle = '#9aa2aa'; g.beginPath(); g.moveTo(38, 1); g.lineTo(54, 4); g.lineTo(54, 12); g.lineTo(38, 15); g.fill();
    });
    canvasTex(scene, 'gun_handgun', 40, 14, (g) => { g.fillStyle = '#333'; g.fillRect(4, 3, 34, 7); g.fillStyle = '#6b4a2b'; g.fillRect(4, 7, 8, 7); });
    canvasTex(scene, 'gun_shotgun', 56, 14, (g) => { g.fillStyle = '#2b2b2b'; g.fillRect(10, 3, 46, 6); g.fillStyle = '#6b4a2b'; g.fillRect(0, 4, 18, 9); });
    const enemy = (body, skin, big) => (g, f) => {
        const s = big ? 1.25 : 1, c = big ? 40 : 32, arm = f ? 4 : -4;
        circle(g, c, c, 15 * s, body); circle(g, c + 2, c, 10 * s, skin);
        g.fillStyle = skin; g.fillRect(c + 6 * s, c - 13 * s + arm, 16 * s, 5 * s); g.fillRect(c + 6 * s, c + 8 * s - arm, 16 * s, 5 * s);
    };
    canvasTex(scene, 'zombie', 64, 64, enemy('#3f5a3a', '#7c9a6a'), 2);
    canvasTex(scene, 'skeleton', 64, 64, enemy('#bdb7a6', '#e8e2d0'), 2);
    canvasTex(scene, 'brute', 80, 80, enemy('#3a4a30', '#6a7a52', true), 2);
    canvasTex(scene, 'dirt_mound', 64, 48, (g) => { g.fillStyle = '#3a2a1c'; g.beginPath(); g.ellipse(32, 24, 28, 18, 0, 0, Math.PI * 2); g.fill(); g.fillStyle = '#140d08'; g.beginPath(); g.ellipse(32, 24, 16, 9, 0, 0, Math.PI * 2); g.fill(); });
    canvasTex(scene, 'corpse_zombie', 64, 64, (g) => { g.fillStyle = '#2c3a28'; g.beginPath(); g.ellipse(32, 32, 22, 12, 0.3, 0, Math.PI * 2); g.fill(); circle(g, 20, 40, 6, '#5a1a14'); });
    canvasTex(scene, 'corpse_skeleton', 64, 64, (g) => { g.fillStyle = '#cfc8b4'; for (let i = 0; i < 7; i++) g.fillRect(12 + i * 6, 26 + (i % 3) * 5, 8, 3); circle(g, 46, 30, 6, '#e0dac8'); });
    canvasTex(scene, 'bullet', 16, 6, (g) => { const gr = g.createLinearGradient(0, 0, 16, 0); gr.addColorStop(0, 'rgba(255,200,80,0)'); gr.addColorStop(1, '#fff6c0'); g.fillStyle = gr; g.fillRect(0, 1, 16, 4); });
    canvasTex(scene, 'pellet', 8, 8, (g) => circle(g, 4, 4, 3, '#ffe9a0'));
    canvasTex(scene, 'swoosh', 128, 128, (g) => {
        g.lineCap = 'round';
        for (let i = 0; i < 6; i++) { g.strokeStyle = `rgba(255,255,255,${0.12 + i * 0.12})`; g.lineWidth = 14 - i * 2; g.beginPath(); g.arc(64, 64, 52, -0.95, 0.95); g.stroke(); }
    });
    canvasTex(scene, 'crate', 44, 44, (g) => {
        g.fillStyle = '#7a5530'; g.fillRect(2, 2, 40, 40); g.strokeStyle = '#3e2a16'; g.lineWidth = 3; g.strokeRect(3, 3, 38, 38);
        g.beginPath(); g.moveTo(4, 4); g.lineTo(40, 40); g.moveTo(40, 4); g.lineTo(4, 40); g.stroke();
    });
    const icon = (col, txt) => (g) => { circle(g, 20, 20, 17, 'rgba(0,0,0,0.6)'); circle(g, 20, 20, 14, col); g.fillStyle = '#111'; g.font = 'bold 14px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(txt, 20, 21); };
    canvasTex(scene, 'pickup_handgun', 40, 40, icon('#d0b060', 'HG'));
    canvasTex(scene, 'pickup_shotgun', 40, 40, icon('#d08040', 'SG'));
    canvasTex(scene, 'pickup_ammo_handgun', 40, 40, icon('#c0c060', 'a'));
    canvasTex(scene, 'pickup_ammo_shotgun', 40, 40, icon('#c08060', 's'));
    canvasTex(scene, 'pickup_health', 40, 40, icon('#d04040', '+'));
    canvasTex(scene, 'pickup_flashlight', 40, 40, icon('#f0f0a0', 'FL'));
    canvasTex(scene, 'crosshair', 48, 48, (g) => {
        g.strokeStyle = 'rgba(255,240,210,0.9)'; g.lineWidth = 2; g.beginPath(); g.arc(24, 24, 10, 0, Math.PI * 2); g.stroke();
        g.beginPath(); g.moveTo(24, 4); g.lineTo(24, 12); g.moveTo(24, 36); g.lineTo(24, 44); g.moveTo(4, 24); g.lineTo(12, 24); g.moveTo(36, 24); g.lineTo(44, 24); g.stroke();
    });
    canvasTex(scene, 'particle_dot', 8, 8, (g) => circle(g, 4, 4, 4, '#fff'));
    // Gameplay-owned textures (not part of the ART contract)
    canvasTex(scene, 'gp_eyes', 12, 16, (g) => {
        for (const y of [4, 12]) {
            const gr = g.createRadialGradient(6, y, 0, 6, y, 4);
            gr.addColorStop(0, 'rgba(255,240,200,1)'); gr.addColorStop(0.4, 'rgba(255,90,40,0.9)'); gr.addColorStop(1, 'rgba(255,40,0,0)');
            g.fillStyle = gr; g.fillRect(0, y - 4, 12, 8);
        }
    });
    canvasTex(scene, 'gp_glint', 32, 32, (g) => {
        const gr = g.createRadialGradient(16, 16, 0, 16, 16, 16);
        gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.15, 'rgba(255,250,220,0.7)'); gr.addColorStop(1, 'rgba(255,240,200,0)');
        g.fillStyle = gr; g.fillRect(0, 0, 32, 32);
        g.fillStyle = 'rgba(255,255,255,0.9)'; g.fillRect(15, 0, 2, 32); g.fillRect(0, 15, 32, 2);
    });
    canvasTex(scene, 'gp_glow', 64, 64, (g) => {
        const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
        gr.addColorStop(0, 'rgba(255,255,255,0.8)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    });
    canvasTex(scene, 'gp_shadow', 48, 24, (g) => {
        const gr = g.createRadialGradient(24, 12, 0, 24, 12, 24);
        gr.addColorStop(0, 'rgba(0,0,0,0.45)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
        g.setTransform(1, 0, 0, 0.5, 0, 6); g.fillStyle = gr; g.fillRect(0, 0, 48, 48);
    });
}

/** Number of numbered frames in a texture (0 if it's a single image). */
export function frameCount(scene, key) {
    const t = scene.textures.get(key);
    if (!t) return 0;
    let n = 0;
    while (t.has(n)) n++;
    return n;
}

// ---------------------------------------------------------------------------------------------
// Fallback world: flat ground + random box obstacles + crates. Same API subset as World.
export class FallbackWorld {
    constructor(scene, seed) {
        this.scene = scene;
        this.isFallback = true;
        const rng = makeRng(seed || 1);
        this.bounds = new Phaser.Geom.Rectangle(0, 0, WORLD_W, WORLD_H);
        this.blocked = new Uint8Array(MAP_COLS * MAP_ROWS);
        const gfx = scene.add.graphics().setDepth(DEPTH.GROUND);
        gfx.fillStyle(0x2c3d24, 1).fillRect(0, 0, WORLD_W, WORLD_H);
        gfx.lineStyle(1, 0x24331d, 1);
        for (let x = 0; x <= WORLD_W; x += TILE_SIZE * 2) gfx.lineBetween(x, 0, x, WORLD_H);
        for (let y = 0; y <= WORLD_H; y += TILE_SIZE * 2) gfx.lineBetween(0, y, WORLD_W, y);
        this.obstacles = scene.physics.add.staticGroup();
        this.playerSpawn = { x: WORLD_W / 2, y: WORLD_H / 2 };
        const block = (c0, r0, cw, rh) => {
            for (let r = r0; r < r0 + rh; r++) for (let c = c0; c < c0 + cw; c++) if (r >= 0 && c >= 0 && r < MAP_ROWS && c < MAP_COLS) this.blocked[r * MAP_COLS + c] = 1;
            const rect = scene.add.rectangle(c0 * TILE_SIZE, r0 * TILE_SIZE, cw * TILE_SIZE, rh * TILE_SIZE, 0x4a3a2e).setOrigin(0).setDepth(DEPTH.ENTITY_BASE + (r0 + rh) * TILE_SIZE / 10);
            this.obstacles.add(rect);
        };
        block(0, 0, MAP_COLS, 2); block(0, MAP_ROWS - 2, MAP_COLS, 2); block(0, 0, 2, MAP_ROWS); block(MAP_COLS - 2, 0, 2, MAP_ROWS);
        for (let i = 0; i < 40; i++) {
            const c = rng.int(4, MAP_COLS - 10), r = rng.int(4, MAP_ROWS - 8);
            if (Math.abs(c - MAP_COLS / 2) < 6 && Math.abs(r - MAP_ROWS / 2) < 6) continue;
            block(c, r, rng.int(2, 5), rng.int(2, 4));
        }
        this.obstacles.refresh();
        this.torches = [];
        for (let i = 0; i < 16; i++) {
            const p = this.findSpawnPoint(this.playerSpawn.x, this.playerSpawn.y, 150, 2200, 30, rng);
            if (p) this.torches.push({ x: p.x, y: p.y, sprite: scene.add.circle(p.x, p.y, 6, 0xffaa44).setDepth(DEPTH.ENTITY_BASE + p.y / 10) });
        }
        this.crates = [];
        for (let i = 0; i < CRATE.count; i++) {
            const p = this.findSpawnPoint(this.playerSpawn.x, this.playerSpawn.y, 160, 2600, 30, rng);
            if (p) this.crates.push({ x: p.x, y: p.y, flashlight: false });
        }
        let best = null;
        for (const c of this.crates) if (Math.hypot(c.x - this.playerSpawn.x, c.y - this.playerSpawn.y) >= 900) { best = c; break; }
        (best || this.crates[0]).flashlight = true;
        scene.physics.world.setBounds(0, 0, WORLD_W, WORLD_H);
        scene.cameras.main.setBounds(0, 0, WORLD_W, WORLD_H);
    }
    collide(obj) { return this.scene.physics.add.collider(obj, this.obstacles); }
    isWalkable(x, y) {
        const c = Math.floor(x / TILE_SIZE), r = Math.floor(y / TILE_SIZE);
        if (c < 0 || r < 0 || c >= MAP_COLS || r >= MAP_ROWS) return false;
        return !this.blocked[r * MAP_COLS + c];
    }
    findSpawnPoint(cx, cy, minR, maxR, tries = 20, rng) {
        const rnd = rng ? rng.next : Math.random;
        for (let i = 0; i < tries; i++) {
            const a = rnd() * Math.PI * 2, d = minR + rnd() * (maxR - minR);
            const x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d;
            if (this.isWalkable(x, y) && this.isWalkable(x + 24, y) && this.isWalkable(x - 24, y) && this.isWalkable(x, y + 24) && this.isWalkable(x, y - 24)) return { x, y };
        }
        return null;
    }
    update() {}
    destroy() {}
}
