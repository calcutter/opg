import Phaser from 'phaser';
import type { EnemyDef, EnemyType } from '../config';
import { DEPTH } from '../config';
import { EV } from '../core/Events';
import { audio } from '../core/AudioBus';
import { clamp, damp, wrapAngle } from '../core/MathUtil';
import type { GameScene } from '../scenes/GameScene';
import type { EnemyManager } from './EnemyManager';

export type EnemyState = 'emerging' | 'chasing' | 'attacking' | 'dying' | 'dead';

/**
 * A single undead. Pooled — `spawn()` resets it and `kill()` returns it to the pool, so
 * nothing is ever allocated mid-horde.
 *
 * OWNER: agent A5. Behaviour:
 *  - `emerging`: play `<type>-emerge`, no movement, invulnerable for the first
 *    `emergeInvulnFrac` of `emergeTime`, dirt-burst particles on spawn.
 *  - `chasing`: steer towards the player with a little flow/separation so the horde
 *    spreads instead of forming a single-file line; rotate the sprite to face travel.
 *  - `attacking`: within `reach`, play the attack frame and damage the player on
 *    `attackCooldown`.
 *  - `dying`: die frame, fade + sink, blood/bone particles, then return to the pool.
 */
export class Enemy extends Phaser.Physics.Arcade.Sprite {
  declare body: Phaser.Physics.Arcade.Body;
  declare scene: GameScene;

  def!: EnemyDef;
  kind: EnemyType = 'zombie';
  hp = 0;
  aiState: EnemyState = 'dead';
  speed = 0;

  /** Pool slot — the manager's spatial grid indexes enemies by this. */
  poolIndex = -1;
  /** Separation push written by EnemyManager each frame (already normalised-ish). */
  sepX = 0;
  sepY = 0;

  private mgr: EnemyManager | null = null;
  private emergeT = 0;
  private dieT = 0;
  private flashUntil = 0;
  private kbUntil = 0;
  private nextAttackAt = 0;
  private stuckT = 0;
  private wanderT = 0;
  private wanderDir = 0;
  private jitterPhase = 0;
  private jitterRate = 1;
  private stepT = 0;
  private baseScale = 1;
  private avoidDir = 0;
  private avoidT = 0;

  constructor(scene: GameScene, x: number, y: number) {
    super(scene, x, y, 'zombie', 0);
    scene.add.existing(this);
    scene.physics.add.existing(this);
    this.setOrigin(0.5, 0.5);
    this.setActive(false).setVisible(false);
    this.body.enable = false;
  }

  attachManager(mgr: EnemyManager, index: number): void {
    this.mgr = mgr;
    this.poolIndex = index;
  }

  /** Bring this pooled enemy to life at a position. */
  spawn(x: number, y: number, def: EnemyDef): void {
    this.def = def;
    this.kind = def.type;
    this.hp = def.hp;
    this.aiState = 'emerging';
    this.emergeT = 0;
    this.dieT = 0;
    this.flashUntil = 0;
    this.kbUntil = 0;
    this.stuckT = 0;
    this.wanderT = 0;
    this.stepT = 0;
    this.avoidT = 0;
    this.sepX = 0;
    this.sepY = 0;
    this.jitterPhase = Math.random() * Math.PI * 2;
    this.jitterRate = 0.5 + Math.random() * 0.9;
    this.speed = def.speed * (1 + (Math.random() * 2 - 1) * def.speedJitter);

    if (this.texture.key !== def.texture) this.setTexture(def.texture, 0);
    this.setFrame(0);
    this.clearTint();
    this.setAlpha(0.25);
    this.baseScale = 1;
    this.setScale(0.55);
    this.setRotation(Math.random() * Math.PI * 2);
    this.setPosition(x, y);
    this.setActive(true).setVisible(true);
    this.setDepth(DEPTH.ENTITY + y);

    this.body.enable = true;
    this.body.reset(x, y);
    this.body.setSize(def.bodyW, def.bodyH);
    this.body.setOffset((this.width - def.bodyW) / 2, (this.height - def.bodyH) / 2 + 2);
    this.body.setCollideWorldBounds(true);
    this.body.setMass(def.mass);
    // While clawing out of the soil it is a fixed obstacle, not a pushable body.
    this.body.immovable = true;
    this.body.setVelocity(0, 0);

    this.play(`${this.kind}-emerge`, true);
    this.scene.fx?.dirtBurst(x, y);
    audio().playAt('emerge', x, y, { volume: 0.55, detune: Math.random() * 400 - 200 });
  }

  /** Apply damage. Returns true if this hit killed it. */
  hurt(amount: number, knockback: number, fromX: number, fromY: number): boolean {
    if (!this.isVulnerable) return false;

    this.hp -= amount;
    const a = Math.atan2(this.y - fromY, this.x - fromX);
    const kb = knockback / Math.max(0.35, this.def.mass);
    if (kb > 4) {
      this.body.velocity.x = Math.cos(a) * kb;
      this.body.velocity.y = Math.sin(a) * kb;
      this.kbUntil = this.scene.time.now + clamp(kb * 0.42, 50, 220);
    }

    this.setTintFill(0xffffff);
    this.flashUntil = this.scene.time.now + 60;

    const matter = this.kind === 'skeleton' ? 'bone' : 'flesh';
    this.scene.events.emit(EV.ENEMY_HIT, this.x, this.y, a, matter);

    if (this.hp <= 0) {
      this.startDying(a);
      return true;
    }

    audio().playVariant(this.def.hurtKeys, this.x, this.y, { volume: 0.45 });
    return false;
  }

  private startDying(angle: number): void {
    this.aiState = 'dying';
    this.dieT = 0;
    this.body.setVelocity(
      Math.cos(angle) * 60,
      Math.sin(angle) * 60,
    );
    this.body.enable = false;
    this.setDepth(DEPTH.GROUND_DECAL + 5);
    this.clearTint();
    this.setTint(this.def.tintDeath);
    this.play(`${this.kind}-die`, true);

    const fx = this.scene.fx;
    if (this.kind === 'skeleton') {
      fx?.boneHit(this.x, this.y, angle);
      fx?.boneHit(this.x, this.y, angle + 2.2);
    } else {
      fx?.bloodBig(this.x, this.y);
    }
    audio().playVariant(this.def.dieKeys, this.x, this.y, { volume: 0.7 });

    this.mgr?.onEnemyDied(this);

    if (Math.random() < this.def.dropChance) {
      this.scene.pickups?.spawnPickup(this.rollDrop(), this.x, this.y);
    }
  }

  private rollDrop(): string {
    const r = Math.random();
    if (this.kind === 'brute') return r < 0.42 ? 'health' : r < 0.78 ? 'ammo_shell' : 'ammo_light';
    return r < 0.5 ? 'ammo_light' : r < 0.78 ? 'ammo_shell' : 'health';
  }

  /** Instant removal without loot or particles (used by the sunrise wipe). */
  vaporise(): void {
    if (this.aiState === 'dead') return;
    const wasAlive = this.isAlive;
    this.aiState = 'dying';
    if (wasAlive) this.mgr?.onEnemyDied(this, false);
    this.retire();
  }

  /** Back to the pool. */
  private retire(): void {
    this.aiState = 'dead';
    this.body.enable = false;
    this.body.setVelocity(0, 0);
    this.setActive(false).setVisible(false);
    this.clearTint();
    this.setAlpha(1);
    this.setScale(1);
    this.stop();
  }

  /** Per-frame AI. */
  tick(dt: number): void {
    const now = this.scene.time.now;

    if (this.flashUntil && now >= this.flashUntil) {
      this.flashUntil = 0;
      this.clearTint();
      if (this.aiState === 'dying') this.setTint(this.def.tintDeath);
    }

    switch (this.aiState) {
      case 'emerging': this.tickEmerging(dt); break;
      case 'chasing': this.tickChasing(dt, now); break;
      case 'attacking': this.tickAttacking(dt, now); break;
      case 'dying': this.tickDying(dt); break;
      default: return;
    }

    this.setDepth(this.aiState === 'dying' ? DEPTH.GROUND_DECAL + 5 : DEPTH.ENTITY + this.y);
  }

  private tickEmerging(dt: number): void {
    this.emergeT += dt;
    const k = clamp(this.emergeT / this.def.emergeTime, 0, 1);
    // Rise out of the ground: grow and fade in, with a last-moment settle.
    this.setScale(this.baseScale * (0.55 + 0.45 * Math.pow(k, 0.65)));
    this.setAlpha(0.25 + 0.75 * Math.min(1, k * 1.6));
    this.body.setVelocity(0, 0);

    if (k >= 1) {
      this.aiState = 'chasing';
      this.body.immovable = false;
      this.setScale(this.baseScale);
      this.setAlpha(1);
      this.play(`${this.kind}-walk`, true);
      this.nextAttackAt = this.scene.time.now + 180;
    }
  }

  /** Desired travel direction: towards the player, plus separation, jitter and avoidance. */
  private steer(dt: number, now: number): void {
    const p = this.scene.player;
    let dx = p.x - this.x;
    let dy = p.y - this.y;
    const d = Math.hypot(dx, dy) || 1;
    dx /= d; dy /= d;

    // Boids-style push-apart so a 150-strong horde spreads into a wave.
    dx += this.sepX * 1.35;
    dy += this.sepY * 1.35;

    // Per-enemy steering jitter: a slow sideways weave, unique per instance.
    this.jitterPhase += dt * this.jitterRate;
    const weave = Math.sin(this.jitterPhase) * 0.3;
    dx += -dy * weave;
    dy += dx * weave;

    // Cheap obstacle avoidance: if the tile ahead is blocked, commit to a side-step.
    if (this.avoidT > 0) {
      this.avoidT -= dt;
      dx += Math.cos(this.avoidDir) * 1.1;
      dy += Math.sin(this.avoidDir) * 1.1;
    } else {
      const look = this.def.radius + 22;
      const ax = this.x + dx * look;
      const ay = this.y + dy * look;
      if (this.scene.world?.isBlockedAt(ax, ay)) {
        const base = Math.atan2(dy, dx);
        const side = Math.random() < 0.5 ? 1 : -1;
        let found = false;
        for (const off of [side * 1.0, -side * 1.0, side * 1.9]) {
          const a = base + off;
          if (!this.scene.world.isBlockedAt(this.x + Math.cos(a) * look, this.y + Math.sin(a) * look)) {
            this.avoidDir = a;
            this.avoidT = 0.35;
            found = true;
            break;
          }
        }
        if (!found) { this.avoidDir = base + Math.PI * 0.6 * side; this.avoidT = 0.3; }
      }
    }

    // Unstick: if a wall has us pinned, wander sideways for a moment.
    const moving = Math.hypot(this.body.velocity.x, this.body.velocity.y);
    if (moving < this.speed * 0.25) {
      this.stuckT += dt;
      if (this.stuckT > 0.45 && this.wanderT <= 0) {
        this.wanderT = 0.6;
        this.wanderDir = Math.atan2(dy, dx) + (Math.random() < 0.5 ? 1.5 : -1.5);
        this.stuckT = 0;
      }
    } else {
      this.stuckT = 0;
    }
    if (this.wanderT > 0) {
      this.wanderT -= dt;
      dx += Math.cos(this.wanderDir) * 1.4;
      dy += Math.sin(this.wanderDir) * 1.4;
    }

    const m = Math.hypot(dx, dy) || 1;
    const vx = (dx / m) * this.speed;
    const vy = (dy / m) * this.speed;

    if (now < this.kbUntil) {
      // Riding out a knockback — bleed it off instead of fighting it.
      this.body.velocity.x = damp(this.body.velocity.x, vx * 0.2, 7, dt);
      this.body.velocity.y = damp(this.body.velocity.y, vy * 0.2, 7, dt);
    } else {
      this.body.velocity.x = damp(this.body.velocity.x, vx, 12, dt);
      this.body.velocity.y = damp(this.body.velocity.y, vy, 12, dt);
    }

    // Top-down sprites face EAST at rotation 0.
    const sp = Math.hypot(this.body.velocity.x, this.body.velocity.y);
    if (sp > 6) {
      const want = Math.atan2(this.body.velocity.y, this.body.velocity.x);
      const cur = this.rotation;
      const delta = wrapAngle(want - cur);
      const step = 9 * dt;
      this.setRotation(wrapAngle(cur + clamp(delta, -step, step)));
    }
  }

  private tickChasing(dt: number, now: number): void {
    const p = this.scene.player;
    this.steer(dt, now);

    if (this.anims.currentAnim?.key !== `${this.kind}-walk`) this.play(`${this.kind}-walk`, true);

    // Heavy footfalls for the brute — a wall of these is why it's rate-limited by AudioBus.
    if (this.kind === 'brute') {
      this.stepT -= dt;
      if (this.stepT <= 0) {
        this.stepT = 0.62;
        audio().playAt('brute_step', this.x, this.y, { volume: 0.4 });
        this.scene.fx?.heavyStep(this.x, this.y + 6);
      }
    }

    if (p.alive && Phaser.Math.Distance.Between(this.x, this.y, p.x, p.y) <= this.def.reach) {
      this.aiState = 'attacking';
      this.nextAttackAt = Math.max(this.nextAttackAt, now + 200);
      this.play(`${this.kind}-attack`, true);
    }
  }

  private tickAttacking(dt: number, now: number): void {
    const p = this.scene.player;
    const d = Phaser.Math.Distance.Between(this.x, this.y, p.x, p.y);

    if (!p.alive || d > this.def.reach * 1.3) {
      this.aiState = 'chasing';
      this.play(`${this.kind}-walk`, true);
      return;
    }

    if (this.anims.currentAnim?.key !== `${this.kind}-attack`) this.play(`${this.kind}-attack`, true);

    // Lean in while swinging, but keep separating so they don't stack on one pixel.
    if (now < this.kbUntil) {
      this.body.velocity.x = damp(this.body.velocity.x, 0, 7, dt);
      this.body.velocity.y = damp(this.body.velocity.y, 0, 7, dt);
    } else {
      const sx = this.sepX * this.speed * 0.7;
      const sy = this.sepY * this.speed * 0.7;
      const ax = ((p.x - this.x) / (d || 1)) * this.speed * 0.3 + sx;
      const ay = ((p.y - this.y) / (d || 1)) * this.speed * 0.3 + sy;
      this.body.velocity.x = damp(this.body.velocity.x, ax, 10, dt);
      this.body.velocity.y = damp(this.body.velocity.y, ay, 10, dt);
    }

    const want = Math.atan2(p.y - this.y, p.x - this.x);
    this.setRotation(wrapAngle(this.rotation + clamp(wrapAngle(want - this.rotation), -7 * dt, 7 * dt)));

    if (now >= this.nextAttackAt) {
      this.nextAttackAt = now + this.def.attackCooldown * 1000;
      p.takeDamage(this.def.damage, this.x, this.y);
    }
  }

  private tickDying(dt: number): void {
    this.dieT += dt;
    const k = clamp(this.dieT / 0.7, 0, 1);
    this.setAlpha(1 - k * k);
    this.setScale(this.baseScale * (1 - k * 0.22));
    if (k >= 1) this.retire();
  }

  get isAlive(): boolean { return this.aiState !== 'dead' && this.aiState !== 'dying'; }
  get isVulnerable(): boolean {
    if (this.aiState === 'chasing' || this.aiState === 'attacking') return true;
    if (this.aiState === 'emerging') {
      return this.emergeT >= this.def.emergeTime * this.def.emergeInvulnFrac;
    }
    return false;
  }
}
