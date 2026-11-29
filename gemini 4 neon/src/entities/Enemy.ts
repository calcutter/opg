import Phaser from 'phaser';
import { ASSET_KEYS, DEPTH } from '../config/constants';
import { EnemyType } from '../types/game';

export type EnemyState = 'emerging' | 'chasing' | 'dead';

interface EnemyStats {
  hp: number;
  speed: number;
  damage: number;
  radius: number;
  texture: string;
  walkAnim: string;
  knockbackResist: number;
}

const ENEMY_STATS: Record<EnemyType, EnemyStats> = {
  zombie: {
    hp: 55,
    speed: 92,
    damage: 14,
    radius: 15,
    texture: ASSET_KEYS.ZOMBIE_SHEET,
    walkAnim: 'zombie_walk',
    knockbackResist: 1.0,
  },
  skeleton: {
    hp: 32,
    speed: 142,
    damage: 10,
    radius: 13,
    texture: ASSET_KEYS.SKELETON_SHEET,
    walkAnim: 'skeleton_walk',
    knockbackResist: 1.25,
  },
  brute: {
    hp: 155,
    speed: 72,
    damage: 24,
    radius: 20,
    texture: ASSET_KEYS.BRUTE_SHEET,
    walkAnim: 'brute_walk',
    knockbackResist: 0.45,
  },
};

const EMERGE_DURATION_MS = 900;
const ATTACK_COOLDOWN_MS = 750;

export class Enemy extends Phaser.Physics.Arcade.Sprite {
  public readonly enemyType: EnemyType;
  public hp: number;
  public readonly maxHp: number;
  public readonly moveSpeed: number;
  public readonly contactDamage: number;
  public readonly bodyRadius: number;
  public state: EnemyState = 'emerging';

  private readonly walkAnimKey: string;
  private readonly knockbackResist: number;
  private readonly wobblePhase: number;
  private readonly wobbleFreq: number;

  private emergeElapsed = 0;
  private knockVx = 0;
  private knockVy = 0;
  private nextAttackTime = 0;
  private mound?: Phaser.GameObjects.Sprite;
  private hitFlashTimer?: Phaser.Time.TimerEvent;

  constructor(scene: Phaser.Scene, x: number, y: number, enemyType: EnemyType) {
    const stats = ENEMY_STATS[enemyType];
    super(scene, x, y, stats.texture, 0);

    this.enemyType = enemyType;
    this.hp = stats.hp;
    this.maxHp = stats.hp;
    this.moveSpeed = stats.speed;
    this.contactDamage = stats.damage;
    this.bodyRadius = stats.radius;
    this.walkAnimKey = stats.walkAnim;
    this.knockbackResist = stats.knockbackResist;
    this.wobblePhase = Phaser.Math.FloatBetween(0, Math.PI * 2);
    this.wobbleFreq = Phaser.Math.FloatBetween(1.8, 3.1);

    scene.add.existing(this);
    scene.physics.add.existing(this);

    this.setDepth(DEPTH.ENEMY);
    this.setCollideWorldBounds(true);

    const body = this.body as Phaser.Physics.Arcade.Body;
    const offsetX = Math.max(0, (this.width - stats.radius * 2) * 0.5);
    const offsetY = Math.max(0, (this.height - stats.radius * 2) * 0.5);
    body.setCircle(stats.radius, offsetX, offsetY);

    // Begin Ground Emergence State Machine
    this.setScale(0.25);
    this.setAlpha(0.35);
    this.setVelocity(0, 0);

    this.mound = scene.add.sprite(x, y + 4, ASSET_KEYS.EMERGE_MOUND, 0);
    this.mound.setDepth(DEPTH.EMERGE_MOUND);
    this.mound.setScale(enemyType === 'brute' ? 1.25 : 1.0);
  }

  public updateEnemy(
    dtMs: number,
    playerX: number,
    playerY: number,
    neighbors?: readonly Enemy[]
  ): void {
    if (!this.active || this.state === 'dead') {
      return;
    }

    if (this.state === 'emerging') {
      this.emergeElapsed += dtMs;
      const t = Phaser.Math.Clamp(this.emergeElapsed / EMERGE_DURATION_MS, 0, 1);
      const eased = 1 - Math.pow(1 - t, 3);

      const scale = Phaser.Math.Linear(0.25, 1.0, eased);
      const alpha = Phaser.Math.Linear(0.35, 1.0, eased);
      this.setScale(scale);
      this.setAlpha(alpha);
      this.setVelocity(0, 0);

      if (this.mound && this.mound.active) {
        const frameIdx = Math.min(3, Math.floor(t * 4));
        this.mound.setFrame(frameIdx);
      }

      if (t >= 1) {
        this.finishEmerging();
      }
      return;
    }

    // Chasing state
    const dtSec = dtMs / 1000;
    const dx = playerX - this.x;
    const dy = playerY - this.y;
    const dist = Math.hypot(dx, dy) || 1;

    let dirX = dx / dist;
    let dirY = dy / dist;

    // Slight organic weaving when not right on top of the player
    if (dist > 48) {
      const perpX = -dirY;
      const perpY = dirX;
      const sway = Math.sin(this.scene.time.now * 0.001 * this.wobbleFreq + this.wobblePhase) * 0.22;
      dirX += perpX * sway;
      dirY += perpY * sway;
    }

    // Soft separation from nearby enemies so hordes surround instead of stacking
    if (neighbors && neighbors.length > 1) {
      let sepX = 0;
      let sepY = 0;
      const desiredSep = this.bodyRadius * 2.25;
      const desiredSepSq = desiredSep * desiredSep;

      for (let i = 0; i < neighbors.length; i++) {
        const other = neighbors[i];
        if (other === this || !other.active || other.state !== 'chasing') {
          continue;
        }
        const ox = this.x - other.x;
        const oy = this.y - other.y;
        const dSq = ox * ox + oy * oy;
        if (dSq > 0.01 && dSq < desiredSepSq) {
          const d = Math.sqrt(dSq);
          const push = (desiredSep - d) / desiredSep;
          sepX += (ox / d) * push;
          sepY += (oy / d) * push;
        }
      }

      dirX += sepX * 0.9;
      dirY += sepY * 0.9;
    }

    const dirLen = Math.hypot(dirX, dirY) || 1;
    dirX /= dirLen;
    dirY /= dirLen;

    // Smooth knockback decay (~160ms punchy recovery)
    const knockDecay = Math.exp(-dtSec * 15);
    this.knockVx *= knockDecay;
    this.knockVy *= knockDecay;
    if (Math.hypot(this.knockVx, this.knockVy) < 5) {
      this.knockVx = 0;
      this.knockVy = 0;
    }

    const vx = dirX * this.moveSpeed + this.knockVx;
    const vy = dirY * this.moveSpeed + this.knockVy;
    this.setVelocity(vx, vy);

    // Rotate smoothly toward movement / player direction
    const targetAngle = Math.atan2(dirY, dirX);
    this.setRotation(Phaser.Math.Angle.RotateTo(this.rotation, targetAngle, dtSec * 8.5));
  }

  public takeDamage(amount: number, knockX: number, knockY: number): boolean {
    if (this.state !== 'chasing' || !this.active) {
      return false;
    }

    this.hp -= amount;
    this.knockVx = knockX * this.knockbackResist;
    this.knockVy = knockY * this.knockbackResist;

    // Brief white flash for 80ms
    this.hitFlashTimer?.remove(false);
    this.setTintFill(0xffffff);
    this.hitFlashTimer = this.scene.time.delayedCall(80, () => {
      if (this.active && this.state !== 'dead') {
        this.clearTint();
      }
    });

    if (this.hp <= 0) {
      this.hp = 0;
      this.state = 'dead';
      this.clearMound(true);
      return true;
    }

    return false;
  }

  public canAttack(now: number): boolean {
    return this.active && this.state === 'chasing' && now >= this.nextAttackTime;
  }

  public markAttacked(now: number): void {
    this.nextAttackTime = now + ATTACK_COOLDOWN_MS;
  }

  private finishEmerging(): void {
    this.state = 'chasing';
    this.setScale(1);
    this.setAlpha(1);

    if (this.scene.anims.exists(this.walkAnimKey)) {
      this.play(this.walkAnimKey, true);
    }

    this.clearMound(false);
  }

  private clearMound(immediate: boolean): void {
    const mound = this.mound;
    this.mound = undefined;
    if (!mound || !mound.active) {
      return;
    }

    if (immediate) {
      mound.destroy();
      return;
    }

    this.scene.tweens.add({
      targets: mound,
      alpha: 0,
      duration: 500,
      ease: 'Quad.Out',
      onComplete: () => {
        if (mound.active) {
          mound.destroy();
        }
      },
    });
  }

  public override destroy(fromScene?: boolean): void {
    this.hitFlashTimer?.remove(false);
    this.clearMound(true);
    super.destroy(fromScene);
  }
}
