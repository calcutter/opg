import Phaser from 'phaser';
import { GAME_W, GAME_H, DEPTH } from '../config.js';

/**
 * FogSystem - three screen-sized TileSprite layers of soft noise that drift
 * with the wind and parallax faster than the world (scroll factor > 1) so they
 * read as low ground mist in front of the scene. Lives at DEPTH.FOG, i.e.
 * BELOW the lightmap, so the fog is lit/darkened consistently with the world.
 *
 *   this.fog = new FogSystem(this);
 *   update(time, delta) { this.fog.setIntensity(1 - progress * 0.6); this.fog.update(time, delta); }
 *   shutdown()         { this.fog.destroy(); }
 */
const LAYERS = [
  { tex: 'fog_1', alpha: 0.22, factor: 1.15, tileScale: 1.6, windX: 14, windY: 4, breath: 0.00031, phase: 0.0 },
  { tex: 'fog_2', alpha: 0.16, factor: 1.30, tileScale: 1.1, windX: -9, windY: 7, breath: 0.00047, phase: 2.1 },
  { tex: 'fog_1', alpha: 0.12, factor: 1.45, tileScale: 0.8, windX: 22, windY: -6, breath: 0.00039, phase: 4.2 },
];

export default class FogSystem {
  constructor(scene, { tint = 0xb8c4d8, depth = DEPTH.FOG } = {}) {
    this.scene = scene;
    this.intensity = 1;
    this.visible = true;
    this.layers = [];
    for (const def of LAYERS) {
      const ts = scene.add.tileSprite(0, 0, GAME_W, GAME_H, def.tex)
        .setOrigin(0, 0)
        .setScrollFactor(0)
        .setDepth(depth)
        .setTint(tint)
        .setAlpha(def.alpha);
      ts.tileScaleX = ts.tileScaleY = def.tileScale;
      ts.name = 'fog';
      this.layers.push({ def, ts, driftX: Math.random() * 1000, driftY: Math.random() * 1000 });
    }
    this._onShutdown = () => this.destroy();
    scene.events.once(Phaser.Scenes.Events.SHUTDOWN, this._onShutdown);
  }

  /** 0 = no fog, 1 = full. Dawn thins it: pass 1 - progress * 0.6. */
  setIntensity(v) { this.intensity = Phaser.Math.Clamp(v, 0, 1); }

  setVisible(on) {
    this.visible = !!on;
    for (const L of this.layers) L.ts.setVisible(this.visible);
  }

  setTint(color) { for (const L of this.layers) L.ts.setTint(color); }

  update(time, delta) {
    if (!this.visible) return;
    const cam = this.scene.cameras.main;
    const dt = delta * 0.001;
    const sx = cam.scrollX, sy = cam.scrollY;
    for (let i = 0; i < this.layers.length; i++) {
      const L = this.layers[i];
      const d = L.def;
      L.driftX += d.windX * dt;
      L.driftY += d.windY * dt;
      const ts = L.ts;
      // tilePosition is in un-scaled texture pixels, so divide by the tile scale to keep screen speed right
      ts.tilePositionX = (sx * d.factor + L.driftX) / d.tileScale;
      ts.tilePositionY = (sy * d.factor + L.driftY) / d.tileScale;
      const breathe = 0.85 + 0.15 * Math.sin(time * d.breath + d.phase);
      ts.alpha = d.alpha * breathe * this.intensity;
    }
  }

  destroy() {
    if (!this.scene) return;
    this.scene.events.off(Phaser.Scenes.Events.SHUTDOWN, this._onShutdown);
    for (const L of this.layers) L.ts.destroy();
    this.layers.length = 0;
    this.scene = null;
  }
}
