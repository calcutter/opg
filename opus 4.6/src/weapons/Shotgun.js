import {
  SHOTGUN_DAMAGE, SHOTGUN_FIRE_RATE, SHOTGUN_BULLET_SPEED,
  SHOTGUN_PELLETS, SHOTGUN_SPREAD, SHOTGUN_AMMO
} from '../constants.js';

export class Shotgun {
  constructor(scene) {
    this.scene = scene;
    this.name = 'Shotgun';
    this.ammo = SHOTGUN_AMMO;
    this.maxAmmo = SHOTGUN_AMMO;
    this.lastFired = 0;
  }

  canFire(time) {
    return this.ammo > 0 && time - this.lastFired >= SHOTGUN_FIRE_RATE;
  }

  fire(x, y, angle, time) {
    if (this.ammo <= 0) {
      this.scene.audioManager.play('empty');
      return [];
    }
    this.ammo--;
    this.lastFired = time;
    this.scene.audioManager.play('shotgun');

    for (let i = 0; i < SHOTGUN_PELLETS; i++) {
      const spread = (Math.random() - 0.5) * SHOTGUN_SPREAD * 2;
      const pelletAngle = angle + spread;

      const pellet = this.scene.bullets.get(x, y, 'pellet');
      if (pellet) {
        pellet.setActive(true).setVisible(true);
        pellet.setDepth(25);
        pellet.damage = SHOTGUN_DAMAGE;
        pellet.body.setCircle(1.5);
        const speed = SHOTGUN_BULLET_SPEED * (0.8 + Math.random() * 0.4);
        this.scene.physics.velocityFromRotation(pelletAngle, speed, pellet.body.velocity);
        pellet.lifespan = 500;
        pellet.born = time;
      }
    }

    const fx = x + Math.cos(angle) * 16;
    const fy = y + Math.sin(angle) * 16;
    this.scene.particleManager.muzzleFlash(fx, fy);
    this.scene.particleManager.muzzleFlash(fx, fy);
    return [];
  }

  getDamage() {
    return SHOTGUN_DAMAGE;
  }
}
