import Phaser from 'phaser';
import { GAME_W, GAME_H, DEPTH, AMBIENT_KEYS, FLASHLIGHT, PLAYER } from '../config.js';

/**
 * LightingSystem - a MULTIPLY-blended lightmap RenderTexture drawn over the
 * world (depth DEPTH.LIGHTMAP). Each frame the RT is filled with the ambient
 * colour (lerped from AMBIENT_KEYS by `progress`) and every visible light is
 * stamped additively on top using the white `light_radial` / `light_cone`
 * textures (tinted + alpha = intensity). Where the lightmap is white the world
 * shows at its texture colours; where it is dark the world is dark.
 *
 * Usage (integrator):
 *   this.lighting = new LightingSystem(this);        // after the world exists
 *   this.lighting.setPlayer(player);                 // follows player.x / .y / .rotation
 *   torch = this.lighting.addLight({ x, y, radius: TORCHES.radius, color: TORCHES.color, flicker: 1 });
 *   update(time, delta) { this.lighting.setProgress(progress01); this.lighting.update(time, delta); }
 *   shutdown()         { this.lighting.destroy(); }
 *
 * Limitations: assumes camera zoom == 1 (the RT is screen-sized with scrollFactor 0).
 * If you zoom the camera the lights will be drawn at the wrong scale/offset.
 */
export default class LightingSystem {
  constructor(scene) {
    this.scene = scene;
    this.lights = [];          // {x,y,radius,color,intensity,flicker,enabled,phase,dawnFade}
    this.flashes = [];         // {x,y,radius,color,t0,dur}
    this.progress = 0;
    this.ambient = [AMBIENT_KEYS[0].color[0], AMBIENT_KEYS[0].color[1], AMBIENT_KEYS[0].color[2]];
    this.ambientHex = 0x000000;
    this.lightScale = 1;       // global fade of all point lights as dawn breaks
    this.player = null;
    this.playerLightColor = 0xfff0d8;
    this.playerIntensity = 0.9;
    this.haloColor = 0xa8b4e0;
    this.haloIntensity = 0.25;
    this.flashlightOn = false;
    this.flashlightAngle = 0;
    this._flashlightAngleOverride = false;
    this.sunEnabled = true;
    this.enabled = true;
    this._time = 0;

    const game = scene.sys.game;
    const renderer = game.renderer;
    this.isWebGL = renderer.type === Phaser.WEBGL;

    if (this.isWebGL) {
      // Pure additive blend (ONE, ONE). Phaser's built-in ADD is (ONE, DST_ALPHA), which
      // misbehaves inside the transparent capture buffer the RenderTexture draws through.
      if (renderer.__opgAddBlend === undefined) {
        const gl = renderer.gl;
        renderer.__opgAddBlend = renderer.addBlendMode([gl.ONE, gl.ONE], gl.FUNC_ADD);
      }
      this.addBlend = renderer.__opgAddBlend;
      this.renderer = renderer;

      this.rt = scene.add.renderTexture(0, 0, GAME_W, GAME_H)
        .setOrigin(0, 0)
        .setScrollFactor(0)
        .setDepth(DEPTH.LIGHTMAP)
        .setBlendMode(Phaser.BlendModes.MULTIPLY);
      this.rt.name = 'lightmap';

      // Reusable stamps (never added to the display list).
      this.stamp = scene.make.image({ key: 'light_radial', add: false }).setBlendMode(this.addBlend);
      this.cone = scene.make.image({ key: 'light_cone', add: false })
        .setOrigin(16 / 768, 0.5)
        .setBlendMode(this.addBlend);
      this.overlay = null;
    } else {
      // Canvas fallback: a flat dark overlay whose alpha follows the ambient luminance.
      this.rt = null;
      this.overlay = scene.add.rectangle(0, 0, GAME_W, GAME_H, 0x000000, 1)
        .setOrigin(0, 0).setScrollFactor(0).setDepth(DEPTH.LIGHTMAP);
    }

    this._onMuzzle = (x, y, big) => this.flash(x, y, big ? 260 : 170, 0xffd080, big ? 110 : 70);
    scene.events.on('fx:muzzle', this._onMuzzle);
    this._onShutdown = () => this.destroy();
    scene.events.once(Phaser.Scenes.Events.SHUTDOWN, this._onShutdown);

    this.setProgress(0);
  }

  // ---------------------------------------------------------------- API ----

  /** Adds a light. Returns a mutable handle; move it with handle.x / handle.y. */
  addLight({ x = 0, y = 0, radius = 200, color = 0xffffff, intensity = 1, flicker = 0, dawnFade = true, core = true } = {}) {
    const light = {
      x, y, radius, color, intensity, flicker, dawnFade,
      core,                        // draw a brighter, whiter hot-spot in the middle (torches)
      coreColor: lighten(color, 0.5),
      enabled: true,
      phase: Math.random() * Math.PI * 2,
      rate: 0.8 + Math.random() * 0.4,
    };
    this.lights.push(light);
    return light;
  }

  removeLight(light) {
    const i = this.lights.indexOf(light);
    if (i !== -1) this.lights.splice(i, 1);
  }

  /** Follows player.x / player.y (and player.rotation for the flashlight unless setFlashlightAngle was used). */
  setPlayer(player) { this.player = player; }

  setFlashlight(enabled) { this.flashlightOn = !!enabled; }

  /** Optional: force the flashlight angle (radians). Otherwise player.rotation is used. */
  setFlashlightAngle(rad) { this.flashlightAngle = rad; this._flashlightAngleOverride = true; }

  /** Temporary light that decays linearly to zero over durationMs (muzzle flashes, explosions). */
  flash(x, y, radius = 170, color = 0xffd080, durationMs = 70) {
    this.flashes.push({ x, y, radius, color, t0: this._time, dur: Math.max(1, durationMs) });
  }

  /** 0 = deep night ... 1 = full daylight. */
  setProgress(p) {
    this.progress = Phaser.Math.Clamp(p, 0, 1);
    this._computeAmbient();
  }

  /** Current ambient colour as [r, g, b] floats 0..1 (HUD / fog can match). */
  getAmbient() { return this.ambient; }
  getAmbientHex() { return this.ambientHex; }

  /** Master toggle (e.g. a "lighting off" debug option). When disabled the lightmap is white. */
  setEnabled(on) { this.enabled = !!on; }

  // ------------------------------------------------------------- update ----

  update(time, delta) {
    this._time = time;
    const scene = this.scene;
    const cam = scene.cameras.main;

    // expire flashes
    for (let i = this.flashes.length - 1; i >= 0; i--) {
      if (time - this.flashes[i].t0 >= this.flashes[i].dur) this.flashes.splice(i, 1);
    }

    if (!this.isWebGL) {
      const a = this.ambient;
      const lum = 0.299 * a[0] + 0.587 * a[1] + 0.114 * a[2];
      this.overlay.setAlpha(this.enabled ? Phaser.Math.Clamp(1 - lum, 0, 0.92) : 0);
      return;
    }

    const rt = this.rt;
    rt.clear();
    if (!this.enabled) { rt.fill(0xffffff, 1); return; }
    rt.fill(this.ambientHex, 1);

    const scale = this.lightScale;
    if (scale <= 0.001 && !(this.sunEnabled && this.progress > 0.85)) return;

    const sx = cam.scrollX, sy = cam.scrollY;
    const viewW = cam.width, viewH = cam.height;
    const t = time * 0.001;

    rt.beginDraw();

    // --- static / torch lights ---
    const lights = this.lights;
    for (let i = 0; i < lights.length; i++) {
      const L = lights[i];
      if (!L.enabled) continue;
      let r = L.radius;
      let a = L.intensity * (L.dawnFade ? scale : 1);
      if (L.flicker > 0) {
        const ph = L.phase;
        const n = 0.5 + 0.5 * (0.6 * Math.sin(t * 7.3 * L.rate + ph) + 0.3 * Math.sin(t * 13.1 * L.rate + ph * 1.7) + 0.1 * Math.sin(t * 29.0 + ph * 2.3));
        a *= 1 - L.flicker * 0.15 * (1 - n);
        r *= 1 + L.flicker * 0.04 * (n * 2 - 1);
      }
      const px = L.x - sx, py = L.y - sy;
      if (px + r < 0 || py + r < 0 || px - r > viewW || py - r > viewH) continue;
      if (a <= 0.002) continue;
      this._stamp(px, py, r, L.color, a);
      if (L.core) this._stamp(px, py, r * 0.42, L.coreColor, a * 0.75);
    }

    // --- player light + soft halo + flashlight cone ---
    const P = this.player;
    if (P) {
      const px = P.x - sx, py = P.y - sy;
      const r = PLAYER.lightRadius;
      this._stamp(px, py, r * 2, this.haloColor, this.haloIntensity * scale);
      this._stamp(px, py, r, this.playerLightColor, this.playerIntensity * scale);
      this._stamp(px, py, r * 0.45, 0xffffff, 0.35 * scale);

      if (this.flashlightOn) {
        const ang = this._flashlightAngleOverride ? this.flashlightAngle : (P.rotation || 0);
        const half = Phaser.Math.DegToRad(FLASHLIGHT.halfAngleDeg);
        const cone = this.cone;
        cone.setRotation(ang);
        cone.setDisplaySize(FLASHLIGHT.length, FLASHLIGHT.length * 2 * Math.tan(half) * 1.1);
        cone.setTint(FLASHLIGHT.color);
        cone.setAlpha(Math.min(1, 1.0 * scale));
        rt.batchDraw(cone, px, py);
        // a hot spot right in front of the lens so the beam reads as a source
        this._stamp(px + Math.cos(ang) * 40, py + Math.sin(ang) * 40, 90, FLASHLIGHT.color, 0.5 * scale);
      }
    }

    // --- transient flashes (linear decay) ---
    const flashes = this.flashes;
    for (let i = 0; i < flashes.length; i++) {
      const F = flashes[i];
      const k = 1 - (time - F.t0) / F.dur;
      if (k <= 0) continue;
      const px = F.x - sx, py = F.y - sy;
      if (px + F.radius < 0 || py + F.radius < 0 || px - F.radius > viewW || py - F.radius > viewH) continue;
      this._stamp(px, py, F.radius * (0.8 + 0.2 * k), F.color, k * scale);
    }

    // --- rising sun: a huge soft warm disc off the top-right in the last 15% ---
    if (this.sunEnabled && this.progress > 0.85) {
      const k = smoothstep(0.85, 1.0, this.progress);
      this._stamp(viewW + 120 - k * 80, -140 + k * 60, 1500, 0xffc890, 0.35 * k);
    }

    // make sure the final blit onto the RT is additive too
    this.renderer.setBlendMode(this.addBlend);
    rt.endDraw();
    // leave the renderer in its default blend state for the regular scene render
    this.renderer.setBlendMode(Phaser.BlendModes.NORMAL);
  }

  _stamp(px, py, radius, color, alpha) {
    const s = this.stamp;
    const d = radius * 2;
    s.setDisplaySize(d, d);
    s.setTint(color);
    // intensities above 1 are drawn as two additive passes
    if (alpha > 1) {
      s.setAlpha(1);
      this.rt.batchDraw(s, px, py);
      alpha = Math.min(1, alpha - 1);
    }
    s.setAlpha(alpha);
    this.rt.batchDraw(s, px, py);
  }

  _computeAmbient() {
    const p = this.progress;
    const keys = AMBIENT_KEYS;
    let a = keys[0], b = keys[keys.length - 1];
    for (let i = 0; i < keys.length - 1; i++) {
      if (p >= keys[i].t && p <= keys[i + 1].t) { a = keys[i]; b = keys[i + 1]; break; }
    }
    const span = b.t - a.t || 1;
    let k = Phaser.Math.Clamp((p - a.t) / span, 0, 1);
    k = k * k * (3 - 2 * k); // ease between keys so the transition reads smoothly
    const out = this.ambient;
    out[0] = a.color[0] + (b.color[0] - a.color[0]) * k;
    out[1] = a.color[1] + (b.color[1] - a.color[1]) * k;
    out[2] = a.color[2] + (b.color[2] - a.color[2]) * k;
    this.ambientHex = ((out[0] * 255) << 16 | (out[1] * 255) << 8 | (out[2] * 255)) >>> 0;
    this.lightScale = 1 - smoothstep(0.8, 1.0, p);
  }

  destroy() {
    if (!this.scene) return;
    this.scene.events.off('fx:muzzle', this._onMuzzle);
    this.scene.events.off(Phaser.Scenes.Events.SHUTDOWN, this._onShutdown);
    if (this.rt) { this.rt.destroy(); this.rt = null; }
    if (this.stamp) { this.stamp.destroy(); this.stamp = null; }
    if (this.cone) { this.cone.destroy(); this.cone = null; }
    if (this.overlay) { this.overlay.destroy(); this.overlay = null; }
    this.lights.length = 0;
    this.flashes.length = 0;
    this.player = null;
    this.scene = null;
  }
}

/** Mix a 0xRRGGBB colour toward white by k (0..1). */
function lighten(color, k) {
  const r = (color >> 16) & 0xff, g = (color >> 8) & 0xff, b = color & 0xff;
  const m = (c) => Math.round(c + (255 - c) * k);
  return (m(r) << 16) | (m(g) << 8) | m(b);
}

function smoothstep(e0, e1, x) {
  const k = Phaser.Math.Clamp((x - e0) / (e1 - e0), 0, 1);
  return k * k * (3 - 2 * k);
}
