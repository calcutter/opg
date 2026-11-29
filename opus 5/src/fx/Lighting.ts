import Phaser from 'phaser';
import { DEPTH, PLAYER, RUN, COLORS } from '../config';
import type { LightHandle } from '../core/types';
import { clamp } from '../core/MathUtil';
import type { GameScene } from '../scenes/GameScene';
import type { DayCycle } from './DayCycle';

/**
 * Screen-space dynamic lighting.
 *
 * Two passes, both screen-sized RenderTextures pinned to the camera (scrollFactor 0):
 *
 *  1. DARKNESS PASS (depth DEPTH.DARKNESS) — filled with `nightColor`, then every visible
 *     light's `light_radial` falloff is erased out of it, so light carves holes in the
 *     night. The whole texture's alpha is the day cycle's `darkness`, so dawn dissolves
 *     the overlay without touching the per-light maths.
 *  2. ADDITIVE PASS (depth DEPTH.LIGHT_ADD, blendMode ADD) — the same lights again,
 *     tinted their own colour at a lower alpha, so torches throw warm orange pools, the
 *     player reads as a cold blue circle and the flashlight is a visible beam.
 *
 * Both passes are built in ONE batched draw each (beginDraw/stamp(skipBatch)/endDraw).
 * In WebGL `endDraw(true)` blits the whole captured batch in erase mode, which is why the
 * individual stamps are drawn normally rather than with `erase: true` — mixing the two
 * inside a single capture is not supported.
 *
 * The flashlight uses the pre-rendered `light_cone` 32-frame rotation sheet (frame 0 points
 * east, 11.25 deg per frame) so no runtime rotation of render-texture draws is needed.
 * Lights whose circle misses the camera view are culled before anything is stamped.
 */

/** light_radial is 256x256 with the falloff reaching the edge: radius 128px at scale 1. */
const RADIAL_HALF = 128;
/** light_cone frames are 192x192, rotated about the centre, reaching the frame edge. */
const CONE_HALF = 96;
const CONE_FRAMES = 32;
/** Extra margin (px) so a light just off screen still bleeds in. */
const CULL_PAD = 48;
/** Falloff shaping: a wide weak halo plus a tight bright core (see the darkness pass). */
const HALO_ERASE = 0.46;
const CORE_ERASE = 0.72;
const CORE_FRAC = 0.46;
/** The player's personal light reads weak at its configured intensity; lift it. */
const PLAYER_BOOST = 1.5;

interface DrawLight {
  x: number; y: number; r: number; color: number; inten: number;
  /** Multiplier on the erase strength. The player's own light gets a boost so your
   *  feet are always readable no matter how weak the handle's intensity is. */
  boost: number;
}

export class Lighting {
  private scene: GameScene;
  private lights: LightHandle[] = [];
  private temp: LightHandle[] = [];
  private darkRT: Phaser.GameObjects.RenderTexture | null = null;
  private addRT: Phaser.GameObjects.RenderTexture | null = null;
  private webgl = true;
  /** Scratch list of culled, flicker-resolved lights, reused every frame. */
  private draws: DrawLight[] = [];
  private drawCount = 0;
  private t = 0;
  private lastDarkness = -1;

  /** The player's personal light, created in create(). */
  playerLight!: LightHandle;
  /** The flashlight cone, toggled by the player. */
  flashlightOn = false;
  flashlightAngle = 0;
  /** Debug: lights actually stamped last frame. */
  visibleCount = 0;
  /** DEBUG: ?flash=1 forces the cone on so the beam can be inspected without the pickup. */
  private forceFlash = false;

  constructor(scene: GameScene) { this.scene = scene; }

  create(): void {
    const cam = this.scene.cameras.main;
    this.webgl = this.scene.game.renderer.type === Phaser.WEBGL;
    this.forceFlash = new URLSearchParams(location.search).get('flash') === '1';

    this.darkRT = this.scene.add.renderTexture(0, 0, cam.width, cam.height)
      .setOrigin(0, 0).setScrollFactor(0).setDepth(DEPTH.DARKNESS);
    this.addRT = this.scene.add.renderTexture(0, 0, cam.width, cam.height)
      .setOrigin(0, 0).setScrollFactor(0).setDepth(DEPTH.LIGHT_ADD)
      .setBlendMode(Phaser.BlendModes.ADD);

    this.playerLight = this.addLight(
      0, 0, PLAYER.lightRadius, PLAYER.lightColor, PLAYER.lightIntensity, 0.02,
    );
    this.scene.scale.on('resize', this.onResize, this);
  }

  private onResize(size: Phaser.Structs.Size): void {
    this.darkRT?.setSize(size.width, size.height);
    this.addRT?.setSize(size.width, size.height);
  }

  /** Register a persistent light. Keep the handle to move or remove it. */
  addLight(
    x: number, y: number, radius: number, color: number,
    intensity = 1, flicker = 0,
  ): LightHandle {
    const h: LightHandle = {
      x, y, radius, color, intensity, flicker, on: true,
      _phase: Math.random() * Math.PI * 2,
    };
    this.lights.push(h);
    return h;
  }

  removeLight(h: LightHandle): void {
    const i = this.lights.indexOf(h);
    if (i >= 0) this.lights.splice(i, 1);
  }

  /** A short-lived flash (muzzle, explosion, impact spark). */
  pulse(
    x: number, y: number, radius: number, color: number,
    durationMs: number, intensity = 1,
  ): void {
    // Hard cap: a shotgun blast into a crowd can request dozens in one frame.
    if (this.temp.length > 48) this.temp.shift();
    this.temp.push({
      x, y, radius, color, intensity, flicker: 0, on: true,
      _life: durationMs, _maxLife: durationMs,
    });
  }

  setFlashlight(on: boolean): void { this.flashlightOn = on; }
  setFlashlightAngle(rad: number): void { this.flashlightAngle = rad; }

  /** Count of registered persistent lights — handy for debug overlays. */
  get lightCount(): number { return this.lights.length + this.temp.length; }

  /** Cheap multi-octave wobble in [-1, 1]. Breathes rather than strobes. */
  private wobble(phase: number): number {
    const t = this.t;
    return Math.sin(t * 4.3 + phase) * 0.58
      + Math.sin(t * 9.7 + phase * 2.3) * 0.28
      + Math.sin(t * 19.1 + phase * 3.9) * 0.14;
  }

  private push(
    x: number, y: number, r: number, color: number, inten: number, boost: number,
  ): void {
    let d = this.draws[this.drawCount];
    if (!d) {
      d = { x: 0, y: 0, r: 0, color: 0, inten: 0, boost: 1 };
      this.draws[this.drawCount] = d;
    }
    d.x = x; d.y = y; d.r = r; d.color = color; d.inten = inten; d.boost = boost;
    this.drawCount++;
  }

  update(time: number, dt: number): void {
    this.t = time / 1000;

    for (let i = this.temp.length - 1; i >= 0; i--) {
      const t = this.temp[i];
      t._life = (t._life ?? 0) - dt * 1000;
      if (t._life <= 0) this.temp.splice(i, 1);
    }

    const darkRT = this.darkRT, addRT = this.addRT;
    if (!darkRT || !addRT) return;

    const cam = this.scene.cameras.main;
    const sx = cam.scrollX, sy = cam.scrollY;
    const vw = cam.width, vh = cam.height;

    // DayCycle is built after Lighting, so it can legitimately be missing on frame 0.
    const day = this.scene.day as DayCycle | undefined;
    const darkness = day ? day.darkness : RUN.nightDarkness;
    const night = day ? day.nightColor : COLORS.night;

    // ---- gather + cull -------------------------------------------------------
    this.drawCount = 0;

    const collect = (l: LightHandle, fade: number, boost = 1): void => {
      if (!l.on) return;
      let inten = l.intensity * fade;
      if (inten <= 0.012) return;
      let r = l.radius;
      let jx = 0, jy = 0;
      if (l.flicker > 0) {
        const w = this.wobble(l._phase ?? 0);
        inten *= 1 + l.flicker * w;
        r *= 1 + l.flicker * 0.18 * w;
        // Sub-pixel position jitter: the pool shivers without the sprite moving.
        jx = w * l.flicker * 6;
        jy = this.wobble((l._phase ?? 0) + 2.1) * l.flicker * 4;
      }
      const cx = l.x - sx + jx;
      const cy = l.y - sy + jy;
      if (cx + r < -CULL_PAD || cx - r > vw + CULL_PAD) return;
      if (cy + r < -CULL_PAD || cy - r > vh + CULL_PAD) return;
      this.push(cx, cy, r, l.color, clamp(inten, 0, 1.4), boost);
    };

    for (let i = 0; i < this.lights.length; i++) {
      const l = this.lights[i];
      collect(l, 1, l === this.playerLight ? PLAYER_BOOST : 1);
    }
    for (let i = 0; i < this.temp.length; i++) {
      const t = this.temp[i];
      // Ease-out: bright on frame one, gone softly.
      const k = clamp((t._life ?? 0) / (t._maxLife || 1), 0, 1);
      collect(t, k * k * (3 - 2 * k));
    }
    this.visibleCount = this.drawCount;

    // ---- flashlight cone -----------------------------------------------------
    const player = this.scene.player;
    let coneFrame = -1;
    let coneX = 0, coneY = 0, coneScale = 1, coneInten = 0;
    if ((this.flashlightOn || this.forceFlash) && player) {
      const a = Phaser.Math.Angle.Wrap(this.flashlightAngle);
      const step = (Math.PI * 2) / CONE_FRAMES;
      coneFrame = (Math.round(a / step) + CONE_FRAMES) % CONE_FRAMES;
      coneScale = PLAYER.flashRange / CONE_HALF;
      coneX = player.x - sx;
      coneY = player.y - sy;
      // A lazy breathing on the beam so it feels hand-held.
      coneInten = PLAYER.flashIntensity * (1 + 0.035 * Math.sin(this.t * 6.1));
    }

    // ---- darkness pass -------------------------------------------------------
    // Canvas has no batched erase blit, so the night would be an opaque wall. Keep a
    // much weaker tint there and let the additive pass do the talking.
    const darkAlpha = this.webgl ? darkness : darkness * 0.42;
    if (darkAlpha !== this.lastDarkness) {
      this.lastDarkness = darkAlpha;
      darkRT.setAlpha(darkAlpha);
      darkRT.setVisible(darkAlpha > 0.004);
    }
    if (darkness > 0.004) {
      darkRT.clear();
      darkRT.fill(night, 1);
      if (this.webgl) {
        darkRT.beginDraw();
        for (let i = 0; i < this.drawCount; i++) {
          const d = this.draws[i];
          // Two stamps per light. Because the capture blends normally, a wide weak halo
          // plus a tight strong core composites to a much steeper falloff than the
          // texture's own quadratic ramp — distinct pools instead of one flat wash.
          darkRT.stamp('light_radial', undefined, d.x, d.y, {
            alpha: Math.min(0.94, d.inten * HALO_ERASE * d.boost),
            scale: d.r / RADIAL_HALF,
            skipBatch: true,
          });
          darkRT.stamp('light_radial', undefined, d.x, d.y, {
            alpha: Math.min(0.94, d.inten * CORE_ERASE * d.boost),
            scale: (d.r * CORE_FRAC) / RADIAL_HALF,
            skipBatch: true,
          });
        }
        if (coneFrame >= 0) {
          darkRT.stamp('light_cone', coneFrame, coneX, coneY, {
            alpha: Math.min(1, coneInten),
            scale: coneScale,
            skipBatch: true,
          });
        }
        darkRT.endDraw(true);
      }
    }

    // ---- additive pass -------------------------------------------------------
    addRT.clear();
    const addFade = 1 - 0.75 * (day ? day.dawnAmount : 0);
    if (addFade > 0.02) {
      addRT.setVisible(true);
      addRT.beginDraw();
      for (let i = 0; i < this.drawCount; i++) {
        const d = this.draws[i];
        addRT.stamp('light_radial', undefined, d.x, d.y, {
          alpha: Math.min(1, d.inten * 0.30) * addFade,
          scale: d.r / RADIAL_HALF,
          tint: d.color,
          blendMode: Phaser.BlendModes.ADD,
          skipBatch: true,
        });
        // Hot centre, so the source itself glows rather than just tinting its surroundings.
        addRT.stamp('light_radial', undefined, d.x, d.y, {
          alpha: Math.min(1, d.inten * 0.34) * addFade,
          scale: (d.r * 0.4) / RADIAL_HALF,
          tint: d.color,
          blendMode: Phaser.BlendModes.ADD,
          skipBatch: true,
        });
      }
      if (coneFrame >= 0) {
        addRT.stamp('light_cone', coneFrame, coneX, coneY, {
          alpha: Math.min(1, coneInten * 0.34) * addFade,
          scale: coneScale,
          tint: PLAYER.flashColor,
          blendMode: Phaser.BlendModes.ADD,
          skipBatch: true,
        });
      }
      addRT.endDraw();
    } else {
      addRT.setVisible(false);
    }
  }

  destroy(): void {
    this.scene.scale.off('resize', this.onResize, this);
    this.darkRT?.destroy();
    this.addRT?.destroy();
    this.darkRT = null;
    this.addRT = null;
    this.lights = [];
    this.temp = [];
    this.draws = [];
  }
}
