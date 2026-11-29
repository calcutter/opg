import { CONFIG } from '../config';
import { AudioManager } from '../audio/AudioManager';
import { ParticleSystem } from '../systems/ParticleSystem';
import { Player } from './Player';

export type EnemyType = 'zombie' | 'skeleton' | 'brute';

export class Enemy {
  public scene: Phaser.Scene;
  public type: EnemyType;
  public sprite: Phaser.Physics.Arcade.Sprite;
  public hp: number;
  public maxHp: number;
  public speed: number;
  public damage: number;
  public isAlive: boolean = true;
  public isEmerging: boolean = true;

  private lastAttackTime: number = 0;
  private attackCooldown: number = 800;
  private knockbackVx: number = 0;
  private knockbackVy: number = 0;

  constructor(scene: Phaser.Scene, x: number, y: number, type: EnemyType, particles: ParticleSystem) {
    this.scene = scene;
    this.type = type;

    const cfg = (type === 'zombie') ? CONFIG.ENEMIES.ZOMBIE :
                (type === 'skeleton') ? CONFIG.ENEMIES.SKELETON : CONFIG.ENEMIES.BRUTE;

    this.hp = cfg.HP;
    this.maxHp = cfg.HP;
    this.speed = cfg.SPEED;
    this.damage = cfg.DAMAGE;
    this.attackCooldown = cfg.ATTACK_COOLDOWN;

    // Create enemy sprite
    this.sprite = this.scene.physics.add.sprite(x, y, type);
    this.sprite.setDepth(14);
    this.sprite.setData('enemyInstance', this);

    const hitRadius = (type === 'brute') ? 30 : 20;
    this.sprite.setCircle(hitRadius, (this.sprite.width / 2) - hitRadius, (this.sprite.height / 2) - hitRadius);

    // Emergence sequence out of the ground
    this.startEmergence(x, y, particles);
  }

  private startEmergence(x: number, y: number, particles: ParticleSystem) {
    this.isEmerging = true;
    this.sprite.setScale(0.1);
    this.sprite.setAlpha(0.3);

    // Dirt fissure mark on ground
    const dirtMark = this.scene.add.sprite(x, y, 'dirt_emerge').setDepth(2);
    dirtMark.setScale(0.7);

    // Check distance to player for emergence sound
    const gameScene = this.scene as any;
    if (gameScene.player) {
      const dist = Phaser.Math.Distance.Between(x, y, gameScene.player.sprite.x, gameScene.player.sprite.y);
      if (dist < 800) {
        AudioManager.getInstance().playSfx('emerge', 0.6 * (1.0 - dist / 800));
      }
    }

    particles.emitDirt(x, y, 14);

    // Rise out of the earth
    this.scene.tweens.add({
      targets: this.sprite,
      scaleX: (this.type === 'brute') ? 1.1 : 1.0,
      scaleY: (this.type === 'brute') ? 1.1 : 1.0,
      alpha: 1.0,
      duration: 650,
      ease: 'Back.easeOut',
      onComplete: () => {
        this.isEmerging = false;
        // Fade out dirt fissure after 2 seconds
        this.scene.tweens.add({
          targets: dirtMark,
          alpha: 0,
          duration: 2000,
          onComplete: () => dirtMark.destroy(),
        });
      }
    });
  }

  public update(player: Player, time: number) {
    if (!this.isAlive || this.isEmerging) {
      this.sprite.setVelocity(0, 0);
      return;
    }

    // Apply any decaying knockback
    if (Math.abs(this.knockbackVx) > 5 || Math.abs(this.knockbackVy) > 5) {
      this.sprite.setVelocity(this.knockbackVx, this.knockbackVy);
      this.knockbackVx *= 0.85;
      this.knockbackVy *= 0.85;
      return;
    }

    // Track player
    const px = player.sprite.x;
    const py = player.sprite.y;
    const angle = Phaser.Math.Angle.Between(this.sprite.x, this.sprite.y, px, py);
    this.sprite.setRotation(angle);

    const dist = Phaser.Math.Distance.Between(this.sprite.x, this.sprite.y, px, py);

    // Attack range
    const attackDist = (this.type === 'brute') ? 50 : 36;
    if (dist <= attackDist) {
      this.sprite.setVelocity(0, 0);
      if (time - this.lastAttackTime > this.attackCooldown) {
        this.lastAttackTime = time;
        player.takeDamage(this.damage);
        // Attack lunge tween
        this.scene.tweens.add({
          targets: this.sprite,
          x: this.sprite.x + Math.cos(angle) * 12,
          y: this.sprite.y + Math.sin(angle) * 12,
          duration: 90,
          yoyo: true,
        });
      }
    } else {
      // Move towards player
      let spd = this.speed;
      // Slight wandering variation for natural horde movement
      const wobble = Math.sin(time * 0.006 + this.sprite.x * 0.05) * 0.25;
      const finalAngle = angle + wobble;
      this.sprite.setVelocity(Math.cos(finalAngle) * spd, Math.sin(finalAngle) * spd);
    }
  }

  public takeDamage(amount: number, particles: ParticleSystem, hitAngle?: number, knockback?: number) {
    if (!this.isAlive || this.isEmerging) return;

    this.hp -= amount;
    particles.showDamageText(this.sprite.x, this.sprite.y, amount);

    // Emit hit particles and play hurt sound
    if (this.type === 'skeleton') {
      particles.emitBone(this.sprite.x, this.sprite.y, 6);
    } else {
      particles.emitBlood(this.sprite.x, this.sprite.y, 6);
      AudioManager.getInstance().playSfx('zombie_hurt', 0.6);
    }

    // Knockback
    if (hitAngle !== undefined && knockback) {
      this.knockbackVx = Math.cos(hitAngle) * knockback;
      this.knockbackVy = Math.sin(hitAngle) * knockback;
    }

    // Hit flash
    this.sprite.setTint(0xff6666);
    this.scene.time.delayedCall(70, () => {
      if (this.sprite && this.sprite.active) this.sprite.clearTint();
    });

    if (this.hp <= 0) {
      this.die(particles);
    }
  }

  public die(particles: ParticleSystem) {
    if (!this.isAlive) return;
    this.isAlive = false;

    // Death sound & particles
    if (this.type === 'skeleton') {
      AudioManager.getInstance().playSfx('skeleton_die', 0.8);
      particles.emitBone(this.sprite.x, this.sprite.y, 16);
    } else {
      AudioManager.getInstance().playSfx('zombie_die', 0.8);
      particles.emitBlood(this.sprite.x, this.sprite.y, 16);
    }

    // Brute drops guaranteed pickup on death!
    if (this.type === 'brute') {
      const dropType = Math.random() < 0.5 ? 'health' : 'ammo';
      const gameScene = this.scene as any;
      if (gameScene.spawnPickup) {
        gameScene.spawnPickup(this.sprite.x, this.sprite.y, dropType);
      }
    }

    // Death animation
    this.scene.tweens.add({
      targets: this.sprite,
      alpha: 0,
      scaleX: 0.3,
      scaleY: 0.3,
      duration: 250,
      onComplete: () => {
        this.sprite.destroy();
      }
    });

    const gameScene = this.scene as any;
    if (gameScene.onEnemyKilled) {
      gameScene.onEnemyKilled(this);
    }
  }
}
