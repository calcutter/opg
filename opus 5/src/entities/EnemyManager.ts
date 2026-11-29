import Phaser from 'phaser';
import type { EnemyType } from '../config';
import { ENEMIES, SPAWN, WORLD_W, WORLD_H } from '../config';
import { EV } from '../core/Events';
import { Rng, sampleCurve } from '../core/Rng';
import { audio } from '../core/AudioBus';
import { clamp } from '../core/MathUtil';
import { Enemy } from './Enemy';
import type { GameScene } from '../scenes/GameScene';

/**
 * Phaser destroys a scene's Groups as part of its own shutdown, and the order of that
 * versus the SHUTDOWN event is not guaranteed. Clearing an already-destroyed Group throws
 * (`children` is undefined), which previously took the whole game down on the way to the
 * results screen. Only clear a Group that is still intact.
 */
function clearGroup(g?: { children?: unknown; clear?: (a: boolean, b: boolean) => unknown } | null): void {
  if (g && g.children && typeof g.clear === 'function') g.clear(true, true);
}

/** Pool size — the alive cap tops out at 175, plus headroom for corpses mid-fade. */
const POOL_SIZE = 240;
/** Separation grid cell, in px. A little wider than the biggest body. */
const CELL = 56;
/** Hard cap on neighbours considered per enemy per frame. */
const MAX_NEIGHBOURS = 7;

const TYPE_ORDER: EnemyType[] = ['zombie', 'skeleton', 'brute'];

/**
 * Spawns, pools and updates the horde, and is the single entry point weapons use to deal
 * damage to enemies.
 *
 * OWNER: agent A5. Responsibilities:
 *  - Pool of Enemy instances in a physics group; never allocate during a run.
 *  - Spawn director: read SPAWN.rateCurve / aliveCapCurve against DayCycle.elapsed, pick a
 *    type by ENEMIES[*].unlockAt + weight(t), choose a position on the SPAWN ring that is
 *    `world.isOpenAt()` and not on screen centre, and spawn in clusters.
 *  - SPAWN.surgeTimes trigger a telegraphed surge (wave_warn sfx + EV.WAVE_SURGE).
 *  - Collide enemies with world.solids and with each other (cheap separation).
 *  - Emit EV.ENEMY_SPAWNED / EV.ENEMY_HIT / EV.ENEMY_KILLED.
 *  - Occasional positional groan sfx, rate-limited.
 */
export class EnemyManager {
  private scene: GameScene;
  group!: Phaser.Physics.Arcade.Group;
  aliveCount = 0;
  totalKills = 0;

  private rng!: Rng;
  private pool: Enemy[] = [];
  private spawning = true;
  private spawnAccum = 0;

  // Telegraphed surges.
  private surgeRemaining = 0;
  private surgeTimer = 0;

  // Separation grid (allocation-free linked lists).
  private cols = 0;
  private rows = 0;
  private heads!: Int32Array;
  private nextIdx!: Int32Array;

  private groanTimer = 1.2;
  private wipeQueue: Enemy[] = [];
  private wipeTimer = 0;

  constructor(scene: GameScene) { this.scene = scene; }

  create(): void {
    this.rng = new Rng((this.scene.seed ^ 0x9e3779b9) >>> 0);
    this.group = this.scene.physics.add.group({ classType: Enemy, runChildUpdate: false });

    for (let i = 0; i < POOL_SIZE; i++) {
      const e = new Enemy(this.scene, 0, 0);
      e.attachManager(this, i);
      this.group.add(e, false);
      this.pool.push(e);
    }

    this.cols = Math.ceil(WORLD_W / CELL);
    this.rows = Math.ceil(WORLD_H / CELL);
    this.heads = new Int32Array(this.cols * this.rows).fill(-1);
    this.nextIdx = new Int32Array(POOL_SIZE).fill(-1);

    this.scene.events.on(EV.WAVE_SURGE, this.onSurge, this);
  }

  private onSurge(): void {
    if (!this.spawning) return;
    this.surgeRemaining += SPAWN.surgeCount;
    this.surgeTimer = 0;
  }

  // ---------------------------------------------------------------- spawning

  private free(): Enemy | null {
    for (let i = 0; i < this.pool.length; i++) {
      if (this.pool[i].aiState === 'dead') return this.pool[i];
    }
    return null;
  }

  /** Force-spawn one enemy. */
  spawnAt(x: number, y: number, type: EnemyType): Enemy | null {
    const e = this.free();
    if (!e) return null;
    e.spawn(x, y, ENEMIES[type]);
    this.aliveCount++;
    this.scene.events.emit(EV.ENEMY_SPAWNED, type, x, y);
    return e;
  }

  private pickType(t: number): EnemyType {
    let total = 0;
    const w: number[] = [];
    for (let i = 0; i < TYPE_ORDER.length; i++) {
      const def = ENEMIES[TYPE_ORDER[i]];
      const v = t >= def.unlockAt ? Math.max(0, def.weight(t)) : 0;
      w.push(v);
      total += v;
    }
    if (total <= 0) return 'zombie';
    let r = this.rng.next() * total;
    for (let i = 0; i < w.length; i++) {
      r -= w[i];
      if (r <= 0) return TYPE_ORDER[i];
    }
    return 'zombie';
  }

  /**
   * A spot on the spawn ring that is walkable and off-camera, so the dead always claw
   * their way out of the ground out of sight rather than materialising in your face.
   */
  private findSpawnPoint(): { x: number; y: number } | null {
    const p = this.scene.player;
    const view = this.scene.cameras.main.worldView;
    let fallback: { x: number; y: number } | null = null;

    for (let i = 0; i < SPAWN.maxPlacementTries; i++) {
      const a = this.rng.next() * Math.PI * 2;
      const r = Math.sqrt(this.rng.float(SPAWN.minDist * SPAWN.minDist, SPAWN.maxDist * SPAWN.maxDist));
      const x = clamp(p.x + Math.cos(a) * r, 40, WORLD_W - 40);
      const y = clamp(p.y + Math.sin(a) * r, 40, WORLD_H - 40);
      if (!this.scene.world.isOpenAt(x, y)) continue;
      // Reject anything the player can currently see (a small inset so the very edge is fine).
      if (x > view.x - 24 && x < view.right + 24 && y > view.y - 24 && y < view.bottom + 24) {
        if (!fallback) fallback = { x, y };
        continue;
      }
      return { x, y };
    }
    return fallback;
  }

  private spawnCluster(t: number, budget: number): number {
    const origin = this.findSpawnPoint();
    if (!origin) return 0;
    const n = Math.max(1, Math.min(budget, this.rng.int(SPAWN.clusterSize[0], SPAWN.clusterSize[1])));
    let made = 0;
    for (let i = 0; i < n; i++) {
      let x = origin.x;
      let y = origin.y;
      if (i > 0) {
        for (let k = 0; k < 6; k++) {
          const ox = origin.x + this.rng.float(-SPAWN.clusterSpread, SPAWN.clusterSpread);
          const oy = origin.y + this.rng.float(-SPAWN.clusterSpread, SPAWN.clusterSpread);
          if (this.scene.world.isOpenAt(ox, oy)) { x = ox; y = oy; break; }
        }
      }
      if (this.spawnAt(x, y, this.pickType(t))) made++;
    }
    return made;
  }

  private updateDirector(dt: number): void {
    const t = this.scene.day?.elapsed ?? 0;
    const cap = Math.round(sampleCurve(SPAWN.aliveCapCurve, t));

    if (this.spawning) {
      const rate = sampleCurve(SPAWN.rateCurve, t);
      this.spawnAccum = Math.min(this.spawnAccum + rate * dt, 12);
      while (this.spawnAccum >= 1 && this.aliveCount < cap) {
        const budget = Math.min(Math.floor(this.spawnAccum), cap - this.aliveCount);
        const made = this.spawnCluster(t, budget);
        if (!made) { this.spawnAccum = Math.min(this.spawnAccum, 0.9); break; }
        this.spawnAccum -= made;
      }
    }

    // Surges may overfill the cap a little — that is the point of a surge.
    if (this.surgeRemaining > 0) {
      this.surgeTimer -= dt;
      if (this.surgeTimer <= 0 && this.aliveCount < cap * 1.3) {
        this.surgeTimer = 2.0 / SPAWN.surgeCount;
        const n = this.spawnCluster(t, Math.min(3, this.surgeRemaining));
        this.surgeRemaining -= Math.max(1, n);
      } else if (this.surgeTimer <= 0) {
        this.surgeTimer = 0.25;
      }
      if (this.surgeRemaining < 0) this.surgeRemaining = 0;
    }
  }

  // ------------------------------------------------------- separation + grid

  private cellOf(x: number, y: number): number {
    const cx = clamp((x / CELL) | 0, 0, this.cols - 1);
    const cy = clamp((y / CELL) | 0, 0, this.rows - 1);
    return cy * this.cols + cx;
  }

  private buildGrid(): void {
    this.heads.fill(-1);
    for (let i = 0; i < this.pool.length; i++) {
      const e = this.pool[i];
      if (!e.active || !e.isAlive) continue;
      const c = this.cellOf(e.x, e.y);
      this.nextIdx[i] = this.heads[c];
      this.heads[c] = i;
    }
  }

  /** Boids-ish push-apart, capped so 150 enemies stay cheap. */
  private applySeparation(): void {
    for (let i = 0; i < this.pool.length; i++) {
      const e = this.pool[i];
      if (!e.active || !e.isAlive) continue;
      e.sepX = 0; e.sepY = 0;

      const cx = clamp((e.x / CELL) | 0, 0, this.cols - 1);
      const cy = clamp((e.y / CELL) | 0, 0, this.rows - 1);
      let seen = 0;
      let ax = 0, ay = 0;

      for (let gy = cy - 1; gy <= cy + 1 && seen < MAX_NEIGHBOURS; gy++) {
        if (gy < 0 || gy >= this.rows) continue;
        for (let gx = cx - 1; gx <= cx + 1 && seen < MAX_NEIGHBOURS; gx++) {
          if (gx < 0 || gx >= this.cols) continue;
          let j = this.heads[gy * this.cols + gx];
          while (j !== -1 && seen < MAX_NEIGHBOURS) {
            if (j !== i) {
              const o = this.pool[j];
              const dx = e.x - o.x;
              const dy = e.y - o.y;
              const want = e.def.radius + o.def.radius + 4;
              const d2 = dx * dx + dy * dy;
              if (d2 < want * want) {
                const d = Math.sqrt(d2) || 0.001;
                const push = (1 - d / want) / d;
                ax += dx * push;
                ay += dy * push;
                seen++;
              }
            }
            j = this.nextIdx[j];
          }
        }
      }

      if (seen > 0) {
        const m = Math.hypot(ax, ay) || 1;
        // Clamp so a dense crush can't fling anyone across the map.
        const k = Math.min(1.6, m);
        e.sepX = (ax / m) * k;
        e.sepY = (ay / m) * k;
      }
    }
  }

  // ------------------------------------------------------------------ damage

  /**
   * Damage every living enemy inside a circle, optionally restricted to an arc.
   * @param arcDir  centre of the arc in radians (omit for a full circle)
   * @param arcHalf half-width of the arc in radians
   * @returns the number of enemies hit
   */
  damageArea(
    x: number, y: number, radius: number, damage: number, knockback: number,
    arcDir?: number, arcHalf?: number,
  ): number {
    let hits = 0;
    for (let i = 0; i < this.pool.length; i++) {
      const e = this.pool[i];
      if (!e.active || !e.isVulnerable) continue;
      const dx = e.x - x;
      const dy = e.y - y;
      const r = radius + e.def.radius;
      if (dx * dx + dy * dy > r * r) continue;
      if (arcDir !== undefined && arcHalf !== undefined) {
        const d = Phaser.Math.Angle.Wrap(Math.atan2(dy, dx) - arcDir);
        if (Math.abs(d) > arcHalf) continue;
      }
      e.hurt(damage, knockback, x, y);
      hits++;
    }
    return hits;
  }

  /** Damage one specific enemy (used by projectiles). */
  damageEnemy(
    e: Enemy, damage: number, knockback: number, fromX: number, fromY: number,
  ): boolean {
    if (!e || !e.active || !e.isVulnerable) return false;
    return e.hurt(damage, knockback, fromX, fromY);
  }

  /** Nearest living enemy within maxDist, or null. */
  closestTo(x: number, y: number, maxDist: number): Enemy | null {
    let best: Enemy | null = null;
    let bd = maxDist * maxDist;
    for (let i = 0; i < this.pool.length; i++) {
      const e = this.pool[i];
      if (!e.active || !e.isAlive) continue;
      const dx = e.x - x;
      const dy = e.y - y;
      const d2 = dx * dx + dy * dy;
      if (d2 < bd) { bd = d2; best = e; }
    }
    return best;
  }

  /** Called by Enemy when it enters `dying` (or is vaporised). */
  onEnemyDied(e: Enemy, scored = true): void {
    this.aliveCount = Math.max(0, this.aliveCount - 1);
    if (!scored) return;
    this.totalKills++;
    this.scene.events.emit(EV.ENEMY_KILLED, e.kind, e.x, e.y, e.def.score);
  }

  // ----------------------------------------------------------------- sunrise

  /** Sunrise: burn everything still standing. */
  wipeWithSunlight(): void {
    this.stopSpawning();
    const p = this.scene.player;
    this.wipeQueue = this.pool
      .filter((e) => e.active && e.isAlive)
      .sort((a, b) =>
        Phaser.Math.Distance.Squared(a.x, a.y, p.x, p.y) -
        Phaser.Math.Distance.Squared(b.x, b.y, p.x, p.y));
    this.wipeTimer = 0;
  }

  private updateWipe(dt: number): void {
    if (!this.wipeQueue.length) return;
    this.wipeTimer -= dt;
    if (this.wipeTimer > 0) return;
    this.wipeTimer = 0.045;
    for (let n = 0; n < 2 && this.wipeQueue.length; n++) {
      const e = this.wipeQueue.shift()!;
      if (!e.active || !e.isAlive) continue;
      this.scene.events.emit(EV.LIGHT_PULSE, e.x, e.y, 120, 0xffe8a8, 420, 0.9);
      this.scene.fx?.dirtBurst(e.x, e.y);
      if (e.kind === 'skeleton') this.scene.fx?.boneHit(e.x, e.y, Math.random() * 6.28);
      else this.scene.fx?.bloodBig(e.x, e.y);
      audio().playVariant(e.def.dieKeys, e.x, e.y, { volume: 0.45 });
      e.vaporise();
    }
  }

  /** Stop the spawn director (victory / defeat). */
  stopSpawning(): void {
    this.spawning = false;
    this.surgeRemaining = 0;
    this.spawnAccum = 0;
  }

  // ------------------------------------------------------------------ groans

  private updateGroans(dt: number): void {
    if (this.aliveCount <= 0) return;
    this.groanTimer -= dt;
    if (this.groanTimer > 0) return;
    // A few per second at most — a wall of 150 groans is unlistenable.
    this.groanTimer = this.rng.float(0.3, 0.75);

    const p = this.scene.player;
    let best: Enemy | null = null;
    let bd = Infinity;
    // Sample a handful at random and pick the closest, so groans bias towards you.
    for (let k = 0; k < 8; k++) {
      const e = this.pool[this.rng.int(0, this.pool.length - 1)];
      if (!e.active || !e.isAlive) continue;
      const d = Phaser.Math.Distance.Squared(e.x, e.y, p.x, p.y);
      if (d < bd) { bd = d; best = e; }
    }
    if (!best) return;
    audio().playVariant(best.def.groanKeys, best.x, best.y, { volume: 0.4 });
  }

  // ------------------------------------------------------------------ update

  update(_time: number, dt: number): void {
    this.updateDirector(dt);
    this.buildGrid();
    this.applySeparation();

    for (let i = 0; i < this.pool.length; i++) {
      const e = this.pool[i];
      if (e.active) e.tick(dt);
    }

    this.updateWipe(dt);
    this.updateGroans(dt);
  }

  destroy(): void {
    this.scene.events.off(EV.WAVE_SURGE, this.onSurge, this);
    this.wipeQueue = [];
    this.pool.forEach((e) => e.destroy());
    this.pool = [];
    clearGroup(this.group);
  }
}
