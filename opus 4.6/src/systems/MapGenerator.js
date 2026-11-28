import {
  MAP_COLS, MAP_ROWS, TILE_SIZE, MAP_WIDTH, MAP_HEIGHT,
  CRATE_COUNT, TORCH_COUNT
} from '../constants.js';

const TILE_GRASS = 0;
const TILE_GRASS2 = 1;
const TILE_DIRT = 2;
const TILE_PATH = 3;
const TILE_WATER = 4;
const TILE_WALL = 5;
const TILE_FLOOR = 6;
const TILE_ROOF = 7;

const TILE_KEYS = [
  'tile_grass', 'tile_grass2', 'tile_dirt', 'tile_path',
  'tile_water', 'tile_wall', 'tile_floor', 'tile_roof'
];

export class MapGenerator {
  constructor(scene) {
    this.scene = scene;
    this.grid = [];
    this.collisionGrid = [];
    this.buildings = [];
    this.decorations = [];
    this.crates = [];
    this.torches = [];
    this.spawnPoints = [];
  }

  generate() {
    this.initGrid();
    this.addStream();
    this.addPaths();
    this.addBuildings();
    this.addDecorations();
    this.addCrates();
    this.addTorches();
    this.findSpawnPoints();
    return this.buildTilemap();
  }

  initGrid() {
    this.grid = [];
    this.collisionGrid = [];
    for (let r = 0; r < MAP_ROWS; r++) {
      this.grid[r] = [];
      this.collisionGrid[r] = [];
      for (let c = 0; c < MAP_COLS; c++) {
        this.grid[r][c] = Math.random() < 0.3 ? TILE_GRASS2 : TILE_GRASS;
        this.collisionGrid[r][c] = 0;
      }
    }
  }

  addStream() {
    let x = Math.floor(MAP_COLS * 0.3 + Math.random() * MAP_COLS * 0.4);
    for (let r = 0; r < MAP_ROWS; r++) {
      const width = 2 + Math.floor(Math.random() * 2);
      for (let w = 0; w < width; w++) {
        const col = x + w;
        if (col >= 0 && col < MAP_COLS) {
          this.grid[r][col] = TILE_WATER;
          this.collisionGrid[r][col] = 1;
        }
      }
      x += Math.floor(Math.random() * 3) - 1;
      x = Math.max(2, Math.min(MAP_COLS - 4, x));

      if (r > 0 && r < MAP_ROWS - 1 && Math.random() < 0.08) {
        for (let w = -1; w <= width; w++) {
          const col = x + w;
          if (col >= 0 && col < MAP_COLS) {
            this.grid[r][col] = TILE_PATH;
            this.collisionGrid[r][col] = 0;
          }
        }
      }
    }
  }

  addPaths() {
    const cx = Math.floor(MAP_COLS / 2);
    const cy = Math.floor(MAP_ROWS / 2);

    for (let c = 2; c < MAP_COLS - 2; c++) {
      if (this.grid[cy][c] !== TILE_WATER) {
        this.grid[cy][c] = TILE_PATH;
        this.grid[cy + 1][c] = TILE_PATH;
      }
    }
    for (let r = 2; r < MAP_ROWS - 2; r++) {
      if (this.grid[r][cx] !== TILE_WATER) {
        this.grid[r][cx] = TILE_PATH;
        this.grid[r][cx + 1] = TILE_PATH;
      }
    }

    for (let i = 0; i < 3; i++) {
      const isHoriz = Math.random() < 0.5;
      const pos = 10 + Math.floor(Math.random() * (isHoriz ? MAP_ROWS - 20 : MAP_COLS - 20));
      const len = isHoriz ? MAP_COLS : MAP_ROWS;
      for (let j = 2; j < len - 2; j++) {
        const r = isHoriz ? pos : j;
        const c = isHoriz ? j : pos;
        if (r < MAP_ROWS && c < MAP_COLS && this.grid[r][c] !== TILE_WATER) {
          this.grid[r][c] = TILE_PATH;
        }
      }
    }
  }

  addBuildings() {
    const attempts = 30;
    const sizes = [
      { w: 2, h: 2, key: 'building_small' },
      { w: 3, h: 2, key: 'building_large' },
      { w: 3, h: 3, key: 'building_large' },
    ];

    for (let i = 0; i < attempts; i++) {
      const size = sizes[Math.floor(Math.random() * sizes.length)];
      const c = 3 + Math.floor(Math.random() * (MAP_COLS - 6 - size.w));
      const r = 3 + Math.floor(Math.random() * (MAP_ROWS - 6 - size.h));

      if (this.canPlaceBuilding(r, c, size.w, size.h)) {
        this.placeBuilding(r, c, size.w, size.h, size.key);
      }
    }
  }

  canPlaceBuilding(r, c, w, h) {
    for (let dr = -1; dr <= h; dr++) {
      for (let dc = -1; dc <= w; dc++) {
        const rr = r + dr;
        const cc = c + dc;
        if (rr < 0 || rr >= MAP_ROWS || cc < 0 || cc >= MAP_COLS) return false;
        if (this.collisionGrid[rr][cc] !== 0) return false;
        if (this.grid[rr][cc] === TILE_WATER) return false;
      }
    }
    return true;
  }

  placeBuilding(r, c, w, h, key) {
    for (let dr = 0; dr < h; dr++) {
      for (let dc = 0; dc < w; dc++) {
        this.grid[r + dr][c + dc] = TILE_WALL;
        this.collisionGrid[r + dr][c + dc] = 1;
      }
    }

    this.buildings.push({
      x: (c + w / 2) * TILE_SIZE,
      y: (r + h / 2) * TILE_SIZE,
      w: w * TILE_SIZE,
      h: h * TILE_SIZE,
      key,
    });

    const doorR = r + h - 1;
    const doorC = c + Math.floor(w / 2);
    this.grid[doorR][doorC] = TILE_FLOOR;
    this.collisionGrid[doorR][doorC] = 0;
  }

  addDecorations() {
    const treeCount = 60;
    const bushCount = 40;
    const rockCount = 30;
    const boulderCount = 10;

    for (let i = 0; i < treeCount; i++) {
      this.placeDecoration('tree', 40, 48, true);
    }
    for (let i = 0; i < bushCount; i++) {
      this.placeDecoration('bush', 24, 20, false);
    }
    for (let i = 0; i < rockCount; i++) {
      this.placeDecoration('rock', 24, 20, true);
    }
    for (let i = 0; i < boulderCount; i++) {
      this.placeDecoration('boulder', 36, 32, true);
    }
  }

  placeDecoration(key, w, h, solid) {
    for (let attempt = 0; attempt < 20; attempt++) {
      const col = 2 + Math.floor(Math.random() * (MAP_COLS - 4));
      const row = 2 + Math.floor(Math.random() * (MAP_ROWS - 4));
      if (this.collisionGrid[row][col] === 0 &&
          this.grid[row][col] !== TILE_WATER &&
          this.grid[row][col] !== TILE_PATH) {
        if (solid) this.collisionGrid[row][col] = 1;
        this.decorations.push({
          x: col * TILE_SIZE + TILE_SIZE / 2,
          y: row * TILE_SIZE + TILE_SIZE / 2,
          key,
          solid,
        });
        return;
      }
    }
  }

  addCrates() {
    for (let i = 0; i < CRATE_COUNT; i++) {
      for (let attempt = 0; attempt < 20; attempt++) {
        const col = 2 + Math.floor(Math.random() * (MAP_COLS - 4));
        const row = 2 + Math.floor(Math.random() * (MAP_ROWS - 4));
        if (this.collisionGrid[row][col] === 0 && this.grid[row][col] !== TILE_WATER) {
          this.crates.push({
            x: col * TILE_SIZE + TILE_SIZE / 2,
            y: row * TILE_SIZE + TILE_SIZE / 2,
          });
          break;
        }
      }
    }
  }

  addTorches() {
    for (let i = 0; i < TORCH_COUNT; i++) {
      for (let attempt = 0; attempt < 20; attempt++) {
        const col = 2 + Math.floor(Math.random() * (MAP_COLS - 4));
        const row = 2 + Math.floor(Math.random() * (MAP_ROWS - 4));
        if (this.collisionGrid[row][col] === 0) {
          this.torches.push({
            x: col * TILE_SIZE + TILE_SIZE / 2,
            y: row * TILE_SIZE + TILE_SIZE / 2,
          });
          break;
        }
      }
    }
  }

  findSpawnPoints() {
    for (let r = 2; r < MAP_ROWS - 2; r += 4) {
      for (let c = 2; c < MAP_COLS - 2; c += 4) {
        if (this.collisionGrid[r][c] === 0 && this.grid[r][c] !== TILE_WATER) {
          this.spawnPoints.push({
            x: c * TILE_SIZE + TILE_SIZE / 2,
            y: r * TILE_SIZE + TILE_SIZE / 2,
          });
        }
      }
    }
  }

  buildTilemap() {
    const scene = this.scene;

    const canvas = document.createElement('canvas');
    canvas.width = MAP_WIDTH;
    canvas.height = MAP_HEIGHT;
    const ctx = canvas.getContext('2d');

    for (let r = 0; r < MAP_ROWS; r++) {
      for (let c = 0; c < MAP_COLS; c++) {
        const tileIndex = this.grid[r][c];
        const key = TILE_KEYS[tileIndex];
        const src = scene.textures.get(key).getSourceImage();
        ctx.drawImage(src, c * TILE_SIZE, r * TILE_SIZE);
      }
    }

    if (scene.textures.exists('__ground')) scene.textures.remove('__ground');
    scene.textures.addCanvas('__ground', canvas);
    const ground = scene.add.image(MAP_WIDTH / 2, MAP_HEIGHT / 2, '__ground');
    ground.setDepth(0);

    return {
      buildings: this.buildings,
      decorations: this.decorations,
      crates: this.crates,
      torches: this.torches,
      spawnPoints: this.spawnPoints,
      collisionGrid: this.collisionGrid,
      grid: this.grid,
    };
  }
}
