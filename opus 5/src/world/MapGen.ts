import { MAP_W, MAP_H, TILE, WORLD_W, WORLD_H, CRATE, TORCH } from '../config';
import { Rng, ValueNoise } from '../core/Rng';
import { Terrain } from '../core/types';
import type { MapData, PropSpec, CrateSpec, TorchSpec, LootKind } from '../core/types';
import { propMeta } from '../core/Assets';
import { AStar } from './PathFind';
import { SpaceHash } from './SpaceHash';

/**
 * Procedurally generates the mountain village.
 *
 * OWNER: agent A3. Pipeline, in order:
 *   1. elevation + moisture value-noise -> Terrain per tile (grass / dirt / rocky / snow)
 *   2. a meandering stream from the north edge to the south-east with mud banks and
 *      2 bridges, marked WaterDeep (blocked) in the middle and WaterShallow at the edges
 *   3. 6-10 buildings on flattened plots, with footprints written into `blocked`
 *   4. a dirt/gravel path network linking the plots
 *   5. scattered trees / shrubs / rocks / boulders / fences / props (Poisson-disc,
 *      never on paths, plots or water), with `body` filled in from the manifest
 *   6. crates (CRATE.count) and torches (TORCH.count), with the guaranteed weapon crates
 *   7. a reachability flood-fill from playerSpawn; clear anything unreachable
 *
 * Fully deterministic for a given seed: every random draw comes from the seeded Rng and
 * the two seeded ValueNoise fields, and nothing reads the clock or Math.random.
 */

const N_TILES = MAP_W * MAP_H;
/** Tiles of unwalkable rock around the rim so nothing can leave the map. */
const BORDER = 2;

interface Rect { x: number; y: number; w: number; h: number }
interface Pt { x: number; y: number }

function clamp01(v: number): number { return v < 0 ? 0 : v > 1 ? 1 : v; }
function clamp(v: number, a: number, b: number): number { return v < a ? a : v > b ? b : v; }

/** World-space collision rect for a prop whose manifest `body` is [cx, cy, w, h] in image px. */
export function bodyRectFor(key: string, x: number, y: number): Rect | null {
  const m = propMeta(key);
  if (!m?.body) return null;
  const [ox, oy] = m.origin as [number, number];
  const [bx, by, bw, bh] = m.body;
  return {
    x: x - m.w * ox + bx - bw / 2,
    y: y - m.h * oy + by - bh / 2,
    w: bw,
    h: bh,
  };
}

/** Footprint of a prop in tile space, inflated by `pad` tiles. */
function tileRect(r: Rect, pad = 0): { x0: number; y0: number; x1: number; y1: number } {
  return {
    x0: Math.floor(r.x / TILE) - pad,
    y0: Math.floor(r.y / TILE) - pad,
    x1: Math.floor((r.x + r.w - 1) / TILE) + pad,
    y1: Math.floor((r.y + r.h - 1) / TILE) + pad,
  };
}

function rectsOverlap(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

class Generator {
  readonly seed: number;
  private rng: Rng;
  private nElev: ValueNoise;
  private nMoist: ValueNoise;
  private nWarp: ValueNoise;
  private nForest: ValueNoise;

  terrain = new Uint8Array(N_TILES);
  blocked = new Uint8Array(N_TILES);
  open = new Uint8Array(N_TILES);
  /** 0 = land, 1 = shallow, 2 = deep. */
  private water = new Uint8Array(N_TILES);
  /** 1 = inside a building plot (no scatter, no crates). */
  private plot = new Uint8Array(N_TILES);
  /** 1 = painted gravel path. */
  private pathMask = new Uint8Array(N_TILES);
  /** 1 = walkable bridge deck over water. */
  private deck = new Uint8Array(N_TILES);
  /** 1 = a prop footprint the path network must route around. */
  private noPath = new Uint8Array(N_TILES);
  /** BFS distance in tiles to the nearest water tile, capped at 60. */
  private distWater = new Uint8Array(N_TILES);
  private elev = new Float32Array(N_TILES);

  props: PropSpec[] = [];
  buildings: PropSpec[] = [];
  bridges: PropSpec[] = [];
  torches: TorchSpec[] = [];
  crates: CrateSpec[] = [];
  playerSpawn: Pt = { x: WORLD_W / 2, y: WORLD_H / 2 };
  villageCenter: Pt = { x: WORLD_W / 2, y: WORLD_H / 2 };

  private plotRects: Rect[] = [];
  private pathNodes: Pt[] = [];
  private churchAt: Pt | null = null;
  /** Spacing accelerator for the scatter pass. */
  private space = new SpaceHash(64);

  constructor(seed: number) {
    this.seed = seed >>> 0;
    this.rng = new Rng(this.seed);
    this.nElev = new ValueNoise((this.seed ^ 0x9e3779b9) >>> 0);
    this.nMoist = new ValueNoise((this.seed ^ 0x85ebca6b) >>> 0);
    this.nWarp = new ValueNoise((this.seed ^ 0xc2b2ae35) >>> 0);
    this.nForest = new ValueNoise((this.seed ^ 0x27d4eb2f) >>> 0);
  }

  private i(tx: number, ty: number): number { return ty * MAP_W + tx; }
  private inBounds(tx: number, ty: number, pad = 0): boolean {
    return tx >= pad && ty >= pad && tx < MAP_W - pad && ty < MAP_H - pad;
  }

  run(): MapData {
    this.terrainPass();
    this.streamPass();
    this.waterDistancePass();
    this.villagePass();
    this.pathPass();
    this.scatterPass();
    this.spawnPass();
    this.cratePass();
    this.torchPass();
    this.reachabilityPass();

    return {
      seed: this.seed,
      width: MAP_W,
      height: MAP_H,
      terrain: this.terrain,
      blocked: this.blocked,
      open: this.open,
      props: this.props,
      buildings: this.buildings,
      bridges: this.bridges,
      torches: this.torches,
      crates: this.crates,
      playerSpawn: this.playerSpawn,
      villageCenter: this.villageCenter,
    };
  }

  // ───────────────────────────────── 1. terrain ─────────────────────────────────

  /**
   * Value-noise elevation (biased high to the north so the map reads as the floor of an
   * alpine valley) plus a moisture field. Thresholds are taken from percentiles of the
   * actual fields rather than hard-coded, so every seed gets a similar balance of snow,
   * scree and meadow instead of occasionally coming out all one biome.
   */
  private terrainPass(): void {
    const moist = new Float32Array(N_TILES);
    const phase = this.rng.float(0, 64);

    for (let ty = 0; ty < MAP_H; ty++) {
      for (let tx = 0; tx < MAP_W; tx++) {
        const wx = tx * 0.042 + phase;
        const wy = ty * 0.042 + phase;
        const warp = this.nWarp.fbm(wx * 0.45, wy * 0.45, 2) - 0.5;
        let e = this.nElev.fbm(wx + warp * 0.9, wy + warp * 0.9, 5);
        // Valley profile: high ground north, and a rim along east/west edges.
        const north = Math.pow(1 - ty / (MAP_H - 1), 1.7);
        const ex = Math.abs(tx - MAP_W / 2) / (MAP_W / 2);
        const rim = Math.pow(ex, 3.2);
        e = e * 0.56 + north * 0.33 + rim * 0.11;
        this.elev[this.i(tx, ty)] = e;
        moist[this.i(tx, ty)] = this.nMoist.fbm(wx * 1.35 + 37, wy * 1.35 + 91, 4);
      }
    }

    // Slope magnitude, for scree on steep ground.
    const slope = new Float32Array(N_TILES);
    for (let ty = 0; ty < MAP_H; ty++) {
      for (let tx = 0; tx < MAP_W; tx++) {
        const id = this.i(tx, ty);
        const e = this.elev[id];
        let s = 0;
        if (tx > 0) s = Math.max(s, Math.abs(e - this.elev[id - 1]));
        if (tx < MAP_W - 1) s = Math.max(s, Math.abs(e - this.elev[id + 1]));
        if (ty > 0) s = Math.max(s, Math.abs(e - this.elev[id - MAP_W]));
        if (ty < MAP_H - 1) s = Math.max(s, Math.abs(e - this.elev[id + MAP_W]));
        slope[id] = s;
      }
    }

    const pctOf = (src: Float32Array, p: number): number => {
      const sample: number[] = [];
      for (let k = 0; k < src.length; k += 7) sample.push(src[k]);
      sample.sort((a, b) => a - b);
      return sample[clamp(Math.floor(p * sample.length), 0, sample.length - 1)];
    };

    const snowLine = pctOf(this.elev, 0.88);
    const screeLine = pctOf(this.elev, 0.82);
    const steep = pctOf(slope, 0.945);
    const dryLine = pctOf(moist, 0.21);

    for (let ty = 0; ty < MAP_H; ty++) {
      for (let tx = 0; tx < MAP_W; tx++) {
        const id = this.i(tx, ty);
        const e = this.elev[id];
        const m = moist[id];
        // Dither the snow line with a little noise so it isn't a contour line.
        const jitter = (this.nWarp.raw(tx * 0.3, ty * 0.3) - 0.5) * 0.022;
        // Snow needs steadily more height the further south you go, so it caps the
        // northern ridge instead of appearing as stray patches on the valley floor.
        const snowHere = snowLine + (ty / (MAP_H - 1)) * 0.085;
        let t: Terrain;
        if (e + jitter > snowHere) t = Terrain.Snow;
        else if (slope[id] > steep) t = Terrain.Rocky;
        else if (e + jitter > screeLine) t = Terrain.Rocky;
        else if (m < dryLine) t = Terrain.Dirt;
        else t = Terrain.Grass;
        this.terrain[id] = t;
        this.open[id] = 1;
      }
    }

    // Impassable rim.
    for (let ty = 0; ty < MAP_H; ty++) {
      for (let tx = 0; tx < MAP_W; tx++) {
        if (tx >= BORDER && ty >= BORDER && tx < MAP_W - BORDER && ty < MAP_H - BORDER) continue;
        const id = this.i(tx, ty);
        this.terrain[id] = ty < MAP_H * 0.35 ? Terrain.Snow : Terrain.Rocky;
        this.blocked[id] = 1;
        this.open[id] = 0;
      }
    }
  }

  // ───────────────────────────────── 2. stream ─────────────────────────────────

  /**
   * A random walk with momentum from the north edge to the south-east, sine-perturbed.
   * Radius dips at the two chosen bridge sites so a 3-tile bridge sprite always spans the
   * deep water there.
   */
  private streamPass(): void {
    const rng = this.rng;
    const start = rng.float(MAP_W * 0.16, MAP_W * 0.44);
    const target = { x: MAP_W * rng.float(0.78, 0.94), y: MAP_H + 4 };
    const phase = rng.float(0, Math.PI * 2);
    const wobble = rng.float(0.075, 0.125);

    const pts: { x: number; y: number; dir: number }[] = [];
    let x = start;
    let y = -1;
    // Head for the mouth from the first step so the source doesn't start with a hard corner.
    let dir = Math.atan2(target.y - y, target.x - x);
    const MIN_SIN = 0.3;
    const loDir = Math.asin(MIN_SIN);
    const hiDir = Math.PI - loDir;

    for (let step = 0; step < 1200 && y < MAP_H + 2; step++) {
      const want = Math.atan2(target.y - y, target.x - x);
      let d = want - dir;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      dir += d * 0.04;
      dir += Math.sin(y * wobble + phase) * 0.075 + rng.float(-0.05, 0.05);
      dir = clamp(dir, loDir, hiDir);
      x = clamp(x + Math.cos(dir), BORDER + 3, MAP_W - BORDER - 4);
      y += Math.sin(dir);
      pts.push({ x, y, dir });
    }

    // Two bridge sites, well separated and away from the map edges.
    const usable = pts.filter((p) => p.y > 14 && p.y < MAP_H - 16);
    const sites: number[] = [];
    if (usable.length > 20) {
      const a = usable[Math.floor(usable.length * this.rng.float(0.18, 0.34))];
      const b = usable[Math.floor(usable.length * this.rng.float(0.62, 0.84))];
      sites.push(pts.indexOf(a), pts.indexOf(b));
    }

    // Radius per point, with a dip near each bridge.
    const baseR = rng.float(1.15, 1.75);
    const rad = pts.map((p, k) => {
      let r = baseR + Math.sin(k * 0.08 + phase) * 0.4 + (this.nWarp.raw(p.x * 0.2, p.y * 0.2) - 0.5) * 0.5;
      for (const s of sites) {
        const f = clamp01(1 - Math.abs(k - s) / 8);
        r = r * (1 - f) + 0.82 * f;
      }
      return clamp(r, 0.8, 2.2);
    });

    for (let k = 0; k < pts.length; k++) {
      const p = pts[k];
      const r = rad[k];
      const span = Math.ceil(r + 2.4);
      for (let dy = -span; dy <= span; dy++) {
        for (let dx = -span; dx <= span; dx++) {
          const tx = Math.round(p.x) + dx;
          const ty = Math.round(p.y) + dy;
          if (!this.inBounds(tx, ty, BORDER)) continue;
          const id = this.i(tx, ty);
          const dist = Math.hypot(p.x - tx, p.y - ty);
          if (dist <= r) {
            this.water[id] = 2;
          } else if (dist <= r + 1.05) {
            if (this.water[id] < 1) this.water[id] = 1;
          } else if (dist <= r + 2.3) {
            if (this.water[id] === 0 && this.terrain[id] !== Terrain.Mud) this.terrain[id] = Terrain.Mud;
          }
        }
      }
    }

    for (let id = 0; id < N_TILES; id++) {
      if (this.water[id] === 2) {
        this.terrain[id] = Terrain.WaterDeep;
        this.blocked[id] = 1;
        this.open[id] = 0;
      } else if (this.water[id] === 1) {
        this.terrain[id] = Terrain.WaterShallow;
        this.open[id] = 0;
      }
    }

    for (const s of sites) this.placeBridge(pts[s]);
  }

  /** Lay a bridge across the stream at `p` and unblock the deep water beneath it. */
  private placeBridge(p: { x: number; y: number; dir: number }): void {
    const txc = Math.round(p.x);
    const tyc = Math.round(p.y);
    if (!this.inBounds(txc, tyc, BORDER + 2)) return;
    // Flow mostly north-south -> the bridge runs east-west.
    const vertical = Math.abs(Math.sin(p.dir)) >= Math.abs(Math.cos(p.dir));
    const key = vertical ? 'bridge_h' : 'bridge_v';

    const clearTile = (tx: number, ty: number): void => {
      if (!this.inBounds(tx, ty, BORDER)) return;
      const id = this.i(tx, ty);
      this.blocked[id] = 0;
      this.open[id] = 1;
      this.deck[id] = 1;
    };

    if (vertical) {
      for (let ty = tyc - 1; ty <= tyc + 1; ty++) {
        for (let dx = 0; dx < 6; dx++) {
          const tx = txc + dx;
          if (!this.inBounds(tx, ty, BORDER) || this.water[this.i(tx, ty)] !== 2) break;
          clearTile(tx, ty);
        }
        for (let dx = 1; dx < 6; dx++) {
          const tx = txc - dx;
          if (!this.inBounds(tx, ty, BORDER) || this.water[this.i(tx, ty)] !== 2) break;
          clearTile(tx, ty);
        }
      }
    } else {
      for (let tx = txc - 1; tx <= txc + 1; tx++) {
        for (let dy = 0; dy < 6; dy++) {
          const ty = tyc + dy;
          if (!this.inBounds(tx, ty, BORDER) || this.water[this.i(tx, ty)] !== 2) break;
          clearTile(tx, ty);
        }
        for (let dy = 1; dy < 6; dy++) {
          const ty = tyc - dy;
          if (!this.inBounds(tx, ty, BORDER) || this.water[this.i(tx, ty)] !== 2) break;
          clearTile(tx, ty);
        }
      }
    }

    const wx = (txc + 0.5) * TILE;
    const wy = (tyc + 0.5) * TILE;
    this.bridges.push({ key, x: wx, y: wy, group: 'bridge', body: null });

    // Path nodes on both banks so the route network always crosses here.
    const reach = 5;
    if (vertical) {
      this.pathNodes.push({ x: wx - reach * TILE, y: wy }, { x: wx + reach * TILE, y: wy });
    } else {
      this.pathNodes.push({ x: wx, y: wy - reach * TILE }, { x: wx, y: wy + reach * TILE });
    }
  }

  /** Multi-source BFS giving every tile its distance to the nearest water tile. */
  private waterDistancePass(): void {
    const CAP = 60;
    this.distWater.fill(CAP);
    const q = new Int32Array(N_TILES);
    let head = 0;
    let tail = 0;
    for (let id = 0; id < N_TILES; id++) {
      if (this.water[id]) { this.distWater[id] = 0; q[tail++] = id; }
    }
    while (head < tail) {
      const id = q[head++];
      const d = this.distWater[id];
      if (d >= CAP - 1) continue;
      const tx = id % MAP_W;
      const ty = (id - tx) / MAP_W;
      if (tx > 0 && this.distWater[id - 1] > d + 1) { this.distWater[id - 1] = d + 1; q[tail++] = id - 1; }
      if (tx < MAP_W - 1 && this.distWater[id + 1] > d + 1) { this.distWater[id + 1] = d + 1; q[tail++] = id + 1; }
      if (ty > 0 && this.distWater[id - MAP_W] > d + 1) { this.distWater[id - MAP_W] = d + 1; q[tail++] = id - MAP_W; }
      if (ty < MAP_H - 1 && this.distWater[id + MAP_W] > d + 1) { this.distWater[id + MAP_W] = d + 1; q[tail++] = id + MAP_W; }
    }
  }

  // ──────────────────────────────── 3. village ────────────────────────────────

  private villagePass(): void {
    const rng = this.rng;
    const wantX = MAP_W / 2 + rng.int(-13, 13);
    const wantY = MAP_H / 2 + rng.int(-8, 8);

    let best = -Infinity;
    let bx = Math.round(wantX);
    let by = Math.round(wantY);
    for (let ty = 16; ty < MAP_H - 18; ty++) {
      for (let tx = 22; tx < MAP_W - 22; tx++) {
        const id = this.i(tx, ty);
        if (this.blocked[id] || this.water[id]) continue;
        const dw = this.distWater[id];
        if (dw < 8) continue;
        const t = this.terrain[id] as Terrain;
        const flat = t === Terrain.Grass ? 10 : t === Terrain.Dirt ? 7 : t === Terrain.Snow ? 1 : 0;
        const score = flat + Math.min(dw, 20) * 0.5
          - Math.abs(tx - wantX) * 0.42 - Math.abs(ty - wantY) * 0.6;
        if (score > best) { best = score; bx = tx; by = ty; }
      }
    }
    this.villageCenter = { x: (bx + 0.5) * TILE, y: (by + 0.5) * TILE };

    const count = rng.int(6, 10);
    const order = ['building_church', 'building_barn', ...rng.shuffle([
      'building_cabin_a', 'building_cabin_b', 'building_shed',
      'building_cabin_a', 'building_cabin_b', 'building_shed',
      'building_cabin_a', 'building_cabin_b',
    ])];

    // Keep going until the target count is met; failed plots fall back to the small shed
    // and the ring widens with every attempt, so a tight valley still gets its village.
    let placed = 0;
    for (let n = 0; n < count + 14 && placed < count; n++) {
      const key = n < order.length ? order[n] : 'building_shed';
      const spec = this.tryPlaceBuilding(key, placed + Math.max(0, n - count));
      if (!spec) continue;
      placed++;
      if (key === 'building_church') this.churchAt = { x: spec.x, y: spec.y };
    }

    this.placeWell();
    this.placeGraveyard();
  }

  private tryPlaceBuilding(key: string, index: number): PropSpec | null {
    const rng = this.rng;
    const vc = this.villageCenter;
    for (let attempt = 0; attempt < 300; attempt++) {
      // The first building sits on the centre; the rest fan out in a loose ring.
      const rTiles = index === 0 ? rng.float(0, 2.5) : rng.float(5, 7 + index * 1.9);
      const ang = rng.float(0, Math.PI * 2);
      const x = Math.round((vc.x + Math.cos(ang) * rTiles * TILE) / TILE) * TILE + TILE / 2;
      const y = Math.round((vc.y + Math.sin(ang) * rTiles * TILE) / TILE) * TILE + TILE / 2;
      const body = bodyRectFor(key, x, y);
      if (!body) continue;

      // Spacing: footprints inflated generously must not touch another plot.
      const pad: Rect = { x: body.x - 34, y: body.y - 44, w: body.w + 68, h: body.h + 88 };
      if (this.plotRects.some((r) => rectsOverlap(pad, r))) continue;

      // The whole plot (plus the drawn part of the sprite above it) must be clear ground.
      const meta = propMeta(key)!;
      const sprite: Rect = {
        x: x - meta.w * meta.origin[0], y: y - meta.h * meta.origin[1],
        w: meta.w, h: meta.h,
      };
      const tr = tileRect({ x: Math.min(sprite.x, body.x), y: Math.min(sprite.y, body.y),
        w: Math.max(sprite.w, body.w), h: Math.max(sprite.h, body.h) }, 1);
      let ok = true;
      for (let ty = tr.y0; ty <= tr.y1 && ok; ty++) {
        for (let tx = tr.x0; tx <= tr.x1; tx++) {
          if (!this.inBounds(tx, ty, BORDER + 2)) { ok = false; break; }
          const id = this.i(tx, ty);
          if (this.blocked[id] || this.water[id] || this.distWater[id] < 4) { ok = false; break; }
        }
      }
      if (!ok) continue;

      const spec: PropSpec = { key, x, y, group: 'building', body };
      this.buildings.push(spec);
      this.plotRects.push(pad);

      // Flatten the plot to trodden dirt, and block the footprint.
      const flat = tileRect(body, 1);
      for (let ty = flat.y0; ty <= flat.y1; ty++) {
        for (let tx = flat.x0; tx <= flat.x1; tx++) {
          if (!this.inBounds(tx, ty, BORDER)) continue;
          const id = this.i(tx, ty);
          if (this.water[id]) continue;
          this.terrain[id] = Terrain.Dirt;
          this.plot[id] = 1;
        }
      }
      const foot = tileRect(body, 0);
      for (let ty = foot.y0; ty <= foot.y1; ty++) {
        for (let tx = foot.x0; tx <= foot.x1; tx++) {
          if (!this.inBounds(tx, ty, BORDER)) continue;
          const id = this.i(tx, ty);
          this.blocked[id] = 1;
          this.open[id] = 0;
        }
      }
      // Mark the sprite footprint as plot so nothing scatters over the walls.
      const sp = tileRect(sprite, 0);
      for (let ty = sp.y0; ty <= sp.y1; ty++) {
        for (let tx = sp.x0; tx <= sp.x1; tx++) {
          if (this.inBounds(tx, ty, BORDER)) this.plot[this.i(tx, ty)] = 1;
        }
      }

      // Doorway node two tiles south of the footprint, for the path network.
      this.pathNodes.push({ x, y: body.y + body.h + TILE * 2 });
      this.space.insert(x, y, Math.max(body.w, body.h) * 0.5);
      return spec;
    }
    return null;
  }

  private placeWell(): void {
    const vc = this.villageCenter;
    for (let attempt = 0; attempt < 400; attempt++) {
      const ang = this.rng.float(0, Math.PI * 2);
      const r = this.rng.float(2.5, 6.5) * TILE;
      const x = vc.x + Math.cos(ang) * r;
      const y = vc.y + Math.sin(ang) * r;
      if (!this.freeFor('well', x, y, 26)) continue;
      this.addProp('well', x, y, 'prop', 26);
      this.pathNodes.push({ x, y: y + TILE * 1.5 });
      return;
    }
  }

  private placeGraveyard(): void {
    const anchor = this.churchAt ?? this.villageCenter;
    const side = this.rng.sign();
    const ox = anchor.x + side * this.rng.float(3.2, 5) * TILE;
    const oy = anchor.y + this.rng.float(-1, 2.2) * TILE;
    const cols = this.rng.int(3, 4);
    const rows = this.rng.int(3, 4);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (this.rng.bool(0.18)) continue;
        const key = this.rng.bool(0.6) ? 'gravestone_a' : 'gravestone_b';
        const x = ox + c * 40 + this.rng.float(-5, 5);
        const y = oy + r * 44 + this.rng.float(-5, 5);
        if (!this.freeFor(key, x, y, 15)) continue;
        this.addProp(key, x, y, 'prop', 15);
      }
    }
  }

  // ───────────────────────────────── 4. paths ─────────────────────────────────

  /**
   * Minimum spanning tree over the doorway / bridge / well nodes, each edge routed with
   * A* over a terrain cost grid, then painted two tiles wide as Terrain.Path.
   */
  private pathPass(): void {
    const nodes = this.pathNodes
      .map((p) => this.nearestWalkableTile(Math.floor(p.x / TILE), Math.floor(p.y / TILE)))
      .filter((p): p is Pt => p !== null);
    if (nodes.length < 2) return;

    const cost = new Float32Array(N_TILES);
    const COST: Record<number, number> = {
      [Terrain.Grass]: 1.0,
      [Terrain.Dirt]: 0.85,
      [Terrain.Path]: 0.3,
      [Terrain.Snow]: 1.7,
      [Terrain.Rocky]: 2.1,
      [Terrain.Mud]: 2.6,
      [Terrain.WaterShallow]: 7.0,
      [Terrain.WaterDeep]: 8.0,
    };
    const rebuildCost = (): void => {
      for (let id = 0; id < N_TILES; id++) {
        cost[id] = this.blocked[id] || this.noPath[id] ? Infinity
          : this.deck[id] ? 0.25
            : COST[this.terrain[id]] ?? 1;
      }
    };
    rebuildCost();

    const astar = new AStar(MAP_W, MAP_H);

    // Prim's MST over node indices.
    const used = new Uint8Array(nodes.length);
    used[0] = 1;
    const edges: [number, number][] = [];
    for (let n = 1; n < nodes.length; n++) {
      let bi = -1;
      let bj = -1;
      let bd = Infinity;
      for (let i = 0; i < nodes.length; i++) {
        if (!used[i]) continue;
        for (let j = 0; j < nodes.length; j++) {
          if (used[j]) continue;
          const d = Math.hypot(nodes[i].x - nodes[j].x, nodes[i].y - nodes[j].y);
          if (d < bd) { bd = d; bi = i; bj = j; }
        }
      }
      if (bj < 0) break;
      used[bj] = 1;
      edges.push([bi, bj]);
    }
    // One extra loop edge so the village isn't a pure tree.
    if (nodes.length > 4) {
      const a = this.rng.int(0, nodes.length - 1);
      const b = (a + this.rng.int(2, nodes.length - 2)) % nodes.length;
      if (a !== b) edges.push([a, b]);
    }

    for (const [a, b] of edges) {
      const route = astar.find(cost, nodes[a].x, nodes[a].y, nodes[b].x, nodes[b].y);
      if (!route) continue;
      this.paintRoute(route);
      rebuildCost(); // reuse of freshly painted path is cheap, so routes converge
    }

    for (let id = 0; id < N_TILES; id++) {
      if (this.terrain[id] === Terrain.Path) this.pathMask[id] = 1;
    }
  }

  private paintRoute(route: Int32Array): void {
    const paint = (tx: number, ty: number): void => {
      if (!this.inBounds(tx, ty, BORDER)) return;
      const id = this.i(tx, ty);
      if (this.blocked[id] || this.water[id] || this.noPath[id]) return;
      this.terrain[id] = Terrain.Path;
    };
    for (let k = 0; k < route.length; k += 2) {
      const tx = route[k];
      const ty = route[k + 1];
      paint(tx, ty);
      if (route.length < 4) continue;
      // Widen perpendicular to the direction of travel.
      const px = k + 2 < route.length ? route[k + 2] - tx : tx - route[k - 2];
      const py = k + 2 < route.length ? route[k + 3] - ty : ty - route[k - 1];
      if (Math.abs(px) >= Math.abs(py)) paint(tx, ty + 1);
      else paint(tx + 1, ty);
    }
  }

  private nearestWalkableTile(tx0: number, ty0: number): Pt | null {
    for (let r = 0; r < 14; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const tx = tx0 + dx;
          const ty = ty0 + dy;
          if (!this.inBounds(tx, ty, BORDER)) continue;
          const id = this.i(tx, ty);
          if (!this.blocked[id] && !this.noPath[id] && this.water[id] !== 2) return { x: tx, y: ty };
        }
      }
    }
    return null;
  }

  // ──────────────────────────────── 5. scatter ────────────────────────────────

  /** Is there room for `key` at this world position, and is the ground suitable? */
  private freeFor(key: string, x: number, y: number, radius: number, allowPlot = false): boolean {
    if (x < TILE * (BORDER + 1) || y < TILE * (BORDER + 1)
      || x > WORLD_W - TILE * (BORDER + 1) || y > WORLD_H - TILE * (BORDER + 1)) return false;
    const body = bodyRectFor(key, x, y);
    const probe = body ? tileRect(body, 0) : {
      x0: Math.floor(x / TILE), y0: Math.floor(y / TILE),
      x1: Math.floor(x / TILE), y1: Math.floor(y / TILE),
    };
    for (let ty = probe.y0; ty <= probe.y1; ty++) {
      for (let tx = probe.x0; tx <= probe.x1; tx++) {
        if (!this.inBounds(tx, ty, BORDER)) return false;
        const id = this.i(tx, ty);
        if (this.blocked[id] || this.water[id] || this.open[id] === 0) return false;
        if (this.pathMask[id] || this.terrain[id] === Terrain.Path) return false;
        if (!allowPlot && this.plot[id]) return false;
      }
    }
    return this.space.free(x, y, radius);
  }

  private addProp(key: string, x: number, y: number, group: string, radius: number): PropSpec {
    const meta = propMeta(key);
    const spec: PropSpec = {
      key,
      x: Math.round(x),
      y: Math.round(y),
      group,
      body: bodyRectFor(key, Math.round(x), Math.round(y)),
      canopy: !!meta?.canopy,
    };
    if (meta && !meta.canopy && this.rng.bool(0.5)) spec.flipX = true;
    this.props.push(spec);
    this.space.insert(spec.x, spec.y, radius);
    // Prop footprints are not "open" — nothing should stand or spawn inside them.
    if (spec.body) {
      const tr = tileRect(spec.body, 0);
      for (let ty = tr.y0; ty <= tr.y1; ty++) {
        for (let tx = tr.x0; tx <= tr.x1; tx++) {
          if (!this.inBounds(tx, ty, BORDER)) continue;
          this.open[this.i(tx, ty)] = 0;
          this.noPath[this.i(tx, ty)] = 1;
        }
      }
    }
    return spec;
  }

  private scatterPass(): void {
    this.scatterTrees();
    this.scatterGroup(['shrub_a', 'shrub_b', 'shrub_c'], 'shrub', 1150, 22, 0.35);
    this.scatterGroup(['rock_small_a', 'rock_small_b', 'rock_med_a', 'rock_med_b'], 'rock', 850, 24, 0.3);
    this.scatterGroup(['boulder_a', 'boulder_b'], 'boulder', 420, 52, 0.55);
    this.scatterGroup(['stump'], 'rock', 340, 26, 0.5);
    this.scatterGroup(['barrel'], 'prop', 24, 26, 0.0, true);
    this.scatterGroup(['logpile'], 'prop', 14, 34, 0.0, true);
    this.scatterGroup(['haystack'], 'prop', 11, 44, 0.0, true);
    this.scatterGroup(['cart'], 'prop', 6, 52, 0.0, true);
    this.fenceLines();
  }

  /** Trees: thin inside the village, thick towards the map edges, clumped into groves. */
  private scatterTrees(): void {
    const keys = ['tree_pine_a', 'tree_pine_b', 'tree_pine_c', 'tree_dead_a', 'tree_dead_b'];
    const vc = this.villageCenter;
    const attempts = 4400;
    for (let n = 0; n < attempts; n++) {
      const x = this.rng.float(TILE * 3, WORLD_W - TILE * 3);
      const y = this.rng.float(TILE * 3, WORLD_H - TILE * 3);
      const dv = Math.hypot(x - vc.x, y - vc.y) / TILE;
      if (dv < 9) continue;
      const far = clamp01((dv - 9) / 34);
      const edge = 1 - clamp01(Math.min(
        Math.min(x, WORLD_W - x), Math.min(y, WORLD_H - y),
      ) / (30 * TILE));
      const grove = this.nForest.fbm(x / TILE * 0.07, y / TILE * 0.07, 3);
      const p = clamp01(0.1 + far * 0.55 + edge * 0.5) * clamp01((grove - 0.32) * 2.6);
      if (!this.rng.bool(p)) continue;
      const tx = Math.floor(x / TILE);
      const ty = Math.floor(y / TILE);
      const t = this.terrain[this.i(tx, ty)] as Terrain;
      // Dead trees on scree/snow, pines elsewhere.
      const high = t === Terrain.Snow || t === Terrain.Rocky;
      const key = high
        ? (this.rng.bool(0.62) ? this.rng.pick(['tree_dead_a', 'tree_dead_b']) : this.rng.pick(keys))
        : (this.rng.bool(0.86) ? this.rng.pick(['tree_pine_a', 'tree_pine_b', 'tree_pine_c'])
          : this.rng.pick(['tree_dead_a', 'tree_dead_b']));
      if (!this.freeFor(key, x, y, 26)) continue;
      this.addProp(key, x, y, 'tree', 26);
    }
  }

  /**
   * Generic rejection-sampled scatter. `villageBias` 0 keeps the props near the village,
   * 1 pushes them to the edges; `nearVillage` places them tight around the buildings.
   */
  private scatterGroup(
    keys: string[], group: string, attempts: number, radius: number,
    villageBias: number, nearVillage = false,
  ): void {
    const vc = this.villageCenter;
    for (let n = 0; n < attempts; n++) {
      let x: number;
      let y: number;
      if (nearVillage) {
        const ang = this.rng.float(0, Math.PI * 2);
        const r = this.rng.float(3, 24) * TILE;
        x = vc.x + Math.cos(ang) * r;
        y = vc.y + Math.sin(ang) * r;
      } else {
        x = this.rng.float(TILE * 3, WORLD_W - TILE * 3);
        y = this.rng.float(TILE * 3, WORLD_H - TILE * 3);
      }
      if (!nearVillage && villageBias > 0) {
        const dv = Math.hypot(x - vc.x, y - vc.y) / TILE;
        const p = clamp01(0.25 + clamp01((dv - 8) / 36) * villageBias * 1.6);
        if (!this.rng.bool(p)) continue;
      }
      const key = this.rng.pick(keys);
      if (!this.freeFor(key, x, y, radius)) continue;
      this.addProp(key, x, y, group, radius);
    }
  }

  /** Short fence runs around the village, not lone posts. */
  private fenceLines(): void {
    const vc = this.villageCenter;
    const lines = this.rng.int(8, 14);
    for (let n = 0; n < lines; n++) {
      let placed = false;
      for (let attempt = 0; attempt < 60 && !placed; attempt++) {
        const ang = this.rng.float(0, Math.PI * 2);
        const r = this.rng.float(5, 26) * TILE;
        const horizontal = this.rng.bool();
        const len = this.rng.int(3, 8);
        const sx = vc.x + Math.cos(ang) * r;
        const sy = vc.y + Math.sin(ang) * r;
        const key = horizontal ? 'fence_h' : 'fence_v';
        // Require the whole run to be clear before committing to it.
        const spots: Pt[] = [];
        for (let k = 0; k < len; k++) {
          const x = sx + (horizontal ? k * TILE : 0);
          const y = sy + (horizontal ? 0 : k * TILE);
          if (!this.freeFor(key, x, y, 14)) break;
          spots.push({ x, y });
        }
        if (spots.length < 3) continue;
        for (const s of spots) this.addProp(key, s.x, s.y, 'fence', 14);
        placed = true;
      }
    }
  }

  // ─────────────────────────── 6. spawn, crates, torches ───────────────────────────

  private spawnPass(): void {
    const vc = this.villageCenter;
    let best = -Infinity;
    let bx = vc.x;
    let by = vc.y;
    const r = 12;
    const cx = Math.floor(vc.x / TILE);
    const cy = Math.floor(vc.y / TILE);
    for (let ty = cy - r; ty <= cy + r; ty++) {
      for (let tx = cx - r; tx <= cx + r; tx++) {
        if (!this.inBounds(tx, ty, BORDER + 2)) continue;
        const id = this.i(tx, ty);
        if (!this.open[id] || this.blocked[id]) continue;
        // Need clear space all around so the player never starts wedged in geometry.
        let clear = true;
        for (let dy = -1; dy <= 1 && clear; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const nid = this.i(tx + dx, ty + dy);
            if (this.blocked[nid] || !this.open[nid]) { clear = false; break; }
          }
        }
        if (!clear) continue;
        const d = Math.hypot(tx - cx, ty - cy);
        const score = (this.terrain[id] === Terrain.Path ? 6 : 0) - d;
        if (score > best) { best = score; bx = (tx + 0.5) * TILE; by = (ty + 0.5) * TILE; }
      }
    }
    this.playerSpawn = { x: bx, y: by };
  }

  private cratePass(): void {
    const loots: LootKind[] = [];
    for (const [k, n] of Object.entries(CRATE.guaranteed)) {
      for (let i = 0; i < n; i++) loots.push(k as LootKind);
    }
    while (loots.length < CRATE.count) {
      loots.push(this.rng.weighted(CRATE.lootWeights as Record<LootKind, number>));
    }
    loots.length = CRATE.count;
    this.rng.shuffle(loots);
    // Guarantee a handgun in the first (near-spawn) crate so a gun is always findable.
    const hg = loots.indexOf('handgun');
    if (hg > 0) { loots[hg] = loots[0]; loots[0] = 'handgun'; }

    const spots: Pt[] = [];
    const crateSpace = new SpaceHash(96);
    const sp = this.playerSpawn;

    const tryPut = (x: number, y: number, minGap: number): boolean => {
      const tx = Math.floor(x / TILE);
      const ty = Math.floor(y / TILE);
      if (!this.inBounds(tx, ty, BORDER + 1)) return false;
      const id = this.i(tx, ty);
      if (!this.open[id] || this.blocked[id] || this.water[id] || this.plot[id]) return false;
      if (!crateSpace.free(x, y, minGap)) return false;
      crateSpace.insert(x, y, minGap);
      spots.push({ x: (tx + 0.5) * TILE, y: (ty + 0.5) * TILE });
      return true;
    };

    // A handful of guaranteed crates near spawn (the first one holds the handgun).
    let near = 0;
    for (let n = 0; n < 4000 && near < 6; n++) {
      const a = this.rng.float(0, Math.PI * 2);
      const d = this.rng.float(190, 860);
      if (tryPut(sp.x + Math.cos(a) * d, sp.y + Math.sin(a) * d, 70)) near++;
    }
    // The rest spread over the whole map.
    for (let n = 0; n < 40000 && spots.length < CRATE.count; n++) {
      const x = this.rng.float(TILE * 4, WORLD_W - TILE * 4);
      const y = this.rng.float(TILE * 4, WORLD_H - TILE * 4);
      if (Math.hypot(x - sp.x, y - sp.y) < 150) continue;
      tryPut(x, y, 84);
    }

    this.crates = spots.map((s, k) => ({ x: s.x, y: s.y, loot: loots[k % loots.length] }));
  }

  private torchPass(): void {
    const vc = this.villageCenter;
    const space = new SpaceHash(128);
    const out: TorchSpec[] = [];

    const tryPut = (x: number, y: number, gap: number): boolean => {
      const tx = Math.floor(x / TILE);
      const ty = Math.floor(y / TILE);
      if (!this.inBounds(tx, ty, BORDER + 1)) return false;
      const id = this.i(tx, ty);
      if (!this.open[id] || this.blocked[id] || this.water[id]) return false;
      if (!space.free(x, y, gap)) return false;
      space.insert(x, y, gap);
      out.push({ x: (tx + 0.5) * TILE, y: (ty + 0.5) * TILE });
      return true;
    };

    // Tiles beside a path — torches line the routes.
    const beside: number[] = [];
    for (let ty = BORDER; ty < MAP_H - BORDER; ty++) {
      for (let tx = BORDER; tx < MAP_W - BORDER; tx++) {
        const id = this.i(tx, ty);
        if (!this.open[id] || this.terrain[id] === Terrain.Path) continue;
        if (this.pathMask[id - 1] || this.pathMask[id + 1]
          || this.pathMask[id - MAP_W] || this.pathMask[id + MAP_W]) beside.push(id);
      }
    }
    this.rng.shuffle(beside);
    const alongTarget = Math.round(TORCH.count * 0.55);
    for (const id of beside) {
      if (out.length >= alongTarget) break;
      const tx = id % MAP_W;
      const ty = (id - tx) / MAP_W;
      tryPut((tx + 0.5) * TILE, (ty + 0.5) * TILE, 150);
    }

    // A warm ring around the village.
    const villageTarget = Math.round(TORCH.count * 0.82);
    for (let n = 0; n < 4000 && out.length < villageTarget; n++) {
      const a = this.rng.float(0, Math.PI * 2);
      const d = this.rng.float(2.5, 22) * TILE;
      tryPut(vc.x + Math.cos(a) * d, vc.y + Math.sin(a) * d, 130);
    }
    // The remainder anywhere, so the outskirts have a few landmarks.
    for (let n = 0; n < 20000 && out.length < TORCH.count; n++) {
      tryPut(
        this.rng.float(TILE * 5, WORLD_W - TILE * 5),
        this.rng.float(TILE * 5, WORLD_H - TILE * 5),
        360,
      );
    }
    this.torches = out;
  }

  // ─────────────────────────────── 7. reachability ───────────────────────────────

  private reachabilityPass(): void {
    const reach = new Uint8Array(N_TILES);
    const q = new Int32Array(N_TILES);
    let head = 0;
    let tail = 0;
    const start = this.i(
      clamp(Math.floor(this.playerSpawn.x / TILE), 0, MAP_W - 1),
      clamp(Math.floor(this.playerSpawn.y / TILE), 0, MAP_H - 1),
    );
    reach[start] = 1;
    q[tail++] = start;
    while (head < tail) {
      const id = q[head++];
      const tx = id % MAP_W;
      const ty = (id - tx) / MAP_W;
      const push = (nid: number): void => {
        if (reach[nid] || this.blocked[nid]) return;
        reach[nid] = 1;
        q[tail++] = nid;
      };
      if (tx > 0) push(id - 1);
      if (tx < MAP_W - 1) push(id + 1);
      if (ty > 0) push(id - MAP_W);
      if (ty < MAP_H - 1) push(id + MAP_W);
    }

    const at = (x: number, y: number): number => this.i(
      clamp(Math.floor(x / TILE), 0, MAP_W - 1),
      clamp(Math.floor(y / TILE), 0, MAP_H - 1),
    );
    // A prop is judged by the tile under its origin (its feet).
    this.props = this.props.filter((p) => reach[at(p.x, p.y)]);
    this.crates = this.crates.filter((c) => reach[at(c.x, c.y)]);
    this.torches = this.torches.filter((t) => reach[at(t.x, t.y)]);
    for (let id = 0; id < N_TILES; id++) if (!reach[id]) this.open[id] = 0;
  }
}

export function generateMap(seed: number): MapData {
  return new Generator(seed).run();
}
