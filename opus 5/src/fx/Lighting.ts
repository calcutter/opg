import Phaser from 'phaser';
import { DEPTH, PLAYER } from '../config';
import type { LightHandle } from '../core/types';
import type { GameScene } from '../scenes/GameScene';

/**
 * Screen-space dynamic lighting.
 *
 * OWNER: agent A6. Intended implementation (two passes, both screen-sized RenderTextures
 * pinned to the camera with scrollFactor 0):
 *
 *  1. DARKNESS PASS (depth DEPTH.DARKNESS) — fill with `nightColor` at `darkness` alpha,
 *     then `erase()` the `light_radial` texture at each visible light, scaled to its
 *     radius and alpha'd by its intensity, so light carves holes in the night.
 *  2. ADDITIVE PASS (depth DEPTH.LIGHT_ADD, blendMode ADD) — draw the same lights again
 *     tinted their own colour at a lower alpha so torches cast warm pools and the
 *     flashlight reads as a real beam.
 *
 * The flashlight uses the pre-rendered `light_cone` 32-frame rotation sheet (frame 0 points
 * east) so no runtime rotation of render-texture draws is needed. Cull lights that are off
 * screen. Flicker is a cheap per-light sine + noise on intensity.
 */
export class Lighting {
  private scene: GameScene;
  private lights: LightHandle[] = [];
  private temp: LightHandle[] = [];
  private darkRT: Phaser.GameObjects.RenderTexture | null = null;
  private addRT: Phaser.GameObjects.RenderTexture | null = null;

  /** The player's personal light, created in create(). */
  playerLight!: LightHandle;
  /** The flashlight cone, toggled by the player. */
  flashlightOn = false;
  flashlightAngle = 0;

  constructor(scene: GameScene) { this.scene = scene; }

  create(): void {
    const cam = this.scene.cameras.main;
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
    this.temp.push({
      x, y, radius, color, intensity, flicker: 0, on: true,
      _life: durationMs, _maxLife: durationMs,
    });
  }

  setFlashlight(on: boolean): void { this.flashlightOn = on; }
  setFlashlightAngle(rad: number): void { this.flashlightAngle = rad; }

  /** Count of registered persistent lights — handy for debug overlays. */
  get lightCount(): number { return this.lights.length + this.temp.length; }

  update(_time: number, dt: number): void {
    for (let i = this.temp.length - 1; i >= 0; i--) {
      const t = this.temp[i];
      t._life = (t._life ?? 0) - dt * 1000;
      if (t._life <= 0) this.temp.splice(i, 1);
    }
    // IMPLEMENT (A6): composite the darkness + additive passes here.
  }

  destroy(): void {
    this.scene.scale.off('resize', this.onResize, this);
    this.darkRT?.destroy();
    this.addRT?.destroy();
    this.lights = [];
    this.temp = [];
  }
}
