import { CONFIG } from '../config';
import { LightingSystem } from '../systems/LightingSystem';
import { Crate } from '../entities/Crate';

export interface MapData {
  spawnX: number;
  spawnY: number;
  obstacles: Phaser.Physics.Arcade.StaticGroup;
  crates: Crate[];
  groundLayer: Phaser.Tilemaps.TilemapLayer;
}

export class MapGenerator {
  private scene: Phaser.Scene;
  private lighting: LightingSystem;

  constructor(scene: Phaser.Scene, lighting: LightingSystem) {
    this.scene = scene;
    this.lighting = lighting;
  }

  public generate(): MapData {
    const cols = Math.floor(CONFIG.MAP_WIDTH / CONFIG.TILE_SIZE);
    const rows = Math.floor(CONFIG.MAP_HEIGHT / CONFIG.TILE_SIZE);

    // 1. Create Tilemap and blank layer
    const map = this.scene.make.tilemap({
      tileWidth: CONFIG.TILE_SIZE,
      tileHeight: CONFIG.TILE_SIZE,
      width: cols,
      height: rows,
    });

    const tileset = map.addTilesetImage('tiles', 'tiles', CONFIG.TILE_SIZE, CONFIG.TILE_SIZE, 0, 0);
    if (!tileset) {
      throw new Error('Failed to load tileset');
    }

    const groundLayer = map.createBlankLayer('Ground', tileset, 0, 0)!;
    groundLayer.setDepth(0);

    // Fill with default grass
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const grassVariant = (Math.sin(x * 0.4) + Math.cos(y * 0.3) > 0.5) ? 1 : 0;
        groundLayer.putTileAt(grassVariant, x, y);
      }
    }

    // 2. Generate Mountain Stream (curving from top to bottom)
    const streamCenter: number[] = [];
    const streamWidth = 3; // 3 tiles wide
    for (let y = 0; y < rows; y++) {
      // Sinusoidal winding stream centered around col 25-35
      const streamX = Math.floor(30 + 12 * Math.sin(y * 0.12) + 4 * Math.cos(y * 0.25));
      streamCenter[y] = streamX;
      for (let dx = -streamWidth; dx <= streamWidth; dx++) {
        const tx = streamX + dx;
        if (tx >= 0 && tx < cols) {
          if (Math.abs(dx) === streamWidth) {
            groundLayer.putTileAt(7, tx, y); // water edge
          } else {
            groundLayer.putTileAt(6, tx, y); // deep water
          }
        }
      }
    }

    // Bridges over stream (3 strategic crossings)
    const bridgeYPositions = [Math.floor(rows * 0.22), Math.floor(rows * 0.52), Math.floor(rows * 0.82)];
    for (const by of bridgeYPositions) {
      const bx = streamCenter[by];
      for (let yOffset = -1; yOffset <= 1; yOffset++) {
        for (let dx = -streamWidth - 1; dx <= streamWidth + 1; dx++) {
          groundLayer.putTileAt(8, bx + dx, by + yOffset); // Wood bridge planks
        }
      }
    }

    // 3. Roads and Village Square
    // Central cobblestone square (around 45, 25)
    const squareX = 46;
    const squareY = 25;
    for (let dy = -6; dy <= 6; dy++) {
      for (let dx = -8; dx <= 8; dx++) {
        const tx = squareX + dx;
        const ty = squareY + dy;
        if (tx >= 0 && tx < cols && ty >= 0 && ty < rows) {
          const tile = (Math.abs(dx) === 8 || Math.abs(dy) === 6) ? 5 : 4;
          groundLayer.putTileAt(tile, tx, ty);
        }
      }
    }

    // Dirt paths connecting to bridges and edges
    for (let x = 0; x < cols; x++) {
      // Main east-west road through center
      const ry = Math.floor(25 + 3 * Math.sin(x * 0.08));
      for (let w = -1; w <= 1; w++) {
        const ty = ry + w;
        if (ty >= 0 && ty < rows) {
          // If not bridge water
          const curTile = groundLayer.getTileAt(x, ty)?.index;
          if (curTile !== 6 && curTile !== 7 && curTile !== 8) {
            groundLayer.putTileAt(2, x, ty); // dirt path
          }
        }
      }
    }

    // North-south paths
    for (let y = 0; y < rows; y++) {
      const rx = squareX;
      for (let w = -1; w <= 1; w++) {
        const tx = rx + w;
        if (tx >= 0 && tx < cols) {
          const curTile = groundLayer.getTileAt(tx, y)?.index;
          if (curTile !== 4 && curTile !== 5) {
            groundLayer.putTileAt(2, tx, y);
          }
        }
      }
    }

    // 4. Static Obstacles Group (Buildings, Rocks, Trees, Water edges)
    const obstacles = this.scene.physics.add.staticGroup();
    const crates: Crate[] = [];

    // Add Stream Water Collision (except on bridges)
    for (let y = 0; y < rows; y++) {
      const isBridge = bridgeYPositions.some(by => Math.abs(y - by) <= 1);
      if (!isBridge) {
        const sx = streamCenter[y] * CONFIG.TILE_SIZE + CONFIG.TILE_SIZE / 2;
        const sy = y * CONFIG.TILE_SIZE + CONFIG.TILE_SIZE / 2;
        const waterCollider = this.scene.add.zone(sx, sy, streamWidth * 2 * CONFIG.TILE_SIZE - 20, CONFIG.TILE_SIZE);
        this.scene.physics.add.existing(waterCollider, true);
        obstacles.add(waterCollider);
      }
    }

    // Village Structures Definition
    const buildings = [
      { type: 'church', key: 'chapel', x: squareX * 64, y: (squareY - 10) * 64, w: 160, h: 140 },
      { type: 'barn', key: 'barn', x: (squareX + 14) * 64, y: squareY * 64, w: 190, h: 140 },
      { type: 'cabin', key: 'cabin', x: (squareX - 14) * 64, y: (squareY + 7) * 64, w: 150, h: 120 },
      { type: 'cabin', key: 'cabin', x: (squareX + 10) * 64, y: (squareY + 12) * 64, w: 150, h: 120 },
      { type: 'cabin', key: 'cabin', x: (squareX - 12) * 64, y: (squareY - 11) * 64, w: 150, h: 120 },
      { type: 'shed', key: 'shed', x: (squareX - 7) * 64, y: (squareY + 10) * 64, w: 80, h: 70 },
      { type: 'shed', key: 'shed', x: (squareX + 18) * 64, y: (squareY - 8) * 64, w: 80, h: 70 },
      // Outpost buildings across the stream
      { type: 'cabin', key: 'cabin', x: 12 * 64, y: 15 * 64, w: 150, h: 120 },
      { type: 'shed', key: 'shed', x: 10 * 64, y: 35 * 64, w: 80, h: 70 },
      { type: 'barn', key: 'barn', x: 14 * 64, y: 26 * 64, w: 190, h: 140 },
    ];

    for (const b of buildings) {
      const sprite = this.scene.add.image(b.x, b.y, b.key).setDepth(10);
      const obstacle = this.scene.add.zone(b.x, b.y + 10, b.w, b.h);
      this.scene.physics.add.existing(obstacle, true);
      obstacles.add(obstacle);

      // Place a torch outside the front entrance
      this.addTorch(b.x + (b.w / 2) - 20, b.y + (b.h / 2) + 25);
    }

    // Village Center Well
    const wellX = squareX * 64;
    const wellY = squareY * 64;
    this.scene.add.image(wellX, wellY, 'well').setDepth(10);
    const wellCollider = this.scene.add.zone(wellX, wellY, 52, 52);
    this.scene.physics.add.existing(wellCollider, true);
    obstacles.add(wellCollider);

    // Torches around village square corners
    this.addTorch(wellX - 160, wellY - 140);
    this.addTorch(wellX + 160, wellY - 140);
    this.addTorch(wellX - 160, wellY + 140);
    this.addTorch(wellX + 160, wellY + 140);

    // Torches at bridge approaches
    for (const by of bridgeYPositions) {
      const bx = streamCenter[by] * CONFIG.TILE_SIZE;
      const bPixelY = by * CONFIG.TILE_SIZE;
      this.addTorch(bx - 120, bPixelY - 40);
      this.addTorch(bx + 120, bPixelY + 40);
    }

    // 5. Nature & Foliage: Boulders, Pine trees, dead trees, shrubs
    const rng = new Phaser.Math.RandomDataGenerator(['mountain_opg_seed_99']);
    
    // Boulders
    for (let i = 0; i < 45; i++) {
      const rx = rng.integerInRange(150, CONFIG.MAP_WIDTH - 150);
      const ry = rng.integerInRange(150, CONFIG.MAP_HEIGHT - 150);
      
      // Avoid village center and bridges
      if (Phaser.Math.Distance.Between(rx, ry, wellX, wellY) < 350) continue;
      
      const isLarge = rng.frac() < 0.5;
      const key = isLarge ? 'boulder_large' : 'boulder_small';
      const size = isLarge ? 55 : 35;
      
      this.scene.add.image(rx, ry, key).setDepth(10);
      const rock = this.scene.add.zone(rx, ry, size, size);
      this.scene.physics.add.existing(rock, true);
      obstacles.add(rock);
    }

    // Trees (Pine & Spooky Dead Trees)
    for (let i = 0; i < 90; i++) {
      const tx = rng.integerInRange(100, CONFIG.MAP_WIDTH - 100);
      const ty = rng.integerInRange(100, CONFIG.MAP_HEIGHT - 100);
      
      if (Phaser.Math.Distance.Between(tx, ty, wellX, wellY) < 400) continue;

      const treeType = rng.pick(['tree_pine_1', 'tree_pine_2', 'tree_dead']);
      this.scene.add.image(tx, ty, treeType).setDepth(10);
      
      // Small trunk collider at base of tree
      const trunk = this.scene.add.zone(tx, ty + 28, 24, 24);
      this.scene.physics.add.existing(trunk, true);
      obstacles.add(trunk);
    }

    // Shrubs & Haystacks (visual props)
    for (let i = 0; i < 50; i++) {
      const sx = rng.integerInRange(100, CONFIG.MAP_WIDTH - 100);
      const sy = rng.integerInRange(100, CONFIG.MAP_HEIGHT - 100);
      const propKey = rng.pick(['shrub', 'haystack']);
      this.scene.add.image(sx, sy, propKey).setDepth(5);
    }

    // 6. Breakable Crates and Barrels with Weapon & Item Drops!
    // Guaranteed Flashlight crate near village center
    const flashlightCrate = new Crate(this.scene, wellX + 110, wellY + 80, 'flashlight');
    crates.push(flashlightCrate);

    // Guaranteed Handgun crate
    const handgunCrate = new Crate(this.scene, wellX - 120, wellY - 90, 'handgun');
    crates.push(handgunCrate);

    // Guaranteed Shotgun crate
    const shotgunCrate = new Crate(this.scene, wellX + 180, wellY - 110, 'shotgun');
    crates.push(shotgunCrate);

    // Additional crates scattered across map with ammo, health, and extra weapons
    const dropTable: Array<'ammo' | 'health' | 'handgun' | 'shotgun' | 'none'> = [
      'ammo', 'ammo', 'ammo', 'health', 'health', 'handgun', 'shotgun', 'none'
    ];

    for (let i = 0; i < 40; i++) {
      const cx = rng.integerInRange(200, CONFIG.MAP_WIDTH - 200);
      const cy = rng.integerInRange(200, CONFIG.MAP_HEIGHT - 200);

      // Check distance from village center so they are spread out
      if (Phaser.Math.Distance.Between(cx, cy, wellX, wellY) < 160) continue;

      const drop = rng.pick(dropTable);
      const crate = new Crate(this.scene, cx, cy, drop);
      crates.push(crate);
    }

    // Map boundary walls (so player and horde stay within map)
    const bounds = [
      { x: CONFIG.MAP_WIDTH / 2, y: -20, w: CONFIG.MAP_WIDTH, h: 40 },
      { x: CONFIG.MAP_WIDTH / 2, y: CONFIG.MAP_HEIGHT + 20, w: CONFIG.MAP_WIDTH, h: 40 },
      { x: -20, y: CONFIG.MAP_HEIGHT / 2, w: 40, h: CONFIG.MAP_HEIGHT },
      { x: CONFIG.MAP_WIDTH + 20, y: CONFIG.MAP_HEIGHT / 2, w: 40, h: CONFIG.MAP_HEIGHT },
    ];
    for (const b of bounds) {
      const wall = this.scene.add.zone(b.x, b.y, b.w, b.h);
      this.scene.physics.add.existing(wall, true);
      obstacles.add(wall);
    }

    return {
      spawnX: wellX,
      spawnY: wellY + 50,
      obstacles,
      crates,
      groundLayer,
    };
  }

  private addTorch(x: number, y: number) {
    this.scene.add.image(x, y, 'torch').setDepth(11);
    this.lighting.registerTorch(x, y - 10);
  }
}
