import Phaser from 'phaser';
import { ENEMY_SPEED, ENEMY_FAST_SPEED, ENEMY_HEALTH, ENEMY_DAMAGE } from '../constants.js';

export class Enemy extends Phaser.Physics.Arcade.Sprite {
  constructor(scene, x, y) {
    const type = Math.random() < 0.5 ? 'zombie' : 'skeleton';
    super(scene, x, y, type);
    this.scene = scene;
    this.enemyType = type;
    this.health = ENEMY_HEALTH;
    this.damage = ENEMY_DAMAGE;
    this.speed = type === 'skeleton' ? ENEMY_FAST_SPEED : ENEMY_SPEED;
    this.spawning = true;
    this.spawnTimer = 0;
  }

  spawn(time) {
    this.spawning = true;
    this.spawnTimer = time + 1000;
    this.setAlpha(0);
    this.setDepth(15);
    this.body.enable = false;

    const spawnFx = this.scene.add.image(this.x, this.y, 'enemy_spawn');
    spawnFx.setDepth(5);
    spawnFx.setAlpha(0.8);

    this.scene.tweens.add({
      targets: this,
      alpha: 1,
      duration: 1000,
      ease: 'Power2',
    });

    this.scene.tweens.add({
      targets: spawnFx,
      alpha: 0,
      scaleX: 1.5,
      scaleY: 1.5,
      duration: 1000,
      onComplete: () => spawnFx.destroy(),
    });

    this.scene.audioManager.play('spawn');
  }

  update(time, playerX, playerY) {
    if (this.spawning) {
      if (time >= this.spawnTimer) {
        this.spawning = false;
        this.body.enable = true;
      } else {
        return;
      }
    }

    const angle = Phaser.Math.Angle.Between(this.x, this.y, playerX, playerY);
    this.setVelocity(
      Math.cos(angle) * this.speed,
      Math.sin(angle) * this.speed
    );
    this.setRotation(angle + Math.PI / 2);
  }

  takeDamage(amount) {
    this.health -= amount;
    this.scene.audioManager.play('enemyHit');

    this.setTint(0xff4444);
    this.scene.time.delayedCall(100, () => {
      if (this.active) this.clearTint();
    });

    if (this.health <= 0) {
      this.die();
    }
  }

  die() {
    this.scene.audioManager.play('enemyDeath');
    this.scene.particleManager.enemyDeath(this.x, this.y);
    this.scene.events.emit('enemyKilled', this);
    this.destroy();
  }
}
