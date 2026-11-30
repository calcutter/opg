import Phaser from 'phaser';
import { DEPTH, WORLD_W, WORLD_H } from '../config.js';

/**
 * Pooled projectile. Lives in an Arcade group created with
 * `{ classType: Bullet, maxSize: 300, runChildUpdate: true }` - the group's
 * runChildUpdate drives `update()` (Images are not on the scene update list, so
 * preUpdate would never be called; `preUpdate` is kept as an alias).
 */
export default class Bullet extends Phaser.Physics.Arcade.Image {
  constructor(scene, x, y, key = 'bullet') {
    super(scene, x, y, key);
    this.setDepth(DEPTH.BULLET);
    this.damage = 0;
    this.range = 0;
    this.knockback = 0;
    this.speed = 0;
    this.sx = 0;
    this.sy = 0;
    this.travelled = 0;
    this.pellet = false;
  }

  fire(x, y, angle, speed, damage, range, texture = 'bullet', knockback = 0) {
    this.setTexture(texture);
    this.enableBody(true, x, y, true, true);
    this.setActive(true).setVisible(true);
    this.setRotation(angle);
    this.setAlpha(1);
    this.setDepth(DEPTH.BULLET);
    this.damage = damage;
    this.range = range;
    this.knockback = knockback;
    this.speed = speed;
    this.sx = x;
    this.sy = y;
    this.travelled = 0;
    this.pellet = texture === 'pellet';
    // small square body centred on the sprite so rotation doesn't matter
    const s = this.pellet ? 6 : 8;
    this.body.setSize(s, s, true);
    this.scene.physics.velocityFromRotation(angle, speed, this.body.velocity);
    return this;
  }

  update() {
    if (!this.active) return;
    const dx = this.x - this.sx, dy = this.y - this.sy;
    this.travelled = Math.sqrt(dx * dx + dy * dy);
    if (this.travelled >= this.range) { this.kill(); return; }
    const layer = this.scene.bullets && this.scene.bullets.solidLayer;
    if (layer) {
      const t = layer.getTileAtWorldXY(this.x, this.y, true);
      if (t && t.collides) { this.scene.fx?.sparks(this.x, this.y, this.rotation); this.kill(); return; }
    }
    if (this.pellet) {
      // pellets fade out over the last stretch rather than vanishing
      const f = this.travelled / this.range;
      if (f > 0.7) this.setAlpha(1 - (f - 0.7) / 0.3);
    }
    const wb = this.scene.physics.world.bounds;
    if (this.x < wb.x - 20 || this.y < wb.y - 20 || this.x > wb.right + 20 || this.y > wb.bottom + 20) this.kill();
  }

  preUpdate(time, delta) { this.update(time, delta); }

  kill() {
    if (!this.active) return;
    this.disableBody(true, true);
    this.setActive(false).setVisible(false);
  }
}

export const BULLET_WORLD = { w: WORLD_W, h: WORLD_H };
