import Phaser from 'phaser';
import {
  PLAYER_SPEED, PLAYER_MAX_HEALTH, PLAYER_INVULN_MS
} from '../constants.js';
import { Shovel } from '../weapons/Shovel.js';
import { Handgun } from '../weapons/Handgun.js';
import { Shotgun } from '../weapons/Shotgun.js';

export class Player {
  constructor(scene, x, y) {
    this.scene = scene;
    this.sprite = scene.physics.add.sprite(x, y, 'player');
    this.sprite.setDepth(20);
    this.sprite.setCircle(12, 4, 4);
    this.sprite.setCollideWorldBounds(false);

    this.health = PLAYER_MAX_HEALTH;
    this.maxHealth = PLAYER_MAX_HEALTH;
    this.alive = true;
    this.invulnUntil = 0;
    this.hasFlashlight = false;

    this.weapons = [new Shovel(scene)];
    this.currentWeaponIndex = 0;
    this.aimAngle = 0;

    this.weaponSprite = scene.add.image(x, y, 'shovel');
    this.weaponSprite.setDepth(21);
    this.weaponSprite.setOrigin(0.5, 1);
  }

  get weapon() {
    return this.weapons[this.currentWeaponIndex];
  }

  addWeapon(WeaponClass) {
    for (let i = 0; i < this.weapons.length; i++) {
      if (this.weapons[i] instanceof WeaponClass) {
        this.weapons[i].ammo = this.weapons[i].maxAmmo;
        return;
      }
    }
    this.weapons.push(new WeaponClass(this.scene));
    this.currentWeaponIndex = this.weapons.length - 1;
    this.updateWeaponSprite();
  }

  switchWeapon(index) {
    if (index >= 0 && index < this.weapons.length) {
      this.currentWeaponIndex = index;
      this.updateWeaponSprite();
    }
  }

  cycleWeapon() {
    this.currentWeaponIndex = (this.currentWeaponIndex + 1) % this.weapons.length;
    this.updateWeaponSprite();
  }

  updateWeaponSprite() {
    const w = this.weapon;
    if (w instanceof Shovel) this.weaponSprite.setTexture('shovel');
    else if (w instanceof Handgun) this.weaponSprite.setTexture('handgun');
    else if (w instanceof Shotgun) this.weaponSprite.setTexture('shotgun');
  }

  update(input, time) {
    if (!this.alive) return;

    const speed = PLAYER_SPEED;
    this.sprite.setVelocity(input.moveX * speed, input.moveY * speed);

    if (!input.isMobile) {
      this.aimAngle = Phaser.Math.Angle.Between(
        this.sprite.x, this.sprite.y, input.aimX, input.aimY
      );
    } else {
      if (input.rightStick.active) {
        this.aimAngle = input.aimAngle;
      }
    }

    this.sprite.setRotation(this.aimAngle + Math.PI / 2);

    this.weaponSprite.setPosition(
      this.sprite.x + Math.cos(this.aimAngle) * 16,
      this.sprite.y + Math.sin(this.aimAngle) * 16
    );
    this.weaponSprite.setRotation(this.aimAngle + Math.PI / 2);

    const ws = input.getWeaponSwitch();
    if (ws >= 0) this.switchWeapon(ws);

    if (this.weapon.ammo <= 0 && !(this.weapon instanceof Shovel)) {
      this.switchWeapon(0);
    }
  }

  fire(time, enemies) {
    if (!this.alive || !this.weapon.canFire(time)) return;

    const x = this.sprite.x;
    const y = this.sprite.y;

    if (this.weapon instanceof Shovel) {
      const hits = this.weapon.fire(x, y, this.aimAngle, time, enemies);
      hits.forEach(enemy => {
        enemy.takeDamage(this.weapon.getDamage());
        this.scene.particleManager.bloodSplat(enemy.x, enemy.y);
      });
    } else {
      this.weapon.fire(x, y, this.aimAngle, time);
    }
  }

  takeDamage(amount, time) {
    if (!this.alive || time < this.invulnUntil) return;

    this.health -= amount;
    this.invulnUntil = time + PLAYER_INVULN_MS;
    this.scene.audioManager.play('playerHit');
    this.scene.particleManager.bloodSplat(this.sprite.x, this.sprite.y);

    this.sprite.setTexture('player_hit');
    this.scene.time.delayedCall(150, () => {
      if (this.sprite.active) this.sprite.setTexture('player');
    });

    if (this.health <= 0) {
      this.health = 0;
      this.alive = false;
      this.sprite.setVelocity(0, 0);
    }
  }

  heal(amount) {
    this.health = Math.min(this.maxHealth, this.health + amount);
  }

  destroy() {
    this.sprite.destroy();
    this.weaponSprite.destroy();
  }
}
