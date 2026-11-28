import Phaser from 'phaser';
import {
  ENEMY_SPAWN_INTERVAL_START, ENEMY_SPAWN_INTERVAL_MIN,
  GAME_DURATION, MAP_WIDTH, MAP_HEIGHT
} from '../constants.js';
import { Enemy } from '../entities/Enemy.js';

export class SpawnSystem {
  constructor(scene) {
    this.scene = scene;
    this.lastSpawn = 0;
    this.spawnPoints = [];
    this.maxEnemies = 50;
  }

  setSpawnPoints(points) {
    this.spawnPoints = points;
  }

  update(time, elapsed, playerX, playerY, enemies) {
    const progress = elapsed / GAME_DURATION;
    const interval = Phaser.Math.Linear(
      ENEMY_SPAWN_INTERVAL_START,
      ENEMY_SPAWN_INTERVAL_MIN,
      Math.min(progress * 1.5, 1)
    );

    if (time - this.lastSpawn < interval) return;
    if (enemies.countActive() >= this.maxEnemies) return;

    this.lastSpawn = time;

    const count = 1 + Math.floor(progress * 3);
    for (let i = 0; i < count; i++) {
      this.spawnEnemy(time, playerX, playerY, enemies);
    }
  }

  spawnEnemy(time, playerX, playerY, enemies) {
    const viable = this.spawnPoints.filter(p => {
      const dx = p.x - playerX;
      const dy = p.y - playerY;
      const dist = Math.sqrt(dx * dx + dy * dy);
      return dist > 300 && dist < 800;
    });

    if (viable.length === 0) {
      const angle = Math.random() * Math.PI * 2;
      const dist = 400 + Math.random() * 200;
      const x = Phaser.Math.Clamp(playerX + Math.cos(angle) * dist, 50, MAP_WIDTH - 50);
      const y = Phaser.Math.Clamp(playerY + Math.sin(angle) * dist, 50, MAP_HEIGHT - 50);
      this.createEnemy(x, y, time, enemies);
      return;
    }

    const point = viable[Math.floor(Math.random() * viable.length)];
    this.createEnemy(point.x, point.y, time, enemies);
  }

  createEnemy(x, y, time, enemies) {
    const enemy = new Enemy(this.scene, x, y);
    this.scene.add.existing(enemy);
    this.scene.physics.add.existing(enemy);
    enemy.body.setCircle(10, 4, 4);
    enemies.add(enemy);
    enemy.spawn(time);
  }
}
