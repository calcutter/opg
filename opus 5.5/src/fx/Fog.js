// Parallax drifting fog: screen-space TileSprites whose tilePosition follows the camera scroll × factor (>1 gives
// a foreground-parallax feel) plus a per-layer wind drift.
// Layers 0..N-1 sit at DEPTH.FOG (below the lightmap → they glow where lights are and sink into the dark elsewhere).
// One extra thin "moon mist" layer sits above the lightmap at low alpha so fog is faintly visible in the dark.
import Phaser from 'phaser';
import { DEPTH } from '../game/constants.js';
import { texKey } from './fxTextures.js';

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const lerp = (a, b, k) => a + (b - a) * k;
function lerpColor(c1, c2, k) {
    const r = lerp((c1 >> 16) & 255, (c2 >> 16) & 255, k);
    const g = lerp((c1 >> 8) & 255, (c2 >> 8) & 255, k);
    const b = lerp(c1 & 255, c2 & 255, k);
    return ((r & 255) << 16) | ((g & 255) << 8) | (b & 255);
}

// factor = parallax vs camera scroll, wind = px/s (screen), scale = tileScale, alpha at night
const LAYER_DEFS = [
    { factor: 1.10, windX: 9, windY: 3, scale: 2.6, alpha: 0.30, tint: 0x9fb2d0, blend: 'ADD' },
    { factor: 1.25, windX: 15, windY: -4, scale: 2.0, alpha: 0.24, tint: 0xb0c0dc, blend: 'ADD' },
    { factor: 1.45, windX: 24, windY: 6, scale: 3.4, alpha: 0.18, tint: 0xc8d4ea, blend: 'ADD' }
];
const MIST_DEF = { factor: 1.6, windX: 30, windY: 2, scale: 4.2, alpha: 0.10, tint: 0x7b8aa8, blend: 'NORMAL' };
const DAWN_TINT = 0xffd0b0;

export class Fog {
    /**
     * @param {Phaser.Scene} scene
     * @param {{layers?:number, mist?:boolean, camera?:Phaser.Cameras.Scene2D.Camera, density?:number}} [opts]
     */
    constructor(scene, opts = {}) {
        this.scene = scene;
        this.cam = opts.camera || scene.cameras.main;
        this.density = opts.density ?? 1;
        this.t = 0;
        this.layers = [];
        const n = Math.max(0, Math.min(3, opts.layers ?? 3));
        for (let i = 0; i < n; i++) this._make(LAYER_DEFS[i], 'fog' + i, DEPTH.FOG + i);
        if (opts.mist !== false) this._make(MIST_DEF, 'fog' + (n > 1 ? 1 : 0), DEPTH.LIGHTMAP + 10);
        this._onResize = () => this._layout();
        scene.scale.on('resize', this._onResize);
        this._layout();
        this.setTime(0);
        scene.events.once('shutdown', () => this.destroy());
        scene.events.once('destroy', () => this.destroy());
    }

    _make(def, key, depth) {
        const k = texKey(this.scene, key);
        const ts = this.scene.add.tileSprite(0, 0, 16, 16, k)
            .setScrollFactor(0).setDepth(depth).setOrigin(0.5)
            .setBlendMode(def.blend === 'ADD' ? Phaser.BlendModes.ADD : Phaser.BlendModes.NORMAL);
        ts.setTileScale(def.scale, def.scale);
        this.layers.push({ ts, def, ox: Math.random() * 512, oy: Math.random() * 512, phase: Math.random() * 10 });
    }

    _layout() {
        const cam = this.cam, z = cam.zoom || 1;
        this._zoom = z; this._cw = cam.width; this._ch = cam.height;
        for (const l of this.layers) {
            l.ts.setPosition(cam.width / 2, cam.height / 2);
            l.ts.setSize(Math.ceil(cam.width / z) + 4, Math.ceil(cam.height / z) + 4);
        }
    }

    /** 0 = midnight … 1 = sunrise. Fog thins toward dawn, a faint warm morning mist remains. */
    setTime(t01) {
        this.t = clamp01(t01);
        const thin = smooth(0.7, 1.0, this.t);
        const warm = smooth(0.82, 1.0, this.t);
        for (const l of this.layers) {
            const isMist = l.def === MIST_DEF;
            const a = l.def.alpha * this.density * lerp(1, isMist ? 0.0 : 0.28, thin);
            l.ts.setAlpha(a).setVisible(a > 0.003);
            l.ts.setTint(lerpColor(l.def.tint, DAWN_TINT, warm * 0.8));
        }
    }

    update(time, delta) {
        const cam = this.cam;
        if ((cam.zoom || 1) !== this._zoom || cam.width !== this._cw || cam.height !== this._ch) this._layout();
        const ts = time * 0.001;
        const dt = delta * 0.001;
        for (const l of this.layers) {
            const d = l.def;
            // gusty wind: base speed modulated slowly
            const gust = 1 + 0.35 * Math.sin(ts * 0.21 + l.phase) + 0.15 * Math.sin(ts * 0.53 + l.phase * 2);
            l.ox += d.windX * gust * dt;
            l.oy += d.windY * gust * dt;
            const s = d.scale;
            l.ts.tilePositionX = (cam.scrollX * d.factor - l.ox) / s;
            l.ts.tilePositionY = (cam.scrollY * d.factor - l.oy) / s;
        }
    }

    destroy() {
        if (this._destroyed) return;
        this._destroyed = true;
        this.scene.scale.off('resize', this._onResize);
        for (const l of this.layers) l.ts.destroy();
        this.layers.length = 0;
    }
}
