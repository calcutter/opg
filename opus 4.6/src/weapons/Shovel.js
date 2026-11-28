import { SHOVEL_DAMAGE, SHOVEL_RANGE, SHOVEL_COOLDOWN, SHOVEL_ARC } from '../constants.js';

export class Shovel {
  constructor(scene) {
    this.scene = scene;
    this.name = 'Shovel';
    this.ammo = Infinity;
    this.maxAmmo = Infinity;
    this.lastFired = 0;
    this.swingSprite = null;
  }

  canFire(time) {
    return time - this.lastFired >= SHOVEL_COOLDOWN;
  }

  fire(x, y, angle, time, enemies) {
    this.lastFired = time;
    this.scene.audioManager.play('shovel');

    const hits = [];
    enemies.getChildren().forEach(enemy => {
      if (!enemy.active) return;
      const dx = enemy.x - x;
      const dy = enemy.y - y;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist > SHOVEL_RANGE) return;

      const enemyAngle = Math.atan2(dy, dx);
      let angleDiff = enemyAngle - angle;
      while (angleDiff > Math.PI) angleDiff -= Math.PI * 2;
      while (angleDiff < -Math.PI) angleDiff += Math.PI * 2;

      if (Math.abs(angleDiff) <= SHOVEL_ARC / 2) {
        hits.push(enemy);
      }
    });

    this.showSwing(x, y, angle);
    return hits;
  }

  showSwing(x, y, angle) {
    if (this.swingSprite) this.swingSprite.destroy();

    const gfx = this.scene.add.graphics();
    gfx.lineStyle(3, 0xaaaaaa, 0.8);
    gfx.beginPath();
    gfx.arc(0, 0, SHOVEL_RANGE, angle - SHOVEL_ARC / 2, angle + SHOVEL_ARC / 2);
    gfx.strokePath();
    gfx.setPosition(x, y);
    gfx.setDepth(25);

    this.scene.tweens.add({
      targets: gfx,
      alpha: 0,
      duration: 200,
      onComplete: () => gfx.destroy(),
    });
  }

  getDamage() {
    return SHOVEL_DAMAGE;
  }
}
