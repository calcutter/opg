import Phaser from 'phaser';
import { ASSET_KEYS, DEPTH, TILE_INDICES } from '../config/constants';
import { LightSource, MapData } from '../types/game';

const TORCH_ANIM_KEY = 'opg_torch_flicker';

export class VillageWorld {
  public readonly scene: Phaser.Scene;
  public readonly mapData: MapData;
  public readonly tilemap: Phaser.Tilemaps.Tilemap;
  public readonly groundLayer: Phaser.Tilemaps.TilemapLayer;
  public readonly obstacles: Phaser.Physics.Arcade.StaticGroup;

  private waterTiles: Phaser.Tilemaps.Tile[] = [];
  private waterTimer: Phaser.Time.TimerEvent | null = null;
  private emberTimer: Phaser.Time.TimerEvent | null = null;
  private emberEmitter: Phaser.GameObjects.Particles.ParticleEmitter | null = null;
  private torchSprites: Phaser.GameObjects.Sprite[] = [];
  private torchLights: LightSource[] = [];
  private decorObjects: Phaser.GameObjects.GameObject[] = [];

  constructor(scene: Phaser.Scene, mapData: MapData) {
    this.scene = scene;
    this.mapData = mapData;

    this.tilemap = scene.make.tilemap({
      data: mapData.groundLayer,
      tileWidth: mapData.tileSize,
      tileHeight: mapData.tileSize,
    });

    const tileset = this.tilemap.addTilesetImage(
      ASSET_KEYS.TILESET,
      ASSET_KEYS.TILESET,
      mapData.tileSize,
      mapData.tileSize,
      0,
      0
    );

    if (!tileset) {
      throw new Error(`VillageWorld: failed to load tileset "${ASSET_KEYS.TILESET}"`);
    }

    const layer = this.tilemap.createLayer(0, tileset, 0, 0);
    if (!layer) {
      throw new Error('VillageWorld: failed to create ground tilemap layer');
    }

    this.groundLayer = layer;
    this.groundLayer.setDepth(DEPTH.GROUND);

    this.obstacles = scene.physics.add.staticGroup();

    this.buildWaterCollidersAndShimmer();
    this.buildRockBorderColliders();
    this.buildBuildings();
    this.buildBoulders();
    this.buildTrees();
    this.buildShrubs();
    this.buildTorches();
  }

  public getTorchLights(): LightSource[] {
    return this.torchLights;
  }

  public destroy(): void {
    if (this.waterTimer) {
      this.waterTimer.remove(false);
      this.waterTimer = null;
    }
    if (this.emberTimer) {
      this.emberTimer.remove(false);
      this.emberTimer = null;
    }
    if (this.emberEmitter) {
      this.emberEmitter.destroy();
      this.emberEmitter = null;
    }
    for (const s of this.torchSprites) {
      if (s && s.scene) s.destroy();
    }
    this.torchSprites = [];
    for (const obj of this.decorObjects) {
      if (obj && obj.scene) obj.destroy();
    }
    this.decorObjects = [];
    if (this.obstacles && (this.obstacles as unknown as { children?: unknown }).children) {
      this.obstacles.clear(true, true);
    }
    if (this.groundLayer && this.groundLayer.scene) {
      this.groundLayer.destroy();
    }
    if (this.tilemap) {
      try {
        this.tilemap.destroy();
      } catch {
        // Already destroyed during scene shutdown
      }
    }
    this.waterTiles = [];
    this.torchLights = [];
  }

  private addStaticColliderBox(
    centerX: number,
    centerY: number,
    width: number,
    height: number
  ): void {
    const zone = this.scene.add.zone(centerX, centerY, width, height);
    this.scene.physics.add.existing(zone, true);
    this.obstacles.add(zone);
    this.decorObjects.push(zone);
  }

  private buildWaterCollidersAndShimmer(): void {
    const { widthTiles, heightTiles, tileSize, waterMask } = this.mapData;

    for (let ty = 0; ty < heightTiles; ty++) {
      let runStart = -1;

      for (let tx = 0; tx <= widthTiles; tx++) {
        const isWater = tx < widthTiles && waterMask[ty][tx];

        if (isWater) {
          const tile = this.groundLayer.getTileAt(tx, ty);
          if (tile) {
            this.waterTiles.push(tile);
          }
          if (runStart === -1) {
            runStart = tx;
          }
        } else if (runStart !== -1) {
          // Merge contiguous horizontal water tiles into a single static collider
          const runLen = tx - runStart;
          const width = runLen * tileSize;
          const centerX = runStart * tileSize + width * 0.5;
          const centerY = ty * tileSize + tileSize * 0.5;
          this.addStaticColliderBox(centerX, centerY, width, tileSize);
          runStart = -1;
        }
      }
    }

    if (this.waterTiles.length > 0) {
      this.waterTimer = this.scene.time.addEvent({
        delay: 420,
        loop: true,
        callback: () => {
          for (let i = 0; i < this.waterTiles.length; i++) {
            const tile = this.waterTiles[i];
            tile.index =
              tile.index === TILE_INDICES.WATER_0
                ? TILE_INDICES.WATER_1
                : TILE_INDICES.WATER_0;
          }
        },
      });
    }
  }

  private buildRockBorderColliders(): void {
    const { widthTiles, heightTiles, tileSize, groundLayer } = this.mapData;

    for (let ty = 0; ty < heightTiles; ty++) {
      let runStart = -1;

      for (let tx = 0; tx <= widthTiles; tx++) {
        const isRock =
          tx < widthTiles && groundLayer[ty][tx] === TILE_INDICES.ROCK_FLOOR;

        if (isRock) {
          if (runStart === -1) runStart = tx;
        } else if (runStart !== -1) {
          const runLen = tx - runStart;
          const width = runLen * tileSize;
          const centerX = runStart * tileSize + width * 0.5;
          const centerY = ty * tileSize + tileSize * 0.5;
          this.addStaticColliderBox(centerX, centerY, width, tileSize);
          runStart = -1;
        }
      }
    }
  }

  private buildBuildings(): void {
    const buildingKeys = [
      ASSET_KEYS.BUILDING_0,
      ASSET_KEYS.BUILDING_1,
      ASSET_KEYS.BUILDING_2,
    ];

    for (const b of this.mapData.buildings) {
      const key = buildingKeys[b.style % buildingKeys.length];

      // Subtle grounded drop shadow
      const shadow = this.scene.add
        .rectangle(b.x + 8, b.y + 10, b.width + 6, b.height + 6, 0x05070c, 0.42)
        .setDepth(DEPTH.DECAL);
      this.decorObjects.push(shadow);

      const sprite = this.scene.add
        .image(b.x, b.y, key)
        .setDisplaySize(b.width, b.height)
        .setDepth(DEPTH.BUILDING);
      this.decorObjects.push(sprite);

      // Slightly inset top edge for natural 2.5D top-down depth feel
      const bodyW = Math.max(32, b.width - 14);
      const bodyH = Math.max(32, b.height - 16);
      this.addStaticColliderBox(b.x, b.y + 4, bodyW, bodyH);
    }
  }

  private buildBoulders(): void {
    const boulderKeys = [ASSET_KEYS.BOULDER_0, ASSET_KEYS.BOULDER_1];

    for (const boulder of this.mapData.boulders) {
      const key = boulderKeys[boulder.variant % boulderKeys.length];
      const diameter = boulder.radius * 2;

      const shadow = this.scene.add
        .ellipse(
          boulder.x + 4,
          boulder.y + 6,
          diameter * 1.05,
          diameter * 0.78,
          0x05070c,
          0.38
        )
        .setDepth(DEPTH.DECAL);
      this.decorObjects.push(shadow);

      const sprite = this.scene.add
        .image(boulder.x, boulder.y, key)
        .setDisplaySize(diameter * 1.15, diameter * 1.15)
        .setDepth(DEPTH.CRATE);
      this.decorObjects.push(sprite);

      const boxSize = Math.max(24, boulder.radius * 1.45);
      this.addStaticColliderBox(boulder.x, boulder.y + 2, boxSize, boxSize * 0.85);
    }
  }

  private buildTrees(): void {
    const treeKeys = [ASSET_KEYS.TREE_0, ASSET_KEYS.TREE_1, ASSET_KEYS.TREE_2];

    for (const tree of this.mapData.trees) {
      const key = treeKeys[tree.variant % treeKeys.length];

      const shadow = this.scene.add
        .ellipse(
          tree.x + 8,
          tree.y + 18 * tree.scale,
          68 * tree.scale,
          44 * tree.scale,
          0x04070d,
          0.36
        )
        .setDepth(DEPTH.DECAL);
      this.decorObjects.push(shadow);

      const canopy = this.scene.add
        .image(tree.x, tree.y - 8 * tree.scale, key)
        .setScale(tree.scale)
        .setDepth(DEPTH.TREE_CANOPY);
      this.decorObjects.push(canopy);

      // Trunk collider at base of tree so characters can weave beneath outer branches
      const trunkSize = Math.max(18, Math.round(24 * tree.scale));
      this.addStaticColliderBox(
        tree.x,
        tree.y + 12 * tree.scale,
        trunkSize,
        trunkSize
      );
    }
  }

  private buildShrubs(): void {
    const shrubKeys = [ASSET_KEYS.SHRUB_0, ASSET_KEYS.SHRUB_1];

    for (const shrub of this.mapData.shrubs) {
      const key = shrubKeys[shrub.variant % shrubKeys.length];

      const shadow = this.scene.add
        .ellipse(shrub.x + 2, shrub.y + 6, 32, 20, 0x05080f, 0.28)
        .setDepth(DEPTH.DECAL);
      this.decorObjects.push(shadow);

      const sprite = this.scene.add
        .image(shrub.x, shrub.y, key)
        .setDepth(DEPTH.PICKUP + 2);
      this.decorObjects.push(sprite);
    }
  }

  private buildTorches(): void {
    const hasTorchSheet = this.scene.textures.exists(ASSET_KEYS.TORCH_SHEET);
    let canAnimate = false;

    if (hasTorchSheet) {
      const tex = this.scene.textures.get(ASSET_KEYS.TORCH_SHEET);
      const frameCount = Math.max(1, tex.frameTotal - 1);
      if (frameCount > 1) {
        canAnimate = true;
        if (!this.scene.anims.exists(TORCH_ANIM_KEY)) {
          this.scene.anims.create({
            key: TORCH_ANIM_KEY,
            frames: this.scene.anims.generateFrameNumbers(ASSET_KEYS.TORCH_SHEET, {
              start: 0,
              end: frameCount - 1,
            }),
            frameRate: 8,
            repeat: -1,
          });
        }
      }
    }

    this.torchLights = [];

    this.mapData.torches.forEach((t, idx) => {
      const sprite = this.scene.add
        .sprite(t.x, t.y, ASSET_KEYS.TORCH_SHEET, 0)
        .setDepth(DEPTH.TORCH);

      if (canAnimate) {
        sprite.play({
          key: TORCH_ANIM_KEY,
          startFrame: idx % 4,
        });
      }

      this.torchSprites.push(sprite);

      // Small post collider
      this.addStaticColliderBox(t.x, t.y + 6, 14, 14);

      this.torchLights.push({
        id: `torch_${idx}`,
        x: t.x,
        y: t.y - 8,
        radius: 235,
        intensity: 0.92,
        r: 1.0,
        g: 0.62,
        b: 0.24,
        flickerSpeed: 6.5 + (idx % 5) * 0.9,
        flickerAmount: 0.14,
        phase: idx * 1.37,
      });
    });

    // Single lightweight shared ember emitter for all camera-visible torches
    if (this.scene.textures.exists(ASSET_KEYS.PARTICLE_SPARK) && this.mapData.torches.length > 0) {
      this.emberEmitter = this.scene.add
        .particles(0, 0, ASSET_KEYS.PARTICLE_SPARK, {
          lifespan: { min: 450, max: 950 },
          speedY: { min: -36, max: -14 },
          speedX: { min: -14, max: 14 },
          scale: { start: 0.65, end: 0.05 },
          alpha: { start: 0.9, end: 0 },
          tint: [0xffb347, 0xff7b29, 0xffe08a],
          blendMode: 'ADD',
          emitting: false,
        })
        .setDepth(DEPTH.PARTICLES);

      this.emberTimer = this.scene.time.addEvent({
        delay: 140,
        loop: true,
        callback: () => {
          if (!this.emberEmitter) return;
          const cam = this.scene.cameras.main;
          if (!cam) return;
          const view = cam.worldView;
          const pad = 80;

          for (let i = 0; i < this.mapData.torches.length; i++) {
            const t = this.mapData.torches[i];
            if (
              t.x >= view.x - pad &&
              t.x <= view.right + pad &&
              t.y >= view.y - pad &&
              t.y <= view.bottom + pad &&
              Math.random() < 0.35
            ) {
              this.emberEmitter.emitParticleAt(
                t.x + (Math.random() - 0.5) * 8,
                t.y - 12 + (Math.random() - 0.5) * 4,
                1
              );
            }
          }
        },
      });
    }
  }
}
