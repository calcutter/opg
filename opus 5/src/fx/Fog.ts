import Phaser from 'phaser';
import { DEPTH, FOG } from '../config';
import { clamp, lerp, mixColor, smoothstep } from '../core/MathUtil';
import type { GameScene } from '../scenes/GameScene';

/**
 * Three parallaxing, seamlessly tiled fog layers drawn in front of the world.
 *
 * Each entry in FOG.layers becomes a screen-sized TileSprite with that scrollFactor /
 * alpha / tint. Its tilePosition both drifts over time and tracks the camera
 * (`cam.scroll * scrollFactor + drift * t`) so the layers slide against each other as the
 * player moves. On top of that each layer gets its own slow, out-of-phase density and
 * scale "breathe" so the bank thickens and thins like real mountain fog instead of
 * sliding past as a flat sheet.
 *
 * Alphas are multiplied by DayCycle.fogScale (via setDensity) so the fog burns off at
 * dawn, and the total is capped — the player must always be able to pick enemies out of
 * it.
 */

interface LayerState {
  ts: Phaser.GameObjects.TileSprite;
  /** Phase offsets so the three layers never breathe together. */
  pA: number;
  pS: number;
  /** Slow wander added to the linear drift. */
  pW: number;
}

export class Fog {
  private scene: GameScene;
  private layers: LayerState[] = [];
  private t = 0;
  private density = 1;
  /** Smoothed density so a dawn ramp or a settings change never pops. */
  private shown = 1;
  private enabled = true;
  private lastTintK = -1;

  constructor(scene: GameScene) { this.scene = scene; }

  create(): void {
    // DEBUG: ?fog=0 kills the fog entirely, which is how you check the lighting pass.
    if (new URLSearchParams(location.search).get('fog') === '0') { this.enabled = false; return; }
    const cam = this.scene.cameras.main;
    FOG.layers.forEach((cfg, i) => {
      const ts = this.scene.add.tileSprite(0, 0, cam.width, cam.height, cfg.key)
        .setOrigin(0, 0)
        .setScrollFactor(0)
        .setDepth(DEPTH.FOG + i)
        .setAlpha(cfg.alpha)
        .setTint(cfg.tint)
        .setTileScale(cfg.scale, cfg.scale)
        .setBlendMode(Phaser.BlendModes.SCREEN);
      this.layers.push({
        ts,
        pA: i * 2.3 + 0.7,
        pS: i * 1.7 + 2.1,
        pW: i * 3.1,
      });
    });
    this.scene.scale.on('resize', this.onResize, this);
  }

  private onResize(size: Phaser.Structs.Size): void {
    this.layers.forEach((l) => l.ts.setSize(size.width, size.height));
  }

  /** True while the fog is actually drawing (false under ?fog=0). */
  get active(): boolean { return this.enabled; }

  setDensity(d: number): void { this.density = d; }

  update(_time: number, dt: number): void {
    if (!this.enabled) return;
    this.t += dt;
    // Approach the target density rather than snapping to it.
    this.shown += (this.density - this.shown) * Math.min(1, dt * 1.6);

    const cam = this.scene.cameras.main;
    const t = this.t;

    // The layers composite with SCREEN, which on a near-black night frame would wash the
    // whole map into milk. Darkening the tint toward the night colour keeps the lift tiny
    // at midnight — fog only really shows where a torch is already lighting it — and
    // releases it into pale morning mist as the sun comes up.
    const dawn = this.scene.day ? this.scene.day.dawnAmount : 0;
    const tintK = lerp(0.55, 1, smoothstep(0, 0.75, dawn));
    const retint = Math.abs(tintK - this.lastTintK) > 0.004;
    if (retint) this.lastTintK = tintK;

    for (let i = 0; i < this.layers.length; i++) {
      const L = this.layers[i];
      const cfg = FOG.layers[i];

      // Breathing scale: the texture swells very slightly, which reads as the bank
      // rolling toward and away from the camera.
      const scale = cfg.scale * (1 + 0.075 * Math.sin(t * 0.085 + L.pS));
      L.ts.setTileScale(scale, scale);

      // Linear drift plus a lazy lateral wander, so layers cross each other.
      const wanderX = Math.sin(t * 0.063 + L.pW) * 26;
      const wanderY = Math.cos(t * 0.047 + L.pW * 1.4) * 18;
      L.ts.tilePositionX =
        (cam.scrollX * cfg.scrollFactor + t * cfg.driftX + wanderX) / scale;
      L.ts.tilePositionY =
        (cam.scrollY * cfg.scrollFactor + t * cfg.driftY + wanderY) / scale;

      // Out-of-phase density pulse per layer, on top of the global day-cycle scale.
      const pulse = 1 + 0.3 * Math.sin(t * 0.11 + L.pA) + 0.14 * Math.sin(t * 0.29 + L.pA * 2.6);
      if (retint) L.ts.setTint(mixColor(0x0b1120, cfg.tint, tintK));
      L.ts.setAlpha(clamp(cfg.alpha * this.shown * pulse, 0, cfg.alpha * 1.45));
      L.ts.setVisible(L.ts.alpha > 0.008);
    }
  }

  destroy(): void {
    this.scene.scale.off('resize', this.onResize, this);
    this.layers.forEach((l) => l.ts.destroy());
    this.layers = [];
  }
}
