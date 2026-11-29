import Phaser from 'phaser';
import { DEPTH, TILE, MAP_W, MAP_H, WORLD_W, WORLD_H, TORCH } from '../config';
import { Terrain } from '../core/types';
import type { MapData, PropSpec, SurfaceKind } from '../core/types';
import { propBody, propMeta, tileGroup, edgeSetBase } from '../core/Assets';
import { Rng } from '../core/Rng';
import type { GameScene } from '../scenes/GameScene';

/**
 * Turns MapData into actual Phaser objects: the tilemap layers, the prop sprites with
 * their static collision bodies, canopies that draw over the player, torch sprites and
 * their registered lights, animated water and ground decals.
 *
 * OWNER: agent A3 (together with MapGen).
 *
 * Performance notes, because this is the heaviest object count in the game:
 *  - the two tilemap layers rely on Phaser's own tile culling;
 *  - the ~2000 prop/canopy images are bucketed into a coarse grid and their `visible`
 *    flag is toggled per bucket when the camera crosses a bucket boundary;
 *  - runs of blocked tiles are merged into a handful of big static bodies instead of
 *    one body per tile;
 *  - water animates by writing straight into cached Tile objects on a throttled timer,
 *    touching only the tiles inside the camera view.
 */

/** Per-prop fraction of the image height that draws above the player. */
const CANOPY_CLEARANCE = 26;
const BUCKET = 256;
const CULL_MARGIN = 192;
const WATER_FRAME_MS = 170;

interface WaterTile { tile: Phaser.Tilemaps.Tile; base: number; tx: number; ty: number }

export class WorldRenderer {
  private scene: GameScene;
  private map!: MapData;
  private tilemap!: Phaser.Tilemaps.Tilemap;
  private overlayMap!: Phaser.Tilemaps.Tilemap;
  private groundLayer!: Phaser.Tilemaps.TilemapLayer;
  private overlayLayer!: Phaser.Tilemaps.TilemapLayer;

  /** Everything the player and enemies collide with. */
  solids!: Phaser.Physics.Arcade.StaticGroup;

  /** Tree tops etc. that draw above entities. */
  private canopies: Phaser.GameObjects.Image[] = [];
  private propImages: Phaser.GameObjects.Image[] = [];
  private torchSprites: Phaser.GameObjects.Sprite[] = [];

  // Bucketed culling.
  private bCols = 0;
  private bRows = 0;
  private buckets: Phaser.GameObjects.GameObject[][] = [];
  private cullRect = { x0: 0, y0: 0, x1: -1, y1: -1 };

  // Water animation.
  private waterTiles: WaterTile[] = [];
  private waterFrame = 0;
  private waterTimer = 0;

  /** 1 = walkable bridge deck, for surfaceAt. */
  private deckMask!: Uint8Array;

  constructor(scene: GameScene) { this.scene = scene; }

  create(map: MapData): void {
    this.map = map;
    const rng = new Rng((map.seed ^ 0x5bf03635) >>> 0);

    this.solids = this.scene.physics.add.staticGroup();
    this.bCols = Math.ceil(WORLD_W / BUCKET);
    this.bRows = Math.ceil(WORLD_H / BUCKET);
    this.buckets = new Array(this.bCols * this.bRows);

    this.buildTilemaps(rng);
    this.buildDeckMask();
    this.buildBlockedBodies();

    for (const b of map.bridges) this.placeProp(b, false);
    for (const b of map.buildings) this.placeProp(b, true);
    for (const p of map.props) this.placeProp(p, true);
    this.placeTorches();

    // Hide everything, then light up the buckets the camera can actually see.
    for (const o of this.buckets) {
      if (o) for (const g of o) (g as Phaser.GameObjects.Image).setVisible(false);
    }
    this.updateCulling(true);
  }

  // ───────────────────────────────── tilemaps ─────────────────────────────────

  private buildTilemaps(rng: Rng): void {
    const map = this.map;
    const pools: number[][] = [
      tileGroup('grass'), tileGroup('dirt'), tileGroup('path'), tileGroup('snow'),
      tileGroup('rocky'), tileGroup('mud'), tileGroup('water_shallow'), tileGroup('water_deep'),
    ];
    const detail = tileGroup('grass_detail');
    const EDGE: Partial<Record<Terrain, number>> = {
      [Terrain.Dirt]: edgeSetBase('edge_dirt'),
      [Terrain.Snow]: edgeSetBase('edge_snow'),
      [Terrain.Path]: edgeSetBase('edge_path'),
      [Terrain.WaterDeep]: edgeSetBase('edge_water'),
      [Terrain.WaterShallow]: edgeSetBase('edge_water'),
    };
    const isWater = (t: Terrain): boolean =>
      t === Terrain.WaterDeep || t === Terrain.WaterShallow;
    /** Does the neighbour count as the same material for this tile's edge set? */
    const kin = (self: Terrain, other: Terrain): boolean => {
      if (isWater(self)) return isWater(other);
      return self === other;
    };

    const data: number[][] = [];
    const overlay: number[][] = [];
    for (let ty = 0; ty < MAP_H; ty++) {
      const row: number[] = [];
      const orow: number[] = [];
      for (let tx = 0; tx < MAP_W; tx++) {
        const t = map.terrain[ty * MAP_W + tx] as Terrain;
        const pool = pools[t] ?? pools[0];
        // Water always starts on frame 0 of its animation strip.
        row.push(isWater(t) ? pool[0] : (pool.length ? pool[rng.int(0, pool.length - 1)] : 0));

        const base = EDGE[t];
        if (base !== undefined) {
          const at = (x: number, y: number): boolean => {
            if (x < 0 || y < 0 || x >= MAP_W || y >= MAP_H) return true; // no fringe at the rim
            return kin(t, map.terrain[y * MAP_W + x] as Terrain);
          };
          const mask = (at(tx, ty - 1) ? 1 : 0) | (at(tx + 1, ty) ? 2 : 0)
            | (at(tx, ty + 1) ? 4 : 0) | (at(tx - 1, ty) ? 8 : 0);
          // Fully surrounded: let the varied base tile show instead of a uniform one.
          orow.push(mask === 15 ? -1 : base + mask);
        } else if (t === Terrain.Grass && detail.length && rng.bool(0.05)) {
          orow.push(detail[rng.int(0, detail.length - 1)]);
        } else {
          orow.push(-1);
        }
      }
      data.push(row);
      overlay.push(orow);
    }

    this.tilemap = this.scene.make.tilemap({ data, tileWidth: TILE, tileHeight: TILE });
    const tiles = this.tilemap.addTilesetImage('tiles', 'tiles', TILE, TILE, 0, 0);
    if (!tiles) throw new Error('tileset missing');
    this.groundLayer = this.tilemap.createLayer(0, tiles, 0, 0)!;
    this.groundLayer.setDepth(DEPTH.GROUND);
    this.groundLayer.setSkipCull(false);
    this.groundLayer.setCullPadding(2, 2);

    this.overlayMap = this.scene.make.tilemap({ data: overlay, tileWidth: TILE, tileHeight: TILE });
    const otiles = this.overlayMap.addTilesetImage('tiles', 'tiles', TILE, TILE, 0, 0)!;
    this.overlayLayer = this.overlayMap.createLayer(0, otiles, 0, 0)!;
    this.overlayLayer.setDepth(DEPTH.GROUND_DECAL);
    this.overlayLayer.setSkipCull(false);
    this.overlayLayer.setCullPadding(2, 2);

    // Cache the water tiles so the animation never has to search the grid.
    const deepBase = pools[Terrain.WaterDeep][0];
    const shallowBase = pools[Terrain.WaterShallow][0];
    for (let ty = 0; ty < MAP_H; ty++) {
      for (let tx = 0; tx < MAP_W; tx++) {
        const t = map.terrain[ty * MAP_W + tx] as Terrain;
        if (!isWater(t)) continue;
        const tile = this.groundLayer.getTileAt(tx, ty);
        if (!tile) continue;
        this.waterTiles.push({
          tile, tx, ty,
          base: t === Terrain.WaterDeep ? deepBase : shallowBase,
        });
      }
    }
  }

  private buildDeckMask(): void {
    this.deckMask = new Uint8Array(MAP_W * MAP_H);
    for (const b of this.map.bridges) {
      const meta = propMeta(b.key);
      const w = meta?.w ?? 96;
      const h = meta?.h ?? 96;
      const x0 = Math.floor((b.x - w / 2) / TILE);
      const x1 = Math.floor((b.x + w / 2 - 1) / TILE);
      const y0 = Math.floor((b.y - h / 2) / TILE);
      const y1 = Math.floor((b.y + h / 2 - 1) / TILE);
      for (let ty = y0; ty <= y1; ty++) {
        for (let tx = x0; tx <= x1; tx++) {
          if (tx < 0 || ty < 0 || tx >= MAP_W || ty >= MAP_H) continue;
          if (this.map.blocked[ty * MAP_W + tx]) continue;
          this.deckMask[ty * MAP_W + tx] = 1;
        }
      }
    }
  }

  // ─────────────────────────────── collision ───────────────────────────────

  /**
   * Greedy rectangle merge over the blocked grid: find an unclaimed blocked tile, grow
   * it as wide as the row allows, then as tall as every row below allows. A 160x100 map
   * collapses from thousands of tiles to a couple of hundred bodies.
   */
  private buildBlockedBodies(): void {
    const claimed = new Uint8Array(MAP_W * MAP_H);
    const blocked = this.map.blocked;
    let bodies = 0;
    for (let ty = 0; ty < MAP_H; ty++) {
      for (let tx = 0; tx < MAP_W; tx++) {
        const id = ty * MAP_W + tx;
        if (!blocked[id] || claimed[id]) continue;
        let w = 1;
        while (tx + w < MAP_W && blocked[id + w] && !claimed[id + w]) w++;
        let h = 1;
        grow: while (ty + h < MAP_H) {
          const row = (ty + h) * MAP_W + tx;
          for (let k = 0; k < w; k++) {
            if (!blocked[row + k] || claimed[row + k]) break grow;
          }
          h++;
        }
        for (let j = 0; j < h; j++) {
          const row = (ty + j) * MAP_W + tx;
          for (let k = 0; k < w; k++) claimed[row + k] = 1;
        }
        this.addStaticRect(tx * TILE, ty * TILE, w * TILE, h * TILE);
        bodies++;
      }
    }
    if (bodies > 900) console.warn(`[world] ${bodies} merged collision bodies`);
  }

  /**
   * A collision rect with no presence in the display list: `make.zone` (unlike
   * `add.zone`) never adds to it, which keeps ~2300 invisible objects out of the
   * renderer's per-frame walk over the scene's children.
   */
  private addStaticRect(x: number, y: number, w: number, h: number): void {
    const z = this.scene.make.zone({ x: x + w / 2, y: y + h / 2, width: w, height: h });
    this.scene.physics.add.existing(z, true);
    this.solids.add(z);
  }

  // ───────────────────────────────── props ─────────────────────────────────

  private placeProp(p: PropSpec, collide: boolean): void {
    const meta = propMeta(p.key);
    const img = this.scene.add.image(p.x, p.y, p.key);
    if (meta) img.setOrigin(meta.origin[0], meta.origin[1]);
    if (p.flipX) img.setFlipX(true);
    const isFlat = p.group === 'bridge';
    img.setDepth(isFlat ? DEPTH.FLAT_PROP : DEPTH.ENTITY + p.y + (p.depthBias ?? 0));
    this.propImages.push(img);
    this.bucketAdd(img, p.x, p.y);

    if (collide) {
      const body = propBody(p);
      if (body) this.addStaticRect(body.x, body.y, body.w, body.h);
    }

    if (p.canopy && meta) this.addCanopy(p, meta);
  }

  /**
   * Slice the part of the texture that should draw above the player into its own canvas
   * texture — once per prop key, not once per instance — and stamp a copy of it at
   * canopy depth. The split sits a fixed clearance above the prop's own origin so the
   * player's head is always covered whatever the sprite's height.
   */
  private addCanopy(p: PropSpec, meta: { w: number; h: number; origin: number[] }): void {
    const key = `${p.key}__canopy`;
    const footY = meta.h * meta.origin[1];
    const sliceH = Math.round(
      Math.max(meta.h * 0.3, Math.min(meta.h * 0.85, footY - CANOPY_CLEARANCE)),
    );
    if (!this.scene.textures.exists(key)) {
      const src = this.scene.textures.get(p.key).getSourceImage() as HTMLImageElement;
      const ct = this.scene.textures.createCanvas(key, meta.w, sliceH);
      if (ct) {
        ct.context.clearRect(0, 0, meta.w, sliceH);
        ct.context.drawImage(src, 0, 0, meta.w, sliceH, 0, 0, meta.w, sliceH);
        ct.refresh();
      }
    }
    const top = this.scene.add.image(p.x, p.y - footY, key)
      .setOrigin(meta.origin[0], 0)
      .setDepth(DEPTH.CANOPY + p.y);
    if (p.flipX) top.setFlipX(true);
    this.canopies.push(top);
    this.bucketAdd(top, p.x, p.y);
  }

  private placeTorches(): void {
    for (const t of this.map.torches) {
      const s = this.scene.add.sprite(t.x, t.y, 'torch', 0);
      s.setOrigin(0.5, 0.94);
      s.setDepth(DEPTH.ENTITY + t.y);
      if (this.scene.anims.exists('torch-burn')) s.play('torch-burn');
      this.torchSprites.push(s);
      this.bucketAdd(s, t.x, t.y);
      this.scene.lighting.addLight(
        t.x, t.y - 34, TORCH.lightRadius, TORCH.lightColor,
        TORCH.lightIntensity, TORCH.flicker,
      );
      this.scene.fx.torchEmbers(t.x, t.y - 34);
    }
  }

  // ───────────────────────────────── culling ─────────────────────────────────

  private bucketAdd(obj: Phaser.GameObjects.GameObject, x: number, y: number): void {
    const bx = Math.min(this.bCols - 1, Math.max(0, Math.floor(x / BUCKET)));
    const by = Math.min(this.bRows - 1, Math.max(0, Math.floor(y / BUCKET)));
    const idx = by * this.bCols + bx;
    const list = this.buckets[idx] ?? (this.buckets[idx] = []);
    list.push(obj);
  }

  private setBucketVisible(bx: number, by: number, on: boolean): void {
    if (bx < 0 || by < 0 || bx >= this.bCols || by >= this.bRows) return;
    const list = this.buckets[by * this.bCols + bx];
    if (!list) return;
    for (let i = 0; i < list.length; i++) {
      (list[i] as Phaser.GameObjects.Image).setVisible(on);
    }
  }

  private updateCulling(force = false): void {
    const cam = this.scene.cameras.main;
    const v = cam.worldView;
    let left: number;
    let top: number;
    let right: number;
    let bottom: number;
    if (v.width > 1 && v.height > 1) {
      left = v.x; top = v.y; right = v.right; bottom = v.bottom;
    } else {
      // Called before the camera has rendered once (during create()).
      const w = cam.width / cam.zoom;
      const h = cam.height / cam.zoom;
      left = this.map.playerSpawn.x - w / 2;
      top = this.map.playerSpawn.y - h / 2;
      right = left + w;
      bottom = top + h;
    }
    const x0 = Math.max(0, Math.floor((left - CULL_MARGIN) / BUCKET));
    const y0 = Math.max(0, Math.floor((top - CULL_MARGIN) / BUCKET));
    const x1 = Math.min(this.bCols - 1, Math.floor((right + CULL_MARGIN) / BUCKET));
    const y1 = Math.min(this.bRows - 1, Math.floor((bottom + CULL_MARGIN) / BUCKET));
    const r = this.cullRect;
    if (!force && x0 === r.x0 && y0 === r.y0 && x1 === r.x1 && y1 === r.y1) return;

    // Only touch the buckets whose state actually changes.
    const inside = (bx: number, by: number, q: typeof r): boolean =>
      bx >= q.x0 && bx <= q.x1 && by >= q.y0 && by <= q.y1;
    const next = { x0, y0, x1, y1 };
    if (!force) {
      for (let by = r.y0; by <= r.y1; by++) {
        for (let bx = r.x0; bx <= r.x1; bx++) {
          if (!inside(bx, by, next)) this.setBucketVisible(bx, by, false);
        }
      }
    }
    for (let by = y0; by <= y1; by++) {
      for (let bx = x0; bx <= x1; bx++) {
        if (force || !inside(bx, by, r)) this.setBucketVisible(bx, by, true);
      }
    }
    this.cullRect = next;
  }

  // ───────────────────────────────── update ─────────────────────────────────

  update(_time: number, dt: number): void {
    this.updateCulling();

    this.waterTimer += dt * 1000;
    if (this.waterTimer < WATER_FRAME_MS || this.waterTiles.length === 0) return;
    this.waterTimer = 0;
    this.waterFrame = (this.waterFrame + 1) & 3;

    // Only the water inside the camera view (plus a margin) needs re-indexing.
    const v = this.scene.cameras.main.worldView;
    const tx0 = Math.floor((v.x - TILE * 2) / TILE);
    const tx1 = Math.floor((v.right + TILE * 2) / TILE);
    const ty0 = Math.floor((v.y - TILE * 2) / TILE);
    const ty1 = Math.floor((v.bottom + TILE * 2) / TILE);
    const f = this.waterFrame;
    const list = this.waterTiles;
    for (let i = 0; i < list.length; i++) {
      const w = list[i];
      if (w.tx < tx0 || w.tx > tx1 || w.ty < ty0 || w.ty > ty1) continue;
      w.tile.index = w.base + f;
    }
  }

  // ───────────────────────────────── queries ─────────────────────────────────

  /** Is this world position inside a blocked tile? */
  isBlockedAt(x: number, y: number): boolean {
    const tx = Math.floor(x / TILE);
    const ty = Math.floor(y / TILE);
    if (tx < 0 || ty < 0 || tx >= MAP_W || ty >= MAP_H) return true;
    return this.map.blocked[ty * MAP_W + tx] === 1;
  }

  /** Is this world position a sensible place to stand or spawn? */
  isOpenAt(x: number, y: number): boolean {
    const tx = Math.floor(x / TILE);
    const ty = Math.floor(y / TILE);
    if (tx < 0 || ty < 0 || tx >= MAP_W || ty >= MAP_H) return false;
    return this.map.open[ty * MAP_W + tx] === 1;
  }

  /** Used to pick impact particles and footstep sounds. */
  surfaceAt(x: number, y: number): SurfaceKind {
    const tx = Math.floor(x / TILE);
    const ty = Math.floor(y / TILE);
    if (tx < 0 || ty < 0 || tx >= MAP_W || ty >= MAP_H) return 'stone';
    const id = ty * MAP_W + tx;
    if (this.deckMask[id]) return 'wood';
    switch (this.map.terrain[id] as Terrain) {
      case Terrain.Grass: return 'grass';
      case Terrain.Dirt: case Terrain.Mud: return 'dirt';
      case Terrain.Path: case Terrain.Rocky: return 'stone';
      case Terrain.Snow: return 'snow';
      case Terrain.WaterShallow: case Terrain.WaterDeep: return 'water';
      default: return 'grass';
    }
  }

  destroy(): void {
    for (const c of this.canopies) c.destroy();
    for (const p of this.propImages) p.destroy();
    for (const t of this.torchSprites) t.destroy();
    this.canopies = [];
    this.propImages = [];
    this.torchSprites = [];
    this.buckets = [];
    this.waterTiles = [];
    this.solids?.clear(true, true);
    this.tilemap?.destroy();
    this.overlayMap?.destroy();
  }
}
