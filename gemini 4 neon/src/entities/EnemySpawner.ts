import Phaser from 'phaser';
import { EnemyType } from '../types/game';
import { Enemy } from './Enemy';

export interface EnemySpawnerConfig {
  scene: Phaser.Scene;
  enemyGroup: Phaser.Physics.Arcade.Group;
  isWalkable: (x: number, y: number) => boolean;
  worldWidth: number;
  worldHeight: number;
  onEnemyEmerge?: (x: number, y: number, enemy: Enemy) => void;
}

interface PhasePacing {
  intervalSec: number;
  maxAlive: number;
  zombieWeight: number;
  skeletonWeight: number;
  bruteWeight: number;
  burstIntervalSec: number;
  burstMin: number;
  burstMax: number;
}

const MIN_SPAWN_DIST = 420;
const MAX_SPAWN_DIST = 820;
const WORLD_MARGIN = 96;

export class EnemySpawner {
  private readonly scene: Phaser.Scene;
  private readonly enemyGroup: Phaser.Physics.Arcade.Group;
  private readonly isWalkable: (x: number, y: number) => boolean;
  private readonly worldWidth: number;
  private readonly worldHeight: number;
  private readonly onEnemyEmerge?: (x: number, y: number, enemy: Enemy) => void;

  private spawnTimerSec = 1.4;
  private burstTimerSec = 24;

  constructor(config: EnemySpawnerConfig) {
    this.scene = config.scene;
    this.enemyGroup = config.enemyGroup;
    this.isWalkable = config.isWalkable;
    this.worldWidth = config.worldWidth;
    this.worldHeight = config.worldHeight;
    this.onEnemyEmerge = config.onEnemyEmerge;
  }

  public update(
    dtMs: number,
    elapsedSec: number,
    playerX: number,
    playerY: number,
    cameraView?: Phaser.Geom.Rectangle
  ): void {
    if (elapsedSec < 2.5) {
      return;
    }

    const dtSec = dtMs / 1000;
    const pacing = this.getPacing(elapsedSec);
    const activeCount = this.enemyGroup.countActive(true);

    // Regular steady spawns
    this.spawnTimerSec -= dtSec;
    if (this.spawnTimerSec <= 0) {
      this.spawnTimerSec = pacing.intervalSec * Phaser.Math.FloatBetween(0.85, 1.15);
      if (activeCount < pacing.maxAlive) {
        const type = this.pickEnemyType(pacing);
        this.trySpawnNearPlayer(playerX, playerY, type, cameraView);
      }
    }

    // Periodic mini-wave bursts during mid/late night
    if (pacing.burstIntervalSec > 0) {
      this.burstTimerSec -= dtSec;
      if (this.burstTimerSec <= 0) {
        this.burstTimerSec = pacing.burstIntervalSec * Phaser.Math.FloatBetween(0.9, 1.12);
        const burstCount = Phaser.Math.Between(pacing.burstMin, pacing.burstMax);
        const room = Math.max(0, pacing.maxAlive - this.enemyGroup.countActive(true));
        const toSpawn = Math.min(burstCount, room);
        for (let i = 0; i < toSpawn; i++) {
          const type = this.pickEnemyType(pacing);
          this.trySpawnNearPlayer(playerX, playerY, type, cameraView);
        }
      }
    }
  }

  public spawnEnemyAt(x: number, y: number, type: EnemyType): Enemy {
    const enemy = new Enemy(this.scene, x, y, type);
    this.enemyGroup.add(enemy);
    this.onEnemyEmerge?.(x, y, enemy);
    return enemy;
  }

  private getPacing(elapsedSec: number): PhasePacing {
    if (elapsedSec < 45) {
      return {
        intervalSec: 2.6,
        maxAlive: 14,
        zombieWeight: 0.7,
        skeletonWeight: 0.3,
        bruteWeight: 0,
        burstIntervalSec: 0,
        burstMin: 0,
        burstMax: 0,
      };
    }

    if (elapsedSec < 90) {
      return {
        intervalSec: 1.85,
        maxAlive: 24,
        zombieWeight: 0.58,
        skeletonWeight: 0.42,
        bruteWeight: 0,
        burstIntervalSec: 0,
        burstMin: 0,
        burstMax: 0,
      };
    }

    if (elapsedSec < 120) {
      return {
        intervalSec: 1.75,
        maxAlive: 26,
        zombieWeight: 0.55,
        skeletonWeight: 0.4,
        bruteWeight: 0.05,
        burstIntervalSec: 0,
        burstMin: 0,
        burstMax: 0,
      };
    }

    if (elapsedSec < 210) {
      return {
        intervalSec: 1.25,
        maxAlive: 42,
        zombieWeight: 0.45,
        skeletonWeight: 0.42,
        bruteWeight: 0.13,
        burstIntervalSec: 24,
        burstMin: 4,
        burstMax: 6,
      };
    }

    if (elapsedSec < 285) {
      return {
        intervalSec: 0.95,
        maxAlive: 58,
        zombieWeight: 0.4,
        skeletonWeight: 0.42,
        bruteWeight: 0.18,
        burstIntervalSec: 20,
        burstMin: 4,
        burstMax: 6,
      };
    }

    // 285..300s: Dawn breaking — dramatic taper
    return {
      intervalSec: 2.1,
      maxAlive: 32,
      zombieWeight: 0.45,
      skeletonWeight: 0.4,
      bruteWeight: 0.15,
      burstIntervalSec: 0,
      burstMin: 0,
      burstMax: 0,
    };
  }

  private pickEnemyType(pacing: PhasePacing): EnemyType {
    const r = Math.random();
    if (r < pacing.zombieWeight) {
      return 'zombie';
    }
    if (r < pacing.zombieWeight + pacing.skeletonWeight) {
      return 'skeleton';
    }
    return 'brute';
  }

  private trySpawnNearPlayer(
    playerX: number,
    playerY: number,
    type: EnemyType,
    cameraView?: Phaser.Geom.Rectangle
  ): Enemy | null {
    let fallback: { x: number; y: number } | null = null;

    for (let attempt = 0; attempt < 22; attempt++) {
      const angle = Phaser.Math.FloatBetween(0, Math.PI * 2);
      const dist = Phaser.Math.FloatBetween(MIN_SPAWN_DIST, MAX_SPAWN_DIST);
      const x = Phaser.Math.Clamp(
        playerX + Math.cos(angle) * dist,
        WORLD_MARGIN,
        this.worldWidth - WORLD_MARGIN
      );
      const y = Phaser.Math.Clamp(
        playerY + Math.sin(angle) * dist,
        WORLD_MARGIN,
        this.worldHeight - WORLD_MARGIN
      );

      // Ensure still outside minimum safe ring after clamping
      if (Phaser.Math.Distance.Between(playerX, playerY, x, y) < MIN_SPAWN_DIST * 0.85) {
        continue;
      }

      if (!this.isWalkable(x, y)) {
        continue;
      }

      // Prefer spawning near/outside the camera edges when cameraView is provided
      if (cameraView && cameraView.contains(x, y)) {
        if (!fallback) {
          fallback = { x, y };
        }
        continue;
      }

      return this.spawnEnemyAt(x, y, type);
    }

    if (fallback) {
      return this.spawnEnemyAt(fallback.x, fallback.y, type);
    }

    return null;
  }
}
