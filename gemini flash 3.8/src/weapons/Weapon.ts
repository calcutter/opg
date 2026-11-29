import { CONFIG } from '../config';
import { AudioManager } from '../audio/AudioManager';
import { ParticleSystem } from '../systems/ParticleSystem';
import { Enemy } from '../entities/Enemy';
import { Crate } from '../entities/Crate';

export type WeaponType = 'shovel' | 'handgun' | 'shotgun';

export class WeaponSystem {
  private scene: Phaser.Scene;
  private particles: ParticleSystem;
  public currentWeapon: WeaponType = 'shovel';
  
  public handgunAmmo: number = 0;
  public shotgunAmmo: number = 0;
  public hasHandgun: boolean = false;
  public hasShotgun: boolean = false;

  private lastFireTime: number = 0;
  public bulletsGroup!: Phaser.Physics.Arcade.Group;

  constructor(scene: Phaser.Scene, particles: ParticleSystem) {
    this.scene = scene;
    this.particles = particles;
    this.createBullets();
  }

  private createBullets() {
    this.bulletsGroup = this.scene.physics.add.group({
      defaultKey: 'bullet',
      maxSize: 100,
    });
  }

  public unlockWeapon(type: WeaponType, ammo: number) {
    if (type === 'handgun') {
      this.hasHandgun = true;
      this.handgunAmmo = Math.min(CONFIG.WEAPONS.HANDGUN.MAX_AMMO, this.handgunAmmo + ammo);
      this.currentWeapon = 'handgun';
    } else if (type === 'shotgun') {
      this.hasShotgun = true;
      this.shotgunAmmo = Math.min(CONFIG.WEAPONS.SHOTGUN.MAX_AMMO, this.shotgunAmmo + ammo);
      this.currentWeapon = 'shotgun';
    }
  }

  public addAmmo(type: WeaponType, amount: number) {
    if (type === 'handgun') {
      this.handgunAmmo = Math.min(CONFIG.WEAPONS.HANDGUN.MAX_AMMO, this.handgunAmmo + amount);
    } else if (type === 'shotgun') {
      this.shotgunAmmo = Math.min(CONFIG.WEAPONS.SHOTGUN.MAX_AMMO, this.shotgunAmmo + amount);
    }
  }

  public selectWeapon(type: WeaponType) {
    if (type === 'handgun' && !this.hasHandgun) return;
    if (type === 'shotgun' && !this.hasShotgun) return;
    this.currentWeapon = type;
    AudioManager.getInstance().playSfx('ui_hover', 0.6);
  }

  public nextWeapon() {
    const list: WeaponType[] = ['shovel'];
    if (this.hasHandgun) list.push('handgun');
    if (this.hasShotgun) list.push('shotgun');
    const idx = list.indexOf(this.currentWeapon);
    const nextIdx = (idx + 1) % list.length;
    this.selectWeapon(list[nextIdx]);
  }

  public prevWeapon() {
    const list: WeaponType[] = ['shovel'];
    if (this.hasHandgun) list.push('handgun');
    if (this.hasShotgun) list.push('shotgun');
    const idx = list.indexOf(this.currentWeapon);
    const prevIdx = (idx - 1 + list.length) % list.length;
    this.selectWeapon(list[prevIdx]);
  }

  public attack(playerX: number, playerY: number, aimAngle: number, enemies: Enemy[], crates: Crate[]) {
    const now = this.scene.time.now;

    if (this.currentWeapon === 'shovel') {
      if (now - this.lastFireTime < CONFIG.WEAPONS.SHOVEL.COOLDOWN) return;
      this.lastFireTime = now;
      this.swingShovel(playerX, playerY, aimAngle, enemies, crates);
    } else if (this.currentWeapon === 'handgun') {
      if (now - this.lastFireTime < CONFIG.WEAPONS.HANDGUN.COOLDOWN) return;
      if (this.handgunAmmo <= 0) {
        AudioManager.getInstance().playSfx('dry_fire', 0.8);
        return;
      }
      this.lastFireTime = now;
      this.handgunAmmo--;
      this.fireHandgun(playerX, playerY, aimAngle);
    } else if (this.currentWeapon === 'shotgun') {
      if (now - this.lastFireTime < CONFIG.WEAPONS.SHOTGUN.COOLDOWN) return;
      if (this.shotgunAmmo <= 0) {
        AudioManager.getInstance().playSfx('dry_fire', 0.8);
        return;
      }
      this.lastFireTime = now;
      this.shotgunAmmo--;
      this.fireShotgun(playerX, playerY, aimAngle);
    }
  }

  private swingShovel(px: number, py: number, aimAngle: number, enemies: Enemy[], crates: Crate[]) {
    AudioManager.getInstance().playSfx('shovel_swing', 0.8);

    // Visual Slash Effect
    const slashDist = 45;
    const slashX = px + Math.cos(aimAngle) * slashDist;
    const slashY = py + Math.sin(aimAngle) * slashDist;

    const slashSprite = this.scene.add.sprite(slashX, slashY, 'slash')
      .setRotation(aimAngle)
      .setScale(0.8)
      .setDepth(20)
      .setAlpha(0.9);

    this.scene.tweens.add({
      targets: slashSprite,
      scaleX: 1.25,
      scaleY: 1.25,
      alpha: 0,
      duration: 160,
      onComplete: () => slashSprite.destroy(),
    });

    const cfg = CONFIG.WEAPONS.SHOVEL;
    let hitSomething = false;

    // Check hit on enemies in arc
    for (const enemy of enemies) {
      if (!enemy.isAlive || enemy.isEmerging) continue;
      const dist = Phaser.Math.Distance.Between(px, py, enemy.sprite.x, enemy.sprite.y);
      if (dist <= cfg.RANGE) {
        const angleToEnemy = Phaser.Math.Angle.Between(px, py, enemy.sprite.x, enemy.sprite.y);
        const angleDiff = Phaser.Math.Angle.Wrap(angleToEnemy - aimAngle);
        if (Math.abs(Phaser.Math.RadToDeg(angleDiff)) <= cfg.ARC / 2) {
          hitSomething = true;
          enemy.takeDamage(cfg.DAMAGE, this.particles, aimAngle, cfg.KNOCKBACK);
        }
      }
    }

    // Check hit on crates
    for (const crate of crates) {
      if (crate.isBroken) continue;
      const dist = Phaser.Math.Distance.Between(px, py, crate.sprite.x, crate.sprite.y);
      if (dist <= cfg.RANGE + 10) {
        const angleToCrate = Phaser.Math.Angle.Between(px, py, crate.sprite.x, crate.sprite.y);
        const angleDiff = Phaser.Math.Angle.Wrap(angleToCrate - aimAngle);
        if (Math.abs(Phaser.Math.RadToDeg(angleDiff)) <= cfg.ARC / 2 + 10) {
          hitSomething = true;
          crate.takeDamage(cfg.DAMAGE, this.particles);
        }
      }
    }

    if (hitSomething) {
      AudioManager.getInstance().playSfx('shovel_hit', 0.85);
      this.scene.cameras.main.shake(80, 0.003);
    }
  }

  private fireHandgun(px: number, py: number, aimAngle: number) {
    AudioManager.getInstance().playSfx('handgun_shot', 0.85);

    // Muzzle position
    const muzzleOffset = 32;
    const mx = px + Math.cos(aimAngle) * muzzleOffset;
    const my = py + Math.sin(aimAngle) * muzzleOffset;

    // Muzzle Flash
    const flash = this.scene.add.sprite(mx, my, 'muzzle_flash')
      .setRotation(aimAngle)
      .setScale(0.8)
      .setDepth(21);
    this.scene.tweens.add({
      targets: flash,
      alpha: 0,
      scale: 1.1,
      duration: 60,
      onComplete: () => flash.destroy(),
    });

    this.particles.emitSmoke(mx, my, 2);

    // Slight accuracy spread
    const spreadRad = Phaser.Math.DegToRad(CONFIG.WEAPONS.HANDGUN.SPREAD);
    const finalAngle = aimAngle + (Math.random() * spreadRad - spreadRad / 2);

    // Create bullet projectile
    const bullet = this.scene.physics.add.sprite(mx, my, 'bullet');
    bullet.setRotation(finalAngle);
    bullet.setDepth(18);
    bullet.setData('damage', CONFIG.WEAPONS.HANDGUN.DAMAGE);
    bullet.setData('knockback', CONFIG.WEAPONS.HANDGUN.KNOCKBACK);
    bullet.setData('isBullet', true);

    const speed = CONFIG.WEAPONS.HANDGUN.SPEED;
    bullet.setVelocity(Math.cos(finalAngle) * speed, Math.sin(finalAngle) * speed);

    // Auto destroy bullet after 1.5s
    this.scene.time.delayedCall(1500, () => {
      if (bullet.active) bullet.destroy();
    });

    this.bulletsGroup.add(bullet);
    this.scene.cameras.main.shake(60, 0.002);
  }

  private fireShotgun(px: number, py: number, aimAngle: number) {
    AudioManager.getInstance().playSfx('shotgun_shot', 0.95);

    const muzzleOffset = 36;
    const mx = px + Math.cos(aimAngle) * muzzleOffset;
    const my = py + Math.sin(aimAngle) * muzzleOffset;

    // Heavy Muzzle Flash
    const flash = this.scene.add.sprite(mx, my, 'muzzle_flash')
      .setRotation(aimAngle)
      .setScale(1.4)
      .setDepth(21);
    this.scene.tweens.add({
      targets: flash,
      alpha: 0,
      scale: 1.8,
      duration: 90,
      onComplete: () => flash.destroy(),
    });

    this.particles.emitSmoke(mx, my, 5);

    const cfg = CONFIG.WEAPONS.SHOTGUN;
    const totalSpread = Phaser.Math.DegToRad(cfg.SPREAD);
    const step = totalSpread / (cfg.PELLETS - 1);

    for (let i = 0; i < cfg.PELLETS; i++) {
      const pelletAngle = aimAngle - (totalSpread / 2) + (i * step) + (Math.random() * 0.04 - 0.02);
      const pellet = this.scene.physics.add.sprite(mx, my, 'pellet');
      pellet.setRotation(pelletAngle);
      pellet.setDepth(18);
      pellet.setData('damage', cfg.DAMAGE);
      pellet.setData('knockback', cfg.KNOCKBACK);
      pellet.setData('isBullet', true);

      const pelletSpeed = cfg.SPEED + (Math.random() * 80 - 40);
      pellet.setVelocity(Math.cos(pelletAngle) * pelletSpeed, Math.sin(pelletAngle) * pelletSpeed);

      // Pellets fade out after range
      this.scene.time.delayedCall(600, () => {
        if (pellet.active) pellet.destroy();
      });

      this.bulletsGroup.add(pellet);
    }

    // Heavy shotgun recoil camera shake
    this.scene.cameras.main.shake(140, 0.007);
  }
}
