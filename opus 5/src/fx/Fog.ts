import Phaser from 'phaser';
import { DEPTH, FOG } from '../config';
import type { GameScene } from '../scenes/GameScene';

/**
 * Three parallaxing, seamlessly tiled fog layers drawn in front of the world.
 *
 * OWNER: agent A6. Each entry in FOG.layers becomes a screen-sized TileSprite with that
 * scrollFactor / alpha / tint, whose tilePosition drifts over time AND tracks the camera
 * (tilePositionX = cam.scrollX * scrollFactor + drift * t) so the layers slide against each
 * other as the player moves. Alphas are multiplied by DayCycle.fogScale so the fog burns
 * off at dawn.
 */
export class Fog {
  private scene: GameScene;
  private layers: Phaser.GameObjects.TileSprite[] = [];
  private t = 0;
  private density = 1;

  constructor(scene: GameScene) { this.scene = scene; }

  create(): void {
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
      this.layers.push(ts);
    });
    this.scene.scale.on('resize', this.onResize, this);
  }

  private onResize(size: Phaser.Structs.Size): void {
    this.layers.forEach((l) => l.setSize(size.width, size.height));
  }

  setDensity(d: number): void { this.density = d; }

  update(_time: number, dt: number): void {
    this.t += dt;
    const cam = this.scene.cameras.main;
    this.layers.forEach((l, i) => {
      const cfg = FOG.layers[i];
      l.tilePositionX = (cam.scrollX * cfg.scrollFactor + this.t * cfg.driftX) / cfg.scale;
      l.tilePositionY = (cam.scrollY * cfg.scrollFactor + this.t * cfg.driftY) / cfg.scale;
      l.setAlpha(cfg.alpha * this.density);
    });
  }

  destroy(): void {
    this.scene.scale.off('resize', this.onResize, this);
    this.layers.forEach((l) => l.destroy());
    this.layers = [];
  }
}
