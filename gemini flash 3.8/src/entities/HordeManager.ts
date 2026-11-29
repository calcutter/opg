import { CONFIG } from '../config';
import { ParticleSystem } from '../systems/ParticleSystem';
import { Player } from './Player';
import { Enemy, EnemyType } from './Enemy';

export class HordeManager {
  private scene: Phaser.Scene;
  private particles: ParticleSystem;
  public enemies: Enemy[] = [];
  public totalKills: number = 0;

  private nextSpawnTime: number = 1000;
  private spawnInterval: number = 2400; // ms between spawn waves

  constructor(scene: Phaser.Scene, particles: ParticleSystem) {
    this.scene = scene;
    this.particles = particles;
  }

  public update(time: number, player: Player, gameProgress: number) {
    // Clean up dead enemies
    this.enemies = this.enemies.filter(e => e.isAlive);

    // Update active enemies
    for (const enemy of this.enemies) {
      enemy.update(player, time);
    }

    // Dynamic wave pacing
    // As gameProgress goes 0 -> 1:
    // spawn interval decreases from 2600ms down to 800ms
    // max enemies increases from 18 up to 70
    const maxEnemies = Math.floor(Phaser.Math.Linear(18, 70, gameProgress));
    this.spawnInterval = Phaser.Math.Linear(2600, 800, gameProgress);

    if (time >= this.nextSpawnTime && this.enemies.length < maxEnemies) {
      this.nextSpawnTime = time + this.spawnInterval;
      this.spawnWave(player, gameProgress);
    }
  }

  private spawnWave(player: Player, gameProgress: number) {
    // Wave size: 2 to 7 enemies per wave
    const waveSize = Math.floor(Phaser.Math.Linear(2, 7, gameProgress));

    for (let i = 0; i < waveSize; i++) {
      // Pick random angle and distance outside player's immediate view (450 to 800 px away)
      const angle = Math.random() * Math.PI * 2;
      const dist = Phaser.Math.Between(420, 780);
      let x = player.sprite.x + Math.cos(angle) * dist;
      let y = player.sprite.y + Math.sin(angle) * dist;

      // Clamp within map bounds
      x = Phaser.Math.Clamp(x, 100, CONFIG.MAP_WIDTH - 100);
      y = Phaser.Math.Clamp(y, 100, CONFIG.MAP_HEIGHT - 100);

      // Determine enemy type based on progress
      let type: EnemyType = 'zombie';
      const roll = Math.random();

      if (gameProgress < 0.25) {
        type = 'zombie';
      } else if (gameProgress < 0.55) {
        type = (roll < 0.65) ? 'zombie' : 'skeleton';
      } else {
        if (roll < 0.45) type = 'zombie';
        else if (roll < 0.85) type = 'skeleton';
        else type = 'brute';
      }

      const enemy = new Enemy(this.scene, x, y, type, this.particles);
      this.enemies.push(enemy);
    }
  }

  public killAllEnemies() {
    for (const enemy of this.enemies) {
      if (enemy.isAlive) {
        enemy.takeDamage(9999, this.particles);
      }
    }
  }
}
