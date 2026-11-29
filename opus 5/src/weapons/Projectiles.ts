import Phaser from 'phaser';
import type { WeaponDef } from '../config';
import { DEPTH, WORLD_W, WORLD_H } from '../config';
import type { GameScene } from '../scenes/GameScene';
import type { Enemy } from '../entities/Enemy';

/**
 * Phaser destroys a scene's Groups as part of its own shutdown, and the order of that
 * versus the SHUTDOWN event is not guaranteed. Clearing an already-destroyed Group throws
 * (`children` is undefined), which previously took the whole game down on the way to the
 * results screen. Only clear a Group that is still intact.
 */
function clearGroup(g?: { children?: unknown; clear?: (a: boolean, b: boolean) => unknown } | null): void {
  if (g && g.children && typeof g.clear === 'function') g.clear(true, true);
}

/**
 * Pooled bullets and shotgun pellets.
 *
 * OWNER: agent A4. Each projectile is an Image in a physics group with a lifetime; on
 * expiry or on hitting world.solids it plays a bulletImpact effect for the surface under
 * it, and on overlapping an enemy it calls `enemies.damageEnemy(...)` then dies. Pellets
 * also damage crates via `pickups.damageCrate`. Keep bullets as a fixed-size pool.
 */

/** Hard cap. The shotgun throws 8 at a time and they live under half a second. */
const POOL_SIZE = 288;

interface Proj {
  spr: Phaser.Physics.Arcade.Sprite;
  /** Remaining life in ms. <= 0 means inactive. */
  life: number;
  maxLife: number;
  damage: number;
  knockback: number;
  angle: number;
  baseScale: number;
  pellet: boolean;
}

export class Projectiles {
  private scene: GameScene;
  group!: Phaser.Physics.Arcade.Group;

  private pool: Proj[] = [];
  private bySprite = new Map<Phaser.GameObjects.GameObject, Proj>();
  private cursor = 0;
  private wired = false;
  /** Live count, exposed for debugging / HUD. */
  activeCount = 0;

  constructor(scene: GameScene) { this.scene = scene; }

  create(): void {
    this.group = this.scene.physics.add.group({ runChildUpdate: false });

    for (let i = 0; i < POOL_SIZE; i++) {
      const spr = this.scene.physics.add.sprite(0, 0, 'bullet') as Phaser.Physics.Arcade.Sprite;
      spr.setDepth(DEPTH.PROJECTILE);
      spr.setBlendMode(Phaser.BlendModes.ADD);
      spr.setActive(false).setVisible(false);
      const body = spr.body as Phaser.Physics.Arcade.Body | null;
      if (body) {
        body.setAllowGravity(false);
        body.setSize(5, 5, true);
        body.enable = false;
      }
      this.group.add(spr);
      const p: Proj = {
        spr, life: 0, maxLife: 1, damage: 0, knockback: 0,
        angle: 0, baseScale: 1, pellet: false,
      };
      this.pool.push(p);
      this.bySprite.set(spr, p);
    }
  }

  /**
   * Colliders can only be registered once the groups they talk to exist, and
   * GameScene builds enemies/pickups *after* us — so wire on the first update.
   */
  private wire(): void {
    if (this.wired) return;
    const s = this.scene;
    if (!s.world?.solids || !s.enemies?.group || !s.pickups?.crates) return;
    this.wired = true;

    s.physics.add.overlap(this.group, s.world.solids, (a: any, b: any) => {
      void b;
      const p = this.bySprite.get(a);
      if (p && p.life > 0) this.kill(p, true);
    });

    s.physics.add.overlap(this.group, s.enemies.group, (a: any, b: any) => {
      const p = this.bySprite.get(a);
      if (!p || p.life <= 0) return;
      const e = b as Enemy;
      if (!e.active || !e.isVulnerable) return;
      const spr = p.spr;
      s.enemies.damageEnemy(e, p.damage, p.knockback, spr.x, spr.y);
      this.kill(p, false);
    });

    s.physics.add.overlap(this.group, s.pickups.crates, (a: any, b: any) => {
      const p = this.bySprite.get(a);
      if (!p || p.life <= 0) return;
      const crate = b as Phaser.GameObjects.GameObject;
      if (!crate.active) return;
      s.pickups.damageCrate(crate, p.damage);
      this.kill(p, true);
    });
  }

  /** Grab the next free slot, stealing the oldest if the pool is somehow saturated. */
  private claim(): Proj {
    for (let i = 0; i < POOL_SIZE; i++) {
      const p = this.pool[(this.cursor + i) % POOL_SIZE];
      if (p.life <= 0) {
        this.cursor = (this.cursor + i + 1) % POOL_SIZE;
        return p;
      }
    }
    const p = this.pool[this.cursor];
    this.cursor = (this.cursor + 1) % POOL_SIZE;
    this.kill(p, false);
    return p;
  }

  /** Fire one projectile. `def` supplies speed, damage, lifetime and look. */
  fire(x: number, y: number, angle: number, def: WeaponDef, isPellet: boolean): void {
    const speed = def.muzzleSpeed ?? 900;
    const life = def.projectileLifeMs ?? 900;
    const p = this.claim();
    const spr = p.spr;

    p.life = life;
    p.maxLife = life;
    p.damage = def.damage;
    p.knockback = def.knockback;
    p.angle = angle;
    p.pellet = isPellet;
    p.baseScale = isPellet ? 1 : 1.1;

    spr.setTexture(isPellet ? 'pellet' : 'bullet');
    spr.setPosition(x, y);
    spr.setRotation(angle);
    spr.setScale(p.baseScale);
    spr.setAlpha(1);
    spr.setActive(true).setVisible(true);
    spr.setDepth(DEPTH.PROJECTILE);

    const body = spr.body as Phaser.Physics.Arcade.Body | null;
    if (body) {
      body.enable = true;
      // A slightly randomised speed keeps a shotgun blast from reading as one solid bar.
      const v = speed * (isPellet ? 0.86 + Math.random() * 0.28 : 1);
      body.setVelocity(Math.cos(angle) * v, Math.sin(angle) * v);
    }
    this.activeCount++;
  }

  /** Retire a projectile. `impact` plays the surface hit effect (walls / expiry). */
  private kill(p: Proj, impact: boolean): void {
    const spr = p.spr;
    if (!spr.active) return;
    if (impact) {
      const surface = this.scene.world?.surfaceAt(spr.x, spr.y) ?? 'dirt';
      this.scene.fx?.bulletImpact(spr.x, spr.y, p.angle, surface);
    }
    p.life = 0;
    const body = spr.body as Phaser.Physics.Arcade.Body | null;
    if (body) { body.setVelocity(0, 0); body.enable = false; }
    spr.setActive(false).setVisible(false);
    this.activeCount = Math.max(0, this.activeCount - 1);
  }

  update(_time: number, dt: number): void {
    this.wire();
    const ms = dt * 1000;
    for (let i = 0; i < POOL_SIZE; i++) {
      const p = this.pool[i];
      if (p.life <= 0) continue;
      p.life -= ms;
      const spr = p.spr;
      if (p.life <= 0) { this.kill(p, true); continue; }
      if (spr.x < 0 || spr.y < 0 || spr.x > WORLD_W || spr.y > WORLD_H) {
        this.kill(p, false);
        continue;
      }
      // Tracers thin out and dim as they run out of steam — reads as a trail falling off.
      const t = p.life / p.maxLife;
      const k = 0.45 + t * 0.55;
      spr.setScale(p.baseScale * k, p.baseScale * (0.6 + t * 0.4));
      spr.setAlpha(0.35 + t * 0.65);
    }
  }

  destroy(): void {
    for (const p of this.pool) {
      p.life = 0;
      p.spr.destroy();
    }
    this.pool.length = 0;
    this.bySprite.clear();
    this.activeCount = 0;
    this.wired = false;
    clearGroup(this.group);
  }
}
