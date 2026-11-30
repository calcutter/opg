import Phaser from 'phaser';
import { SPAWN, NIGHT_MS } from '../config.js';
import Enemy from './Enemy.js';

const WAVE_EVERY_MS = 60000;
const ONSCREEN_MIN = 420;

/**
 * Spawner - keeps the enemy population at the time-scaled cap.
 *
 *   const spawner = new Spawner(scene, player, enemies, () => openCells);
 *   spawner.update(dt, elapsedMs);      // elapsedMs drives difficulty (0..NIGHT_MS)
 *   spawner.stop();
 *
 * `getOpenCells()` returns an array of world-space points `{x, y}` where an enemy
 * may rise (tile centres of walkable ground). The array is read, never mutated.
 */
export default class Spawner {
  constructor(scene, player, enemies, getOpenCells) {
    this.scene = scene;
    this.player = player;
    this.enemies = enemies;
    this.getOpenCells = getOpenCells || (() => null);
    this.running = true;
    this.nextSpawnAt = 800;
    this.nextWaveAt = WAVE_EVERY_MS;
    this.waveQueue = 0;
    this.waveTick = 0;
    this.lastElapsed = 0;
    this.spawned = 0;
    this.cap = SPAWN.startCap;
    this.interval = SPAWN.startIntervalMs;
  }

  stop() { this.running = false; this.waveQueue = 0; }
  start() { this.running = true; }

  update(dt, elapsedMs) {
    if (!this.running) return;
    if (elapsedMs < (SPAWN.graceMs || 0)) { this.lastElapsed = elapsedMs; return; }
    // clock scrubbed backwards (dev) -> re-anchor timers
    if (elapsedMs < this.lastElapsed - 500) {
      this.nextSpawnAt = elapsedMs + 300;
      this.nextWaveAt = (Math.floor(elapsedMs / WAVE_EVERY_MS) + 1) * WAVE_EVERY_MS;
      this.waveQueue = 0;
    }
    this.lastElapsed = elapsedMs;

    const progress = Phaser.Math.Clamp(elapsedMs / NIGHT_MS, 0, 1);
    this.progress = progress;
    this.cap = Math.round(Phaser.Math.Linear(SPAWN.startCap, SPAWN.endCap, progress));
    this.interval = Phaser.Math.Linear(SPAWN.startIntervalMs, SPAWN.endIntervalMs, progress);
    const alive = this.enemies.countActive(true);

    // mini-wave every 60 s
    if (elapsedMs >= this.nextWaveAt) {
      this.nextWaveAt += WAVE_EVERY_MS;
      this.waveQueue += Phaser.Math.Between(6, 10);
      this.waveTick = 0;
    }
    if (this.waveQueue > 0) {
      this.waveTick -= dt;
      if (this.waveTick <= 0 && alive < this.cap + 12) {
        this.waveTick = 140;
        this.waveQueue--;
        this.spawnOne(progress);
      }
    }

    if (elapsedMs >= this.nextSpawnAt) {
      if (alive < this.cap) {
        this.nextSpawnAt = elapsedMs + this.interval * Phaser.Math.FloatBetween(0.75, 1.25);
        this.spawnOne(progress);
      } else {
        this.nextSpawnAt = elapsedMs + 200;
      }
    }
  }

  pickType(progress) {
    const r = Math.random();
    const brute = progress >= 0.5 ? Math.min(0.15, ((progress - 0.5) / 0.3) * 0.15) : 0;
    const skel = progress > 0.25 ? Math.min(0.40, ((progress - 0.25) / 0.25) * 0.40) : 0;
    if (r < brute) return 'brute';
    if (r < brute + skel) return 'skeleton';
    return 'zombie';
  }

  /** A point between minDist and maxDist from the player, preferably off-screen. */
  pickPosition() {
    const p = this.player;
    const cells = this.getOpenCells();
    const cam = this.scene.cameras.main;
    const view = cam.worldView;
    const pad = 70;
    const min2 = SPAWN.minDist * SPAWN.minDist, max2 = SPAWN.maxDist * SPAWN.maxDist;
    const onscreen2 = ONSCREEN_MIN * ONSCREEN_MIN;
    const offscreen = (x, y) => x < view.x - pad || x > view.right + pad || y < view.y - pad || y > view.bottom + pad;

    if (cells && cells.length) {
      let fallback = null;
      for (let i = 0; i < 40; i++) {
        const c = cells[(Math.random() * cells.length) | 0];
        const dx = c.x - p.x, dy = c.y - p.y;
        const d2 = dx * dx + dy * dy;
        if (d2 < min2 || d2 > max2) continue;
        if (offscreen(c.x, c.y)) return c;
        if (!fallback && d2 > onscreen2) fallback = c;
      }
      if (fallback) return fallback;
      // relax the distance band
      for (let i = 0; i < 40; i++) {
        const c = cells[(Math.random() * cells.length) | 0];
        const dx = c.x - p.x, dy = c.y - p.y;
        const d2 = dx * dx + dy * dy;
        if (d2 > onscreen2 && d2 < max2 * 2.5) return c;
      }
    }
    // no cell list: ring around the player clamped to world bounds
    const b = this.scene.physics.world.bounds;
    for (let i = 0; i < 12; i++) {
      const a = Math.random() * Math.PI * 2;
      const d = Phaser.Math.FloatBetween(SPAWN.minDist, SPAWN.maxDist);
      const x = Phaser.Math.Clamp(p.x + Math.cos(a) * d, b.x + 40, b.right - 40);
      const y = Phaser.Math.Clamp(p.y + Math.sin(a) * d, b.y + 40, b.bottom - 40);
      if (offscreen(x, y) || i === 11) return { x, y };
    }
    return { x: p.x + SPAWN.minDist, y: p.y };
  }

  spawnOne(progress = this.progress || 0, type = null) {
    const pos = this.pickPosition();
    if (!pos) return null;
    return this.spawnAt(pos.x, pos.y, type || this.pickType(progress));
  }

  spawnAt(x, y, type) {
    let e = this.enemies.getFirstDead(false);
    if (e) {
      e.spawn(x, y, type);
    } else {
      e = new Enemy(this.scene, x, y, type);
      this.enemies.add(e);
    }
    this.spawned++;
    return e;
  }
}
