// Multiply-blend lightmap (PLAN.md section 4).
//
// A screen-sized RenderTexture (rendered at `resolution` × screen size and stretched) is filled each frame with the
// ambient colour, then every visible light is stamped into it with ADD blend (one stamp per radial light, three for a
// cone: beam + lens hotspot + faint spill). The RT is drawn over the world with MULTIPLY blend.
//
// The composition happens *inside* the RT's own render call (renderMode 'all'), i.e. after the camera has applied
// follow/lerp/shake for this frame, so lights never lag behind the world by a frame. Camera scroll + zoom are
// handled by mapping world → lightmap with `camera.worldView`; the RT has scrollFactor 0 and is sized to the
// camera viewport / zoom, so it always covers the screen exactly (also after Scale.EXPAND resizes).
import Phaser from 'phaser';
import { DEPTH, FLASHLIGHT } from '../game/constants.js';
import { ensureFxTextures, texKey, BEAM_W, BEAM_H } from './fxTextures.js';

// t01 → ambient colour (0 = midnight, 1 = sunrise). Never pure black so silhouettes stay faintly readable.
export const AMBIENT_KEYS = [
    [0.00, 0x1a2048],
    [0.45, 0x181e46],
    [0.62, 0x1e2252],
    [0.75, 0x262460], // first hint of dawn
    [0.82, 0x3a2c68], // pre-dawn purple
    [0.88, 0x6c3c6c], // rose
    [0.93, 0xb8665a], // dawn orange
    [0.97, 0xf0b484], // golden
    [1.00, 0xffffff]  // daylight
];

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

function lerpColor(c1, c2, k) {
    const r = ((c1 >> 16) & 255) + ((((c2 >> 16) & 255) - ((c1 >> 16) & 255)) * k);
    const g = ((c1 >> 8) & 255) + ((((c2 >> 8) & 255) - ((c1 >> 8) & 255)) * k);
    const b = (c1 & 255) + (((c2 & 255) - (c1 & 255)) * k);
    return ((r & 255) << 16) | ((g & 255) << 8) | (b & 255);
}

export function getAmbient(t) {
    t = clamp01(t);
    for (let i = 1; i < AMBIENT_KEYS.length; i++) {
        const [t1, c1] = AMBIENT_KEYS[i];
        if (t <= t1) {
            const [t0, c0] = AMBIENT_KEYS[i - 1];
            return lerpColor(c0, c1, smooth(0, 1, (t - t0) / (t1 - t0)));
        }
    }
    return AMBIENT_KEYS[AMBIENT_KEYS.length - 1][1];
}

// Smooth 1D value noise in [-1, 1] (organic flicker, no per-frame jitter).
function hash(n) { n = (n << 13) ^ n; return 1 - (((n * (n * n * 15731 + 789221) + 1376312589) & 0x7fffffff) / 1073741824); }
function noise1(x, seed) {
    const i = Math.floor(x), f = x - i;
    const u = f * f * (3 - 2 * f);
    const a = hash(i + seed * 131), b = hash(i + 1 + seed * 131);
    return a + (b - a) * u;
}

const ADD = Phaser.BlendModes.ADD;
const MULTIPLY = Phaser.BlendModes.MULTIPLY;
const TINT_FILL = (Phaser.TintModes && Phaser.TintModes.FILL !== undefined) ? Phaser.TintModes.FILL : 1;
const DANGER_DEPTH = DEPTH.LIGHTMAP + 50; // above the lightmap so red reads at night, below WORLD_UI
const GLOW_DEPTH = DEPTH.LIGHTMAP + 1;

export class Lighting {
    /**
     * @param {Phaser.Scene} scene
     * @param {{resolution?:number, camera?:Phaser.Cameras.Scene2D.Camera, vignette?:boolean}} [opts]
     */
    constructor(scene, opts = {}) {
        this.scene = scene;
        this.cam = opts.camera || scene.cameras.main;
        this.res = opts.resolution || 0.5;
        ensureFxTextures(scene);
        this.radialKey = texKey(scene, 'light_radial');
        this.beamKey = 'fx_beam';
        this.vignetteKey = texKey(scene, 'vignette');

        this.lights = [];
        this.byId = new Map();
        this.flashPool = [];
        this._nextId = 1;
        this.t = 0;
        this.time = 0;
        this.ambient = getAmbient(0);
        this.lightScale = 1;
        this.drawnLastFrame = 0;
        this.enabled = true;
        this._dangerUntil = 0;
        this._dangerMs = 1;
        this._stampCfg = { alpha: 1, tint: 0xffffff, rotation: 0, scaleX: 1, scaleY: 1, originX: 0.5, originY: 0.5, blendMode: ADD };

        const w = Math.max(2, Math.ceil(this.cam.width * this.res));
        const h = Math.max(2, Math.ceil(this.cam.height * this.res));
        this.rt = scene.add.renderTexture(0, 0, w, h)
            .setOrigin(0.5, 0.5)
            .setScrollFactor(0)
            .setDepth(DEPTH.LIGHTMAP)
            .setBlendMode(MULTIPLY);
        this.rt.setRenderMode('all');
        // Compose right before the RT draws itself (camera state is final for this frame).
        // WebGL (Phaser 4): objects render through `_renderSteps`; wrap the first step.
        // Canvas: objects render through `renderCanvas(renderer, src, camera)`.
        const self = this;
        const steps = this.rt._renderSteps;
        if (steps && typeof steps[0] === 'function') {
            const step0 = steps[0];
            steps[0] = function (renderer, go, ctx, pm, step, dl, dli) {
                self._compose();
                return step0(renderer, go, ctx, pm, step, dl, dli);
            };
        }
        if (typeof this.rt.renderCanvas === 'function') {
            const rc = this.rt.renderCanvas;
            this.rt.renderCanvas = function (renderer, src, camera) {
                self._compose();
                return rc.call(this, renderer, src, camera);
            };
        }

        this.vignette = scene.add.image(0, 0, this.vignetteKey).setScrollFactor(0).setDepth(DEPTH.VIGNETTE);
        this.vignette.setVisible(opts.vignette !== false);
        this.danger = scene.add.image(0, 0, this.vignetteKey).setScrollFactor(0).setDepth(DANGER_DEPTH)
            .setTint(0xb01010).setTintMode(TINT_FILL).setAlpha(0).setVisible(false);

        this._onResize = () => this._layout();
        scene.scale.on('resize', this._onResize);
        this._layout();
        scene.events.once('shutdown', () => this.destroy());
        scene.events.once('destroy', () => this.destroy());
    }

    _layout() {
        const cam = this.cam;
        const w = Math.max(2, Math.ceil(cam.width * this.res));
        const h = Math.max(2, Math.ceil(cam.height * this.res));
        if (this.rt.width !== w || this.rt.height !== h) this.rt.resize(w, h);
        this._zoom = -1; // force overlay re-layout
    }

    _layoutOverlays() {
        const cam = this.cam;
        const z = cam.zoom || 1;
        if (z === this._zoom && cam.width === this._cw && cam.height === this._ch) return;
        this._zoom = z; this._cw = cam.width; this._ch = cam.height;
        const cx = cam.width * 0.5, cy = cam.height * 0.5;
        const dw = cam.width / z + 4, dh = cam.height / z + 4; // +4: no seams at fractional zoom
        this.rt.setPosition(cx, cy).setDisplaySize(dw, dh);
        this.vignette.setPosition(cx, cy).setDisplaySize(dw, dh);
        this.danger.setPosition(cx, cy).setDisplaySize(dw, dh);
    }

    // ------------------------------------------------------------------ API

    /**
     * @param {{x?:number,y?:number,radius?:number,color?:number,intensity?:number,flicker?:number,
     *   type?:'radial'|'cone', angle?:number, spread?:number, follow?:Phaser.GameObjects.GameObject,
     *   offsetX?:number, offsetY?:number, glow?:number, active?:boolean}} cfg
     *   radius = cone length for cones (default FLASHLIGHT.length); spread = cone angle in degrees (FLASHLIGHT.angleDeg);
     *   glow (0..1) = additive halo drawn above the lightmap (torches, lamps).
     * @returns {number} id
     */
    addLight(cfg = {}) {
        const L = {
            id: this._nextId++, x: 0, y: 0, radius: 150, color: 0xffffff, intensity: 1, flicker: 0,
            type: 'radial', angle: 0, spread: FLASHLIGHT.angleDeg, follow: null, offsetX: 0, offsetY: 0,
            glow: 0, active: true, seed: (Math.random() * 1000) | 0,
            _r: 0, _i: 0, _glowImg: null, _flash: false, _t0: 0, _dur: 0
        };
        if (cfg.type === 'cone' && cfg.radius === undefined) L.radius = FLASHLIGHT.length;
        Object.assign(L, cfg);
        this.lights.push(L);
        this.byId.set(L.id, L);
        this._syncGlow(L);
        return L.id;
    }

    updateLight(id, props) {
        const L = this.byId.get(id);
        if (!L) return;
        Object.assign(L, props);
        if (props.glow !== undefined) this._syncGlow(L);
    }

    getLight(id) { return this.byId.get(id); }

    removeLight(id) {
        const L = this.byId.get(id);
        if (!L) return;
        this.byId.delete(id);
        const i = this.lights.indexOf(L);
        if (i >= 0) { this.lights[i] = this.lights[this.lights.length - 1]; this.lights.pop(); }
        if (L._glowImg) { L._glowImg.destroy(); L._glowImg = null; }
    }

    /** Short-lived light (muzzle flash, explosion). Auto-removed. */
    flash(x, y, radius = 220, color = 0xffd890, durationMs = 70) {
        let L = this.flashPool.pop();
        if (!L) {
            L = { id: 0, type: 'radial', flicker: 0, follow: null, offsetX: 0, offsetY: 0, glow: 0, active: true, seed: 0, _glowImg: null, _flash: true };
        }
        L.id = this._nextId++;
        L.x = x; L.y = y; L.radius = radius; L.color = color; L.intensity = 1; L.angle = 0;
        L._t0 = this.time; L._dur = Math.max(16, durationMs); L.active = true;
        this.lights.push(L);
        this.byId.set(L.id, L);
        return L.id;
    }

    /** Briefly tint the screen edges red (player hurt). */
    pulseDanger(ms = 380) {
        this._dangerMs = Math.max(50, ms);
        this._dangerUntil = this.time + this._dangerMs;
        this.danger.setVisible(true);
    }

    setTime(t01) {
        this.t = clamp01(t01);
        this.ambient = getAmbient(this.t);
        // Lights matter less as the sky brightens (they fade out around sunrise).
        this.lightScale = 1 - smooth(0.76, 1.0, this.t) * 0.92;
        const vig = 0.75 * (1 - smooth(0.8, 1.0, this.t));
        this.vignette.setAlpha(vig).setVisible(vig > 0.01);
    }

    getAmbientColor() { return this.ambient; }

    update(time, delta) {
        this.time = time;
        // expire flashes
        const lights = this.lights;
        for (let i = lights.length - 1; i >= 0; i--) {
            const L = lights[i];
            if (L._flash && time - L._t0 >= L._dur) {
                this.byId.delete(L.id);
                lights[i] = lights[lights.length - 1]; lights.pop();
                this.flashPool.push(L);
            }
        }
        // danger pulse (fast attack, eased release)
        if (this.danger.visible) {
            const left = this._dangerUntil - time;
            if (left <= 0) this.danger.setAlpha(0).setVisible(false);
            else {
                const el = this._dangerMs - left;
                const atk = Math.min(70, this._dangerMs * 0.2);
                const a = el < atk ? el / atk : Math.pow(left / (this._dangerMs - atk), 1.4);
                this.danger.setAlpha(0.5 * a);
            }
        }
    }

    // ------------------------------------------------------------------ internals

    _syncGlow(L) {
        if (L.glow > 0 && L.type === 'radial' && !L._glowImg) {
            L._glowImg = this.scene.add.image(L.x, L.y, this.radialKey).setBlendMode(ADD).setDepth(GLOW_DEPTH);
        } else if (!(L.glow > 0) && L._glowImg) {
            L._glowImg.destroy(); L._glowImg = null;
        }
    }

    _stamp(key, x, y, scaleX, scaleY, rotation, ox, oy, tint, alpha) {
        const c = this._stampCfg;
        c.scaleX = scaleX; c.scaleY = scaleY; c.rotation = rotation; c.originX = ox; c.originY = oy;
        c.tint = tint; c.alpha = alpha > 1 ? 1 : alpha;
        this.rt.stamp(key, null, x, y, c);
    }

    _compose() {
        if (!this.rt.active) return;
        this._layoutOverlays();
        const rt = this.rt;
        const cam = this.cam;
        const wv = cam.worldView;
        const k = rt.width / (wv.width || 1); // world px → lightmap px
        const x0 = wv.x, y0 = wv.y, x1 = wv.x + wv.width, y1 = wv.y + wv.height;
        const time = this.time;
        const tsec = time * 0.001;
        const ls = this.lightScale;
        const radialKey = this.radialKey;
        const rTexW = this.scene.textures.getFrame(radialKey).width || 256;

        rt.fill(this.ambient, 1);
        if (!this.enabled) { rt.render(); return; }

        let drawn = 0;
        const lights = this.lights;
        for (let i = 0; i < lights.length; i++) {
            const L = lights[i];
            if (!L.active) { if (L._glowImg) L._glowImg.setVisible(false); continue; }
            if (L.follow) {
                if (!L.follow.scene) { L.follow = null; } // followed object destroyed: stay put
                else { L.x = L.follow.x + L.offsetX; L.y = L.follow.y + L.offsetY; }
            }
            let r = L.radius, inten = L.intensity;
            if (L._flash) {
                const p = (time - L._t0) / L._dur;
                const f = 1 - p;
                inten *= f * f;
                r *= 0.8 + 0.2 * f;
            } else if (L.flicker > 0) {
                const n = noise1(tsec * 7.3, L.seed) * 0.6 + noise1(tsec * 17.1, L.seed + 7) * 0.3 + noise1(tsec * 2.1, L.seed + 13) * 0.4;
                r *= 1 + n * L.flicker * 0.45;
                inten *= 1 + n * L.flicker;
            }
            inten *= L._flash ? Math.max(ls, 0.5) : ls;
            const glow = L._glowImg;
            if (inten <= 0.004) { if (glow) glow.setVisible(false); continue; }

            // cull against view (cones: bounding circle around origin of radius = length)
            if (L.x + r < x0 || L.x - r > x1 || L.y + r < y0 || L.y - r > y1) {
                if (glow) glow.setVisible(false);
                continue;
            }
            const sx = (L.x - x0) * k, sy = (L.y - y0) * k;
            if (L.type === 'cone') {
                const len = r * k;
                const halfTan = Math.tan((L.spread * 0.5) * Math.PI / 180);
                const bsx = len / BEAM_W, bsy = (len * halfTan) / (BEAM_H / 2);
                this._stamp(this.beamKey, sx, sy, bsx, bsy, L.angle, 0, 0.5, L.color, Math.min(1, inten));
                // intensity > 1: a second additive pass so the beam really cuts through the dark
                if (inten > 1.01) this._stamp(this.beamKey, sx, sy, bsx, bsy, L.angle, 0, 0.5, L.color, Math.min(1, inten - 1));
                // lens hotspot just in front of the torch head
                const hs = r * 0.16 * k;
                const hx = sx + Math.cos(L.angle) * hs * 0.45, hy = sy + Math.sin(L.angle) * hs * 0.45;
                this._stamp(radialKey, hx, hy, (hs * 2) / rTexW, (hs * 2) / rTexW, 0, 0.5, 0.5, L.color, inten * 0.7);
                // faint spill light around the beam
                const sp = r * 0.55 * k;
                const px = sx + Math.cos(L.angle) * sp * 0.55, py = sy + Math.sin(L.angle) * sp * 0.55;
                this._stamp(radialKey, px, py, (sp * 2) / rTexW, (sp * 2) / rTexW, 0, 0.5, 0.5, L.color, inten * 0.16);
            } else {
                const s = (r * 2 * k) / rTexW;
                this._stamp(radialKey, sx, sy, s, s, 0, 0.5, 0.5, L.color, inten);
            }
            drawn++;
            if (glow) {
                const gs = (r * 0.3 * 2) / rTexW;
                glow.setVisible(true).setPosition(L.x, L.y).setScale(gs).setTint(L.color)
                    .setAlpha(Math.min(1, L.glow * inten));
            }
        }
        this.drawnLastFrame = drawn;
        rt.render();
    }

    destroy() {
        if (this._destroyed) return;
        this._destroyed = true;
        this.scene.scale.off('resize', this._onResize);
        for (const L of this.lights) if (L._glowImg) L._glowImg.destroy();
        this.lights.length = 0;
        this.byId.clear();
        this.rt.destroy();
        this.vignette.destroy();
        this.danger.destroy();
    }
}
