import { CONFIG } from '../config';
import { AudioManager } from '../audio/AudioManager';
import { ParticleSystem } from '../systems/ParticleSystem';
import { WeaponSystem, WeaponType } from '../weapons/Weapon';

export class Player {
  public scene: Phaser.Scene;
  public sprite: Phaser.Physics.Arcade.Sprite;
  public hp: number = CONFIG.PLAYER.MAX_HP;
  public maxHp: number = CONFIG.PLAYER.MAX_HP;
  public isAlive: boolean = true;
  
  public weapons: WeaponSystem;
  private particles: ParticleSystem;

  private heldWeaponSprite: Phaser.GameObjects.Sprite;
  public aimAngle: number = 0;
  private invulnerableUntil: number = 0;

  constructor(scene: Phaser.Scene, x: number, y: number, particles: ParticleSystem) {
    this.scene = scene;
    this.particles = particles;

    this.sprite = this.scene.physics.add.sprite(x, y, 'player');
    this.sprite.setCircle(22, 10, 10);
    this.sprite.setCollideWorldBounds(true);
    this.sprite.setDepth(15);

    // Attached weapon sprite
    this.heldWeaponSprite = this.scene.add.sprite(x, y, 'shovel')
      .setOrigin(0.2, 0.5)
      .setDepth(16);

    this.weapons = new WeaponSystem(scene, particles);
  }

  public update(moveX: number, moveY: number, aimAngle: number) {
    if (!this.isAlive) return;

    this.aimAngle = aimAngle;

    // Movement
    let vx = moveX;
    let vy = moveY;
    const len = Math.hypot(vx, vy);
    if (len > 1.0) {
      vx /= len;
      vy /= len;
    }

    const speed = CONFIG.PLAYER.SPEED;
    this.sprite.setVelocity(vx * speed, vy * speed);

    // Rotate player sprite towards aim direction
    this.sprite.setRotation(this.aimAngle);

    // Update held weapon graphic position and angle
    const handOffset = 18;
    const wx = this.sprite.x + Math.cos(this.aimAngle) * handOffset;
    const wy = this.sprite.y + Math.sin(this.aimAngle) * handOffset;
    
    this.heldWeaponSprite.setPosition(wx, wy);
    this.heldWeaponSprite.setRotation(this.aimAngle);

    // Update weapon sprite texture to reflect current weapon
    if (this.weapons.currentWeapon === 'shovel') {
      this.heldWeaponSprite.setTexture('shovel');
      this.heldWeaponSprite.setScale(0.8);
    } else if (this.weapons.currentWeapon === 'handgun') {
      this.heldWeaponSprite.setTexture('handgun');
      this.heldWeaponSprite.setScale(0.85);
    } else if (this.weapons.currentWeapon === 'shotgun') {
      this.heldWeaponSprite.setTexture('shotgun');
      this.heldWeaponSprite.setScale(0.9);
    }
  }

  public takeDamage(amount: number) {
    if (!this.isAlive) return;
    const now = this.scene.time.now;
    if (now < this.invulnerableUntil) return;

    this.hp = Math.max(0, this.hp - amount);
    this.invulnerableUntil = now + 600; // 600ms iframes

    AudioManager.getInstance().playSfx('player_hurt', 0.9);
    this.particles.emitBlood(this.sprite.x, this.sprite.y, 6);
    this.scene.cameras.main.shake(120, 0.006);

    // Flash red
    this.sprite.setTint(0xff3333);
    this.scene.tweens.add({
      targets: this.sprite,
      alpha: 0.3,
      duration: 100,
      yoyo: true,
      repeat: 3,
      onComplete: () => {
        this.sprite.clearTint();
        this.sprite.setAlpha(1.0);
      }
    });

    if (this.hp <= 0) {
      this.die();
    }
  }

  public heal(amount: number) {
    if (!this.isAlive) return;
    this.hp = Math.min(this.maxHp, this.hp + amount);
    this.particles.showDamageText(this.sprite.x, this.sprite.y, amount, true);
  }

  private die() {
    this.isAlive = false;
    this.sprite.setVelocity(0, 0);
    this.heldWeaponSprite.setVisible(false);
    AudioManager.getInstance().playSfx('player_die', 1.0);

    // Dramatic death animation
    this.scene.tweens.add({
      targets: this.sprite,
      angle: this.sprite.angle + 90,
      alpha: 0.4,
      scaleX: 0.8,
      scaleY: 0.8,
      duration: 800,
      ease: 'Power2',
    });

    const gameScene = this.scene as any;
    if (gameScene.onPlayerDeath) {
      gameScene.onPlayerDeath();
    }
  }
}
