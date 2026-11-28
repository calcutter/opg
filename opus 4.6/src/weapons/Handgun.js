import { HANDGUN_DAMAGE, HANDGUN_FIRE_RATE, HANDGUN_BULLET_SPEED, HANDGUN_AMMO } from '../constants.js';

export class Handgun {
  constructor(scene) {
    this.scene = scene;
    this.name = 'Handgun';
    this.ammo = HANDGUN_AMMO;
    this.maxAmmo = HANDGUN_AMMO;
    this.lastFired = 0;
  }

  canFire(time) {
    return this.ammo > 0 && time - this.lastFired >= HANDGUN_FIRE_RATE;
  }

  fire(x, y, angle, time) {
    if (this.ammo <= 0) {
      this.scene.audioManager.play('empty');
      return [];
    }
    this.ammo--;
    this.lastFired = time;
    this.scene.audioManager.play('gunshot');

    const bullet = this.scene.bullets.get(x, y, 'bullet');
    if (bullet) {
      bullet.setActive(true).setVisible(true);
      bullet.setDepth(25);
      bullet.damage = HANDGUN_DAMAGE;
      bullet.body.setCircle(2);
      this.scene.physics.velocityFromRotation(
        angle, HANDGUN_BULLET_SPEED, bullet.body.velocity
      );
      bullet.lifespan = 1500;
      bullet.born = time;
    }

    this.scene.particleManager.muzzleFlash(x + Math.cos(angle) * 16, y + Math.sin(angle) * 16);
    return [];
  }

  getDamage() {
    return HANDGUN_DAMAGE;
  }
}
