import Phaser from 'phaser';
import { DEPTH, TILE, MAP_W, MAP_H, TORCH } from '../config';
import { Terrain } from '../core/types';
import type { MapData, PropSpec, SurfaceKind } from '../core/types';
import { propBody, propMeta, tileGroup } from '../core/Assets';
import { Rng } from '../core/Rng';
import type { GameScene } from '../scenes/GameScene';

/**
 * Turns MapData into actual Phaser objects: the tilemap layers, the prop sprites with
 * their static collision bodies, canopies that draw over the player, torch sprites and
 * their registered lights, animated water and ground decals.
 *
 * OWNER: agent A3 (together with MapGen).
 */
export class WorldRenderer {
  private scene: GameScene;
  private map!: MapData;
  private tilemap!: Phaser.Tilemaps.Tilemap;
  private groundLayer!: Phaser.Tilemaps.TilemapLayer;
  private overlayLayer!: Phaser.Tilemaps.TilemapLayer;

  /** Everything the player and enemies collide with. */
  solids!: Phaser.Physics.Arcade.StaticGroup;
  /** Tree tops etc. that draw above entities. */
  private canopies: Phaser.GameObjects.Image[] = [];
  private waterFrames = 0;
  private waterTimer = 0;

  constructor(scene: GameScene) { this.scene = scene; }

  create(map: MapData): void {
    this.map = map;
    const rng = new Rng(map.seed ^ 0x5bf03635);

    this.solids = this.scene.physics.add.staticGroup();

    const grass = tileGroup('grass');
    const dirt = tileGroup('dirt');
    const path = tileGroup('path');
    const snow = tileGroup('snow');
    const rocky = tileGroup('rocky');
    const mud = tileGroup('mud');
    const waterD = tileGroup('water_deep');
    const waterS = tileGroup('water_shallow');
    const pools: number[][] = [grass, dirt, path, snow, rocky, mud, waterS, waterD];

    const data: number[][] = [];
    const overlay: number[][] = [];
    for (let y = 0; y < MAP_H; y++) {
      const row: number[] = [];
      const orow: number[] = [];
      for (let x = 0; x < MAP_W; x++) {
        const t = map.terrain[y * MAP_W + x] as Terrain;
        const pool = pools[t] ?? grass;
        row.push(pool.length ? pool[rng.int(0, pool.length - 1)] : 0);
        // Sparse detail overlay on grass.
        const detail = tileGroup('grass_detail');
        orow.push(t === Terrain.Grass && detail.length && rng.bool(0.055)
          ? detail[rng.int(0, detail.length - 1)] : -1);
      }
      data.push(row);
      overlay.push(orow);
    }

    this.tilemap = this.scene.make.tilemap({ data, tileWidth: TILE, tileHeight: TILE });
    const tiles = this.tilemap.addTilesetImage('tiles', 'tiles', TILE, TILE, 0, 0);
    if (!tiles) throw new Error('tileset missing');
    this.groundLayer = this.tilemap.createLayer(0, tiles, 0, 0)!;
    this.groundLayer.setDepth(DEPTH.GROUND);

    const omap = this.scene.make.tilemap({ data: overlay, tileWidth: TILE, tileHeight: TILE });
    const otiles = omap.addTilesetImage('tiles', 'tiles', TILE, TILE, 0, 0)!;
    this.overlayLayer = omap.createLayer(0, otiles, 0, 0)!;
    this.overlayLayer.setDepth(DEPTH.GROUND_DECAL);

    for (const b of map.bridges) this.placeProp(b, false);
    for (const b of map.buildings) this.placeProp(b, true);
    for (const p of map.props) this.placeProp(p, true);

    // Blocked tiles become invisible static bodies (water, cliffs, building interiors).
    for (let y = 0; y < MAP_H; y++) {
      for (let x = 0; x < MAP_W; x++) {
        if (!map.blocked[y * MAP_W + x]) continue;
        const b = this.scene.add.zone(x * TILE + TILE / 2, y * TILE + TILE / 2, TILE, TILE);
        this.scene.physics.add.existing(b, true);
        this.solids.add(b);
      }
    }

    for (const t of map.torches) {
      const s = this.scene.add.sprite(t.x, t.y, 'torch', 0);
      const meta = propMeta('torch');
      s.setOrigin(0.5, meta ? 0.95 : 0.5);
      s.setDepth(DEPTH.ENTITY + t.y);
      s.play('torch-burn');
      this.scene.lighting.addLight(
        t.x, t.y - 36, TORCH.lightRadius, TORCH.lightColor,
        TORCH.lightIntensity, TORCH.flicker,
      );
      this.scene.fx.torchEmbers(t.x, t.y - 36);
    }
  }

  private placeProp(p: PropSpec, collide: boolean): void {
    const meta = propMeta(p.key);
    const img = this.scene.add.image(p.x, p.y, p.key);
    if (meta) img.setOrigin(meta.origin[0], meta.origin[1]);
    if (p.flipX) img.setFlipX(true);
    const isFlat = p.group === 'bridge';
    img.setDepth(isFlat ? DEPTH.FLAT_PROP : DEPTH.ENTITY + p.y + (p.depthBias ?? 0));

    if (collide) {
      const body = propBody(p);
      if (body) {
        const z = this.scene.add.zone(body.x + body.w / 2, body.y + body.h / 2, body.w, body.h);
        this.scene.physics.add.existing(z, true);
        this.solids.add(z);
      }
    }

    if (p.canopy && meta) {
      // Redraw the top 55% of the sprite above entities so the player walks "under" it.
      const h = Math.round(meta.h * 0.55);
      const key = `${p.key}__canopy`;
      if (!this.scene.textures.exists(key)) {
        const src = this.scene.textures.get(p.key).getSourceImage() as HTMLImageElement;
        const ct = this.scene.textures.createCanvas(key, meta.w, h);
        ct?.context.drawImage(src, 0, 0, meta.w, h, 0, 0, meta.w, h);
        ct?.refresh();
      }
      const top = this.scene.add.image(p.x, p.y - meta.h * meta.origin[1], key)
        .setOrigin(meta.origin[0], 0)
        .setDepth(DEPTH.CANOPY + p.y);
      if (p.flipX) top.setFlipX(true);
      this.canopies.push(top);
    }
  }

  update(_time: number, dt: number): void {
    // Animate water by cycling the ground layer's water tiles.
    this.waterTimer += dt;
    if (this.waterTimer > 0.22) {
      this.waterTimer = 0;
      this.waterFrames = (this.waterFrames + 1) % 4;
    }
  }

  /** Is this world position inside a blocked tile? */
  isBlockedAt(x: number, y: number): boolean {
    const tx = Math.floor(x / TILE), ty = Math.floor(y / TILE);
    if (tx < 0 || ty < 0 || tx >= MAP_W || ty >= MAP_H) return true;
    return this.map.blocked[ty * MAP_W + tx] === 1;
  }

  /** Is this world position a sensible place to stand or spawn? */
  isOpenAt(x: number, y: number): boolean {
    const tx = Math.floor(x / TILE), ty = Math.floor(y / TILE);
    if (tx < 0 || ty < 0 || tx >= MAP_W || ty >= MAP_H) return false;
    return this.map.open[ty * MAP_W + tx] === 1;
  }

  /** Used to pick impact particles and footstep sounds. */
  surfaceAt(x: number, y: number): SurfaceKind {
    const tx = Math.floor(x / TILE), ty = Math.floor(y / TILE);
    if (tx < 0 || ty < 0 || tx >= MAP_W || ty >= MAP_H) return 'stone';
    switch (this.map.terrain[ty * MAP_W + tx] as Terrain) {
      case Terrain.Grass: return 'grass';
      case Terrain.Dirt: case Terrain.Mud: return 'dirt';
      case Terrain.Path: case Terrain.Rocky: return 'stone';
      case Terrain.Snow: return 'snow';
      case Terrain.WaterShallow: case Terrain.WaterDeep: return 'water';
      default: return 'grass';
    }
  }

  destroy(): void {
    this.canopies.forEach((c) => c.destroy());
    this.canopies = [];
    this.tilemap?.destroy();
  }
}
