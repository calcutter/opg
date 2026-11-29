import {
  MAP_TILES_H,
  MAP_TILES_W,
  TILE_INDICES,
  TILE_SIZE,
  WORLD_HEIGHT,
  WORLD_WIDTH,
} from '../config/constants';
import { BuildingFootprint, MapData, PickupType } from '../types/game';

interface BridgeInfo {
  row: number; // top row of 2-tile-tall bridge
  minCol: number;
  maxCol: number;
  westX: number;
  eastX: number;
  centerY: number;
}

const BUILDING_STYLES: ReadonlyArray<{ width: number; height: number }> = [
  { width: 192, height: 144 }, // 0: alpine cottage
  { width: 240, height: 168 }, // 1: village lodge
  { width: 160, height: 128 }, // 2: timber cabin
];

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function isMapWalkable(
  map: Pick<
    MapData,
    | 'tileSize'
    | 'widthTiles'
    | 'heightTiles'
    | 'worldWidth'
    | 'worldHeight'
    | 'groundLayer'
    | 'waterMask'
    | 'buildings'
    | 'boulders'
    | 'trees'
  >,
  worldX: number,
  worldY: number,
  padding = 20
): boolean {
  if (
    worldX < padding + map.tileSize * 2 ||
    worldX > map.worldWidth - padding - map.tileSize * 2 ||
    worldY < padding + map.tileSize * 2 ||
    worldY > map.worldHeight - padding - map.tileSize * 2
  ) {
    return false;
  }

  const minTx = Math.max(0, Math.floor((worldX - padding) / map.tileSize));
  const maxTx = Math.min(map.widthTiles - 1, Math.floor((worldX + padding) / map.tileSize));
  const minTy = Math.max(0, Math.floor((worldY - padding) / map.tileSize));
  const maxTy = Math.min(map.heightTiles - 1, Math.floor((worldY + padding) / map.tileSize));

  for (let ty = minTy; ty <= maxTy; ty++) {
    for (let tx = minTx; tx <= maxTx; tx++) {
      if (map.waterMask[ty][tx]) return false;
      if (map.groundLayer[ty][tx] === TILE_INDICES.ROCK_FLOOR) return false;
    }
  }

  for (const b of map.buildings) {
    const hw = b.width * 0.5 + padding;
    const hh = b.height * 0.5 + padding;
    if (Math.abs(worldX - b.x) < hw && Math.abs(worldY - b.y) < hh) {
      return false;
    }
  }

  for (const boulder of map.boulders) {
    const minDist = boulder.radius + padding;
    const dx = worldX - boulder.x;
    const dy = worldY - boulder.y;
    if (dx * dx + dy * dy < minDist * minDist) {
      return false;
    }
  }

  for (const tree of map.trees) {
    const trunkR = 16 * tree.scale + padding;
    const dx = worldX - tree.x;
    const dy = worldY - (tree.y + 10);
    if (dx * dx + dy * dy < trunkR * trunkR) {
      return false;
    }
  }

  return true;
}

export class MapGenerator {
  private rng: () => number = mulberry32(1);
  private map: MapData | null = null;
  private roadMask: boolean[][] = [];
  private plazaMask: boolean[][] = [];
  private bridges: BridgeInfo[] = [];

  public static generate(seed?: number): MapData {
    return new MapGenerator().generate(seed);
  }

  public isWalkable(worldX: number, worldY: number, padding = 20): boolean {
    if (!this.map) return false;
    return isMapWalkable(this.map, worldX, worldY, padding);
  }

  public generate(seed?: number): MapData {
    const resolvedSeed =
      typeof seed === 'number' && Number.isFinite(seed)
        ? seed >>> 0
        : (Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0;

    this.rng = mulberry32(resolvedSeed);
    this.bridges = [];

    const w = MAP_TILES_W;
    const h = MAP_TILES_H;

    const groundLayer: number[][] = Array.from({ length: h }, () =>
      new Array<number>(w).fill(TILE_INDICES.GRASS_0)
    );
    const waterMask: boolean[][] = Array.from({ length: h }, () =>
      new Array<boolean>(w).fill(false)
    );
    const bridgeMask: boolean[][] = Array.from({ length: h }, () =>
      new Array<boolean>(w).fill(false)
    );
    this.roadMask = Array.from({ length: h }, () => new Array<boolean>(w).fill(false));
    this.plazaMask = Array.from({ length: h }, () => new Array<boolean>(w).fill(false));

    const spawnTileX = 42 + this.randInt(-2, 2);
    const spawnTileY = 34 + this.randInt(-2, 2);
    const spawnX = (spawnTileX + 0.5) * TILE_SIZE;
    const spawnY = (spawnTileY + 0.5) * TILE_SIZE;

    const map: MapData = {
      tileSize: TILE_SIZE,
      widthTiles: w,
      heightTiles: h,
      worldWidth: WORLD_WIDTH,
      worldHeight: WORLD_HEIGHT,
      groundLayer,
      waterMask,
      bridgeMask,
      spawnX,
      spawnY,
      buildings: [],
      trees: [],
      shrubs: [],
      boulders: [],
      torches: [],
      crates: [],
      flashlightPos: { x: spawnX + 820, y: spawnY },
    };
    this.map = map;

    this.paintBaseTerrain(map);
    this.carveStream(map);
    this.buildBridges(map);
    this.paintCentralPlaza(map, spawnTileX, spawnTileY);
    this.paintRoads(map, spawnTileX, spawnTileY);
    this.placeBuildings(map);
    this.placeFlashlightLandmark(map);
    this.placeBoulders(map);
    this.placeTrees(map);
    this.placeShrubs(map);
    this.placeTorches(map);
    this.placeCrates(map);

    return map;
  }

  private randRange(min: number, max: number): number {
    return min + this.rng() * (max - min);
  }

  private randInt(min: number, max: number): number {
    return Math.floor(this.randRange(min, max + 1));
  }

  private paintBaseTerrain(map: MapData): void {
    const { widthTiles: w, heightTiles: h, groundLayer } = map;
    const p1 = this.randRange(0, Math.PI * 2);
    const p2 = this.randRange(0, Math.PI * 2);
    const p3 = this.randRange(0, Math.PI * 2);

    for (let ty = 0; ty < h; ty++) {
      for (let tx = 0; tx < w; tx++) {
        const edgeDist = Math.min(tx, w - 1 - tx, ty, h - 1 - ty);
        const borderNoise =
          Math.sin(tx * 0.35 + p1) * 0.75 + Math.cos(ty * 0.35 + p2) * 0.75;

        if (edgeDist < 2.2 + borderNoise) {
          groundLayer[ty][tx] = TILE_INDICES.ROCK_FLOOR;
          continue;
        }

        const n =
          Math.sin(tx * 0.14 + p1) * Math.cos(ty * 0.14 + p2) +
          0.5 * Math.sin((tx + ty) * 0.22 + p3);

        if (edgeDist < 7 && n < -0.15) {
          groundLayer[ty][tx] = TILE_INDICES.DARK_GRASS;
        } else if (n > 0.55) {
          groundLayer[ty][tx] = TILE_INDICES.MOSS_GRASS;
        } else if (n < -0.45) {
          groundLayer[ty][tx] = TILE_INDICES.DARK_GRASS;
        } else {
          const r = this.rng();
          if (r < 0.45) groundLayer[ty][tx] = TILE_INDICES.GRASS_0;
          else if (r < 0.72) groundLayer[ty][tx] = TILE_INDICES.GRASS_1;
          else if (r < 0.88) groundLayer[ty][tx] = TILE_INDICES.GRASS_2;
          else groundLayer[ty][tx] = TILE_INDICES.GRASS_3;
        }
      }
    }
  }

  private carveStream(map: MapData): void {
    const { widthTiles: w, heightTiles: h, groundLayer, waterMask } = map;
    const baseCol = Math.round(w * 0.62) + this.randInt(-2, 2);
    const phaseA = this.randRange(0, Math.PI * 2);
    const phaseB = this.randRange(0, Math.PI * 2);
    const widthPhase = this.randRange(0, Math.PI * 2);

    for (let ty = 0; ty < h; ty++) {
      const center =
        baseCol +
        Math.sin(ty * 0.105 + phaseA) * 5.2 +
        Math.sin(ty * 0.23 + phaseB) * 2.1;
      const clampedCenter = Math.max(57, Math.min(w - 22, center));
      const halfWidth = 1.15 + 0.38 * (0.5 + 0.5 * Math.sin(ty * 0.17 + widthPhase));

      const minX = Math.max(4, Math.floor(clampedCenter - halfWidth));
      const maxX = Math.min(w - 5, Math.ceil(clampedCenter + halfWidth));

      for (let tx = minX; tx <= maxX; tx++) {
        waterMask[ty][tx] = true;
        groundLayer[ty][tx] =
          (tx + ty) % 2 === 0 ? TILE_INDICES.WATER_0 : TILE_INDICES.WATER_1;
      }

      // Soften banks
      for (const bankX of [minX - 1, maxX + 1]) {
        if (bankX > 2 && bankX < w - 3 && !waterMask[ty][bankX]) {
          if (groundLayer[ty][bankX] !== TILE_INDICES.ROCK_FLOOR) {
            groundLayer[ty][bankX] =
              this.rng() < 0.55 ? TILE_INDICES.DIRT_EDGE : TILE_INDICES.MOSS_GRASS;
          }
        }
      }
    }
  }

  private buildBridges(map: MapData): void {
    const { widthTiles: w, groundLayer, waterMask, bridgeMask } = map;
    const bridgeCount = this.rng() < 0.45 ? 3 : 4;
    const candidateRows =
      bridgeCount === 3
        ? [15 + this.randInt(-2, 2), 34 + this.randInt(-2, 2), 53 + this.randInt(-2, 2)]
        : [
            12 + this.randInt(-1, 2),
            27 + this.randInt(-1, 1),
            41 + this.randInt(-1, 1),
            55 + this.randInt(-2, 1),
          ];

    for (const row of candidateRows) {
      let minCol = w;
      let maxCol = 0;

      for (let r = row; r <= row + 1; r++) {
        for (let tx = 0; tx < w; tx++) {
          if (waterMask[r][tx]) {
            if (tx < minCol) minCol = tx;
            if (tx > maxCol) maxCol = tx;
          }
        }
      }

      if (minCol > maxCol) continue;

      const startCol = Math.max(4, minCol - 1);
      const endCol = Math.min(w - 5, maxCol + 1);

      for (let r = row; r <= row + 1; r++) {
        for (let tx = startCol; tx <= endCol; tx++) {
          waterMask[r][tx] = false;
          bridgeMask[r][tx] = true;
          groundLayer[r][tx] = TILE_INDICES.BRIDGE_H;
        }
        // Dirt approaches on both banks
        for (let d = 1; d <= 2; d++) {
          const left = startCol - d;
          const right = endCol + d;
          if (left > 2 && !waterMask[r][left]) {
            groundLayer[r][left] = this.rng() < 0.5 ? TILE_INDICES.DIRT_0 : TILE_INDICES.DIRT_1;
            this.roadMask[r][left] = true;
          }
          if (right < w - 3 && !waterMask[r][right]) {
            groundLayer[r][right] = this.rng() < 0.5 ? TILE_INDICES.DIRT_0 : TILE_INDICES.DIRT_1;
            this.roadMask[r][right] = true;
          }
        }
      }

      this.bridges.push({
        row,
        minCol: startCol,
        maxCol: endCol,
        westX: (startCol - 1) * TILE_SIZE,
        eastX: (endCol + 2) * TILE_SIZE,
        centerY: (row + 1) * TILE_SIZE,
      });
    }
  }

  private paintCentralPlaza(map: MapData, cx: number, cy: number): void {
    const { widthTiles: w, heightTiles: h, groundLayer, waterMask, bridgeMask } = map;
    const radius = 4.6;

    for (let ty = cy - 6; ty <= cy + 6; ty++) {
      for (let tx = cx - 6; tx <= cx + 6; tx++) {
        if (tx < 3 || tx >= w - 3 || ty < 3 || ty >= h - 3) continue;
        if (waterMask[ty][tx] || bridgeMask[ty][tx]) continue;

        const d = Math.hypot(tx - cx, ty - cy);
        if (d <= radius) {
          groundLayer[ty][tx] =
            (tx + ty) % 2 === 0
              ? TILE_INDICES.COBBLE_0
              : this.rng() < 0.7
                ? TILE_INDICES.COBBLE_1
                : TILE_INDICES.COBBLE_0;
          this.plazaMask[ty][tx] = true;
        } else if (d <= radius + 1.15) {
          groundLayer[ty][tx] = TILE_INDICES.DIRT_EDGE;
          this.plazaMask[ty][tx] = true;
        }
      }
    }
  }

  private paintRoads(map: MapData, cx: number, cy: number): void {
    const { widthTiles: w, heightTiles: h } = map;

    // Connect plaza to each bridge west bank, and extend east bank into eastern village
    for (const bridge of this.bridges) {
      const westCol = Math.max(5, bridge.minCol - 2);
      const eastCol = Math.min(w - 6, bridge.maxCol + 2);
      this.carveRoad(map, cx, cy, westCol, bridge.row);
      const eastTargetX = Math.min(w - 9, eastCol + this.randInt(14, 22));
      const eastTargetY = Math.max(8, Math.min(h - 9, bridge.row + this.randInt(-4, 4)));
      this.carveRoad(map, eastCol, bridge.row, eastTargetX, eastTargetY);
    }

    // Connect eastern bridge exits with a north-south eastern village lane
    if (this.bridges.length >= 2) {
      const first = this.bridges[0];
      const last = this.bridges[this.bridges.length - 1];
      const eastLaneCol = Math.min(w - 14, Math.max(first.maxCol, last.maxCol) + 10);
      this.carveRoad(map, eastLaneCol, first.row, eastLaneCol, last.row);
    }

    // Radiating roads to western, northern, and southern outskirts
    this.carveRoad(map, cx, cy, 13, cy + this.randInt(-4, 4));
    this.carveRoad(map, cx, cy, 18, 14 + this.randInt(-2, 3));
    this.carveRoad(map, cx, cy, 18, h - 14 + this.randInt(-3, 2));
    this.carveRoad(map, cx, cy, cx + this.randInt(-5, 4), 10);
    this.carveRoad(map, cx, cy, cx + this.randInt(-5, 4), h - 11);
  }

  private carveRoad(
    map: MapData,
    x0: number,
    y0: number,
    x1: number,
    y1: number
  ): void {
    const { widthTiles: w, heightTiles: h, groundLayer, waterMask, bridgeMask } = map;
    const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) * 2 + 1;
    const wobbleAmp = Math.min(2.2, steps * 0.03);
    const wobbleFreq = this.randRange(0.08, 0.14);

    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const sinOff = Math.sin(t * Math.PI) * Math.sin(i * wobbleFreq) * wobbleAmp;
      const fx = x0 + (x1 - x0) * t + (Math.abs(y1 - y0) > Math.abs(x1 - x0) ? sinOff : 0);
      const fy = y0 + (y1 - y0) * t + (Math.abs(x1 - x0) >= Math.abs(y1 - y0) ? sinOff : 0);

      const tx = Math.round(fx);
      const ty = Math.round(fy);

      for (let dy = 0; dy <= 1; dy++) {
        for (let dx = 0; dx <= 1; dx++) {
          const rx = tx + dx;
          const ry = ty + dy;
          if (rx < 3 || rx >= w - 3 || ry < 3 || ry >= h - 3) continue;
          if (waterMask[ry][rx] || bridgeMask[ry][rx] || this.plazaMask[ry][rx]) continue;
          if (groundLayer[ry][rx] === TILE_INDICES.ROCK_FLOOR) continue;

          groundLayer[ry][rx] =
            this.rng() < 0.6 ? TILE_INDICES.DIRT_0 : TILE_INDICES.DIRT_1;
          this.roadMask[ry][rx] = true;
        }
      }
    }
  }

  private placeBuildings(map: MapData): void {
    const targetCount = this.randInt(9, 12);
    const eastMinTarget = 3;
    let eastPlaced = 0;

    // Try placing eastern village cottages first so both banks feel inhabited
    for (let attempt = 0; attempt < 260 && map.buildings.length < targetCount; attempt++) {
      const forceEast = eastPlaced < eastMinTarget;
      const style = this.randInt(0, BUILDING_STYLES.length - 1);
      const { width, height } = BUILDING_STYLES[style];

      const x = forceEast
        ? this.randRange(map.worldWidth * 0.68, map.worldWidth - 340)
        : this.randRange(320, map.worldWidth - 340);
      const y = this.randRange(280, map.worldHeight - 280);

      if (!this.canPlaceBuilding(map, x, y, width, height)) continue;

      const footprint: BuildingFootprint = { x, y, width, height, style };
      map.buildings.push(footprint);
      if (x > map.worldWidth * 0.65) {
        eastPlaced++;
      }

      // Paint a small dirt yard/porch south of the building
      const porchTx = Math.floor(x / TILE_SIZE);
      const porchTy = Math.floor((y + height * 0.5 + 16) / TILE_SIZE);
      for (let dy = 0; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const rx = porchTx + dx;
          const ry = porchTy + dy;
          if (
            rx > 3 &&
            rx < map.widthTiles - 4 &&
            ry > 3 &&
            ry < map.heightTiles - 4 &&
            !map.waterMask[ry][rx] &&
            !map.bridgeMask[ry][rx] &&
            map.groundLayer[ry][rx] !== TILE_INDICES.ROCK_FLOOR
          ) {
            map.groundLayer[ry][rx] = TILE_INDICES.DIRT_EDGE;
          }
        }
      }
    }
  }

  private canPlaceBuilding(
    map: MapData,
    x: number,
    y: number,
    width: number,
    height: number
  ): boolean {
    // Keep central spawn plaza open
    const spawnDist = Math.hypot(x - map.spawnX, y - map.spawnY);
    if (spawnDist < 310 + Math.max(width, height) * 0.5) {
      return false;
    }

    // Keep clear of bridge entrances
    for (const bridge of this.bridges) {
      if (
        Math.hypot(x - bridge.westX, y - bridge.centerY) < 180 ||
        Math.hypot(x - bridge.eastX, y - bridge.centerY) < 180
      ) {
        return false;
      }
    }

    // Keep clear of other buildings with generous walkable lanes
    for (const other of map.buildings) {
      const minDx = (width + other.width) * 0.5 + 104;
      const minDy = (height + other.height) * 0.5 + 96;
      if (Math.abs(x - other.x) < minDx && Math.abs(y - other.y) < minDy) {
        return false;
      }
    }

    // Ensure tiles under footprint + margin are dry, non-rock, non-bridge
    const margin = 52;
    const minTx = Math.floor((x - width * 0.5 - margin) / TILE_SIZE);
    const maxTx = Math.floor((x + width * 0.5 + margin) / TILE_SIZE);
    const minTy = Math.floor((y - height * 0.5 - margin) / TILE_SIZE);
    const maxTy = Math.floor((y + height * 0.5 + margin) / TILE_SIZE);

    if (
      minTx < 4 ||
      maxTx >= map.widthTiles - 4 ||
      minTy < 4 ||
      maxTy >= map.heightTiles - 4
    ) {
      return false;
    }

    for (let ty = minTy; ty <= maxTy; ty++) {
      for (let tx = minTx; tx <= maxTx; tx++) {
        if (map.waterMask[ty][tx] || map.bridgeMask[ty][tx] || this.plazaMask[ty][tx]) {
          return false;
        }
        if (map.groundLayer[ty][tx] === TILE_INDICES.ROCK_FLOOR) {
          return false;
        }
      }
    }

    return true;
  }

  private placeFlashlightLandmark(map: MapData): void {
    // Prefer an intriguing spot ~720-1080px from spawn (across a bridge or beside an outer cottage)
    const candidates: Array<{ x: number; y: number; priority: number }> = [];

    // Candidate spots near outer buildings within 700..1100px of spawn
    for (const b of map.buildings) {
      const spots = [
        { x: b.x, y: b.y + b.height * 0.5 + 52 },
        { x: b.x - b.width * 0.5 - 52, y: b.y },
        { x: b.x + b.width * 0.5 + 52, y: b.y },
      ];
      for (const s of spots) {
        const d = Math.hypot(s.x - map.spawnX, s.y - map.spawnY);
        if (d >= 700 && d <= 1100 && this.isWalkable(s.x, s.y, 38)) {
          const acrossStream = s.x > map.worldWidth * 0.62 ? 2 : 1;
          candidates.push({ x: s.x, y: s.y, priority: acrossStream });
        }
      }
    }

    // Candidate spots just across bridges
    for (const bridge of this.bridges) {
      const s = { x: bridge.eastX + 96, y: bridge.centerY + this.randRange(-48, 48) };
      const d = Math.hypot(s.x - map.spawnX, s.y - map.spawnY);
      if (d >= 700 && d <= 1150 && this.isWalkable(s.x, s.y, 38)) {
        candidates.push({ x: s.x, y: s.y, priority: 3 });
      }
    }

    if (candidates.length > 0) {
      candidates.sort((a, b) => b.priority - a.priority);
      const topSlice = candidates.slice(0, Math.min(3, candidates.length));
      const pick = topSlice[this.randInt(0, topSlice.length - 1)];
      map.flashlightPos = { x: pick.x, y: pick.y };
      return;
    }

    // Fallback radial search at 750..1050px
    for (let attempt = 0; attempt < 120; attempt++) {
      const angle = this.randRange(0, Math.PI * 2);
      const dist = this.randRange(720, 1080);
      const fx = map.spawnX + Math.cos(angle) * dist;
      const fy = map.spawnY + Math.sin(angle) * dist;
      if (this.isWalkable(fx, fy, 40)) {
        map.flashlightPos = { x: fx, y: fy };
        return;
      }
    }
  }

  private placeBoulders(map: MapData): void {
    const targetCount = this.randInt(26, 34);

    for (let attempt = 0; attempt < 500 && map.boulders.length < targetCount; attempt++) {
      const nearEdge = this.rng() < 0.55;
      let x: number;
      let y: number;

      if (nearEdge) {
        const side = this.randInt(0, 3);
        if (side === 0) {
          x = this.randRange(180, map.worldWidth - 180);
          y = this.randRange(160, 420);
        } else if (side === 1) {
          x = this.randRange(180, map.worldWidth - 180);
          y = this.randRange(map.worldHeight - 420, map.worldHeight - 160);
        } else if (side === 2) {
          x = this.randRange(160, 440);
          y = this.randRange(180, map.worldHeight - 180);
        } else {
          x = this.randRange(map.worldWidth - 440, map.worldWidth - 160);
          y = this.randRange(180, map.worldHeight - 180);
        }
      } else {
        x = this.randRange(240, map.worldWidth - 240);
        y = this.randRange(240, map.worldHeight - 240);
      }

      const radius = this.randRange(22, 33);
      if (!this.isWalkable(x, y, radius + 16)) continue;
      if (Math.hypot(x - map.spawnX, y - map.spawnY) < 340) continue;
      if (Math.hypot(x - map.flashlightPos.x, y - map.flashlightPos.y) < 110) continue;

      const tx = Math.floor(x / TILE_SIZE);
      const ty = Math.floor(y / TILE_SIZE);
      if (this.roadMask[ty]?.[tx] || this.plazaMask[ty]?.[tx] || map.bridgeMask[ty]?.[tx]) {
        continue;
      }

      let blockedByBridge = false;
      for (const b of this.bridges) {
        if (
          Math.hypot(x - b.westX, y - b.centerY) < 130 ||
          Math.hypot(x - b.eastX, y - b.centerY) < 130
        ) {
          blockedByBridge = true;
          break;
        }
      }
      if (blockedByBridge) continue;

      map.boulders.push({
        x,
        y,
        variant: this.randInt(0, 1),
        radius,
      });
    }
  }

  private placeTrees(map: MapData): void {
    const targetCount = this.randInt(96, 126);

    for (let attempt = 0; attempt < 1600 && map.trees.length < targetCount; attempt++) {
      // Bias slightly toward outer forest rings while still dotting village clearings
      let x = this.randRange(160, map.worldWidth - 160);
      let y = this.randRange(160, map.worldHeight - 160);

      const distToCenter = Math.hypot(x - map.spawnX, y - map.spawnY);
      if (distToCenter < 330) continue;
      if (distToCenter < 700 && this.rng() < 0.55) continue;

      if (Math.hypot(x - map.flashlightPos.x, y - map.flashlightPos.y) < 95) continue;

      const tx = Math.floor(x / TILE_SIZE);
      const ty = Math.floor(y / TILE_SIZE);
      if (
        this.roadMask[ty]?.[tx] ||
        this.plazaMask[ty]?.[tx] ||
        map.bridgeMask[ty]?.[tx] ||
        map.waterMask[ty]?.[tx]
      ) {
        continue;
      }

      if (!this.isWalkable(x, y, 42)) continue;

      let tooClose = false;
      for (const t of map.trees) {
        const dx = x - t.x;
        const dy = y - t.y;
        if (dx * dx + dy * dy < 78 * 78) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;

      let nearBridge = false;
      for (const b of this.bridges) {
        if (
          Math.hypot(x - b.westX, y - b.centerY) < 115 ||
          Math.hypot(x - b.eastX, y - b.centerY) < 115
        ) {
          nearBridge = true;
          break;
        }
      }
      if (nearBridge) continue;

      map.trees.push({
        x,
        y,
        variant: this.randInt(0, 2),
        scale: this.randRange(0.86, 1.24),
      });
    }
  }

  private placeShrubs(map: MapData): void {
    const targetCount = this.randInt(74, 96);

    for (let attempt = 0; attempt < 1100 && map.shrubs.length < targetCount; attempt++) {
      let x: number;
      let y: number;

      // Cluster ~40% of shrubs near existing trees for lush forest undergrowth
      if (map.trees.length > 0 && this.rng() < 0.4) {
        const host = map.trees[this.randInt(0, map.trees.length - 1)];
        const ang = this.randRange(0, Math.PI * 2);
        const dist = this.randRange(46, 86);
        x = host.x + Math.cos(ang) * dist;
        y = host.y + Math.sin(ang) * dist;
      } else {
        x = this.randRange(180, map.worldWidth - 180);
        y = this.randRange(180, map.worldHeight - 180);
      }

      if (Math.hypot(x - map.spawnX, y - map.spawnY) < 250) continue;
      if (Math.hypot(x - map.flashlightPos.x, y - map.flashlightPos.y) < 72) continue;

      const tx = Math.floor(x / TILE_SIZE);
      const ty = Math.floor(y / TILE_SIZE);
      if (
        tx < 3 ||
        tx >= map.widthTiles - 3 ||
        ty < 3 ||
        ty >= map.heightTiles - 3
      ) {
        continue;
      }
      if (
        this.roadMask[ty][tx] ||
        this.plazaMask[ty][tx] ||
        map.bridgeMask[ty][tx] ||
        map.waterMask[ty][tx]
      ) {
        continue;
      }

      if (!this.isWalkable(x, y, 22)) continue;

      let overlap = false;
      for (const s of map.shrubs) {
        const dx = x - s.x;
        const dy = y - s.y;
        if (dx * dx + dy * dy < 44 * 44) {
          overlap = true;
          break;
        }
      }
      if (overlap) continue;

      map.shrubs.push({
        x,
        y,
        variant: this.randInt(0, 1),
      });
    }
  }

  private placeTorches(map: MapData): void {
    const targetCount = this.randInt(19, 24);

    const tryAddTorch = (x: number, y: number, minSpacing: number): boolean => {
      if (!this.isWalkable(x, y, 18)) return false;
      for (const t of map.torches) {
        if (Math.hypot(x - t.x, y - t.y) < minSpacing) return false;
      }
      map.torches.push({ x, y });
      return true;
    };

    // 1. Two guaranteed lit torches framing the central spawn plaza
    const plazaOffsets = [
      { dx: -168, dy: -136 },
      { dx: 168, dy: 136 },
      { dx: 168, dy: -136 },
      { dx: -168, dy: 136 },
    ];
    let plazaTorches = 0;
    for (const off of plazaOffsets) {
      if (plazaTorches >= 2) break;
      if (tryAddTorch(map.spawnX + off.dx, map.spawnY + off.dy, 140)) {
        plazaTorches++;
      }
    }

    // 2. One glowing beacon torch right beside the flashlight landmark
    for (let attempt = 0; attempt < 24; attempt++) {
      const ang = (attempt / 24) * Math.PI * 2;
      const dist = 76;
      if (
        tryAddTorch(
          map.flashlightPos.x + Math.cos(ang) * dist,
          map.flashlightPos.y + Math.sin(ang) * dist,
          120
        )
      ) {
        break;
      }
    }

    // 3. Bridge entrance torches
    for (const bridge of this.bridges) {
      if (map.torches.length >= targetCount) break;
      tryAddTorch(bridge.westX - 18, bridge.centerY - 56, 220);
      if (map.torches.length >= targetCount) break;
      tryAddTorch(bridge.eastX + 18, bridge.centerY + 56, 220);
    }

    // 4. Cottage doorway torches
    for (const b of map.buildings) {
      if (map.torches.length >= targetCount) break;
      const porchX = b.x + (this.rng() < 0.5 ? -44 : 44);
      const porchY = b.y + b.height * 0.5 + 26;
      tryAddTorch(porchX, porchY, 260);
    }

    // 5. Fill remaining torches along roads & clearings for warm guidance pockets
    for (let attempt = 0; attempt < 400 && map.torches.length < targetCount; attempt++) {
      const tx = this.randInt(6, map.widthTiles - 7);
      const ty = this.randInt(6, map.heightTiles - 7);
      if (!this.roadMask[ty][tx] && attempt < 240) continue;

      const x = (tx + 0.5) * TILE_SIZE + this.randRange(-28, 28);
      const y = (ty + 0.5) * TILE_SIZE + this.randRange(-28, 28);
      tryAddTorch(x, y, 270);
    }
  }

  private placeCrates(map: MapData): void {
    const targetCount = this.randInt(30, 35);

    const canPlaceCrate = (x: number, y: number, minCrateSpacing = 62): boolean => {
      if (!this.isWalkable(x, y, 24)) return false;
      if (Math.hypot(x - map.spawnX, y - map.spawnY) < 130) return false;
      if (Math.hypot(x - map.flashlightPos.x, y - map.flashlightPos.y) < 70) return false;

      for (const t of map.torches) {
        if (Math.hypot(x - t.x, y - t.y) < 42) return false;
      }
      for (const c of map.crates) {
        if (Math.hypot(x - c.x, y - c.y) < minCrateSpacing) return false;
      }
      return true;
    };

    const placeRadialCrate = (
      minDist: number,
      maxDist: number,
      guaranteedLoot?: PickupType
    ): boolean => {
      for (let attempt = 0; attempt < 180; attempt++) {
        const ang = this.randRange(0, Math.PI * 2);
        const dist = this.randRange(minDist, maxDist);
        const x = map.spawnX + Math.cos(ang) * dist;
        const y = map.spawnY + Math.sin(ang) * dist;
        if (canPlaceCrate(x, y)) {
          map.crates.push({ x, y, guaranteedLoot });
          return true;
        }
      }
      return false;
    };

    // 1. Two starter crates near the central plaza
    placeRadialCrate(165, 250, 'ammo_handgun');
    placeRadialCrate(175, 265, undefined);

    // 2. Guaranteed handgun crate near central village (~450-750px from spawn)
    placeRadialCrate(450, 740, 'handgun');

    // 3. Guaranteed shotgun crate in mid-village (~800-1350px from spawn)
    placeRadialCrate(800, 1320, 'shotgun');

    // 4. Bonus guaranteed supply crates scattered around village
    const bonusGuaranteed: PickupType[] = [
      'medkit',
      'medkit',
      'ammo_handgun',
      'ammo_shotgun',
      'ammo_handgun',
      'ammo_shotgun',
    ];
    let bonusIdx = 0;

    // 5. Place crates near buildings first (feels authentic — supply crates outside cottages)
    for (const b of map.buildings) {
      if (map.crates.length >= targetCount) break;
      const spots = [
        { x: b.x - b.width * 0.5 - 32, y: b.y + this.randRange(-36, 36) },
        { x: b.x + b.width * 0.5 + 32, y: b.y + this.randRange(-36, 36) },
        { x: b.x + this.randRange(-48, 48), y: b.y + b.height * 0.5 + 34 },
      ];
      for (const s of spots) {
        if (map.crates.length >= targetCount) break;
        if (this.rng() < 0.65 && canPlaceCrate(s.x, s.y, 72)) {
          const loot =
            bonusIdx < bonusGuaranteed.length ? bonusGuaranteed[bonusIdx++] : undefined;
          map.crates.push({ x: s.x, y: s.y, guaranteedLoot: loot });
        }
      }
    }

    // 6. Scatter remaining crates along paths and woods
    for (let attempt = 0; attempt < 600 && map.crates.length < targetCount; attempt++) {
      const x = this.randRange(260, map.worldWidth - 260);
      const y = this.randRange(260, map.worldHeight - 260);
      if (!canPlaceCrate(x, y, 88)) continue;

      const loot =
        bonusIdx < bonusGuaranteed.length ? bonusGuaranteed[bonusIdx++] : undefined;
      map.crates.push({ x, y, guaranteedLoot: loot });
    }
  }
}
