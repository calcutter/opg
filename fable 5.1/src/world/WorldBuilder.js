// ---------------------------------------------------------------------------
// WorldBuilder - turns MapData (from MapGenerator) into Phaser objects:
// ground tilemap layer (with collision + animated water), buildings and props
// (static Arcade bodies in world.solids), torch posts + flame sprites.
// ---------------------------------------------------------------------------
import Phaser from 'phaser';
import { TILE, WORLD_W, WORLD_H, DEPTH, SOLID_TILES, WATER_TILES, T } from '../config.js';

const WATER_STEP_MS = 260;

/**
 * @param {Phaser.Scene} scene
 * @param {object} map  MapData from generateMap()
 * @returns {World}
 */
export function buildWorld(scene, map) {
  const W = map.width, H = map.height;

  // ---- tilemap -------------------------------------------------------------
  const rows = new Array(H);
  for (let y = 0; y < H; y++) {
    const row = new Array(W);
    for (let x = 0; x < W; x++) row[x] = map.ground[y * W + x];
    rows[y] = row;
  }
  const tilemap = scene.make.tilemap({ data: rows, tileWidth: TILE, tileHeight: TILE });
  const tileset = tilemap.addTilesetImage('tiles', 'tiles', TILE, TILE, 0, 0);
  const layer = tilemap.createLayer(0, tileset, 0, 0);
  layer.setDepth(DEPTH.GROUND);
  layer.setCollision(SOLID_TILES);

  // water animation: per-cell phase so the surface ripples
  const waterTiles = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const t = map.ground[y * W + x];
    if (t === T.WATER_A || t === T.WATER_B || t === T.WATER_C) {
      const tile = layer.getTileAt(x, y);
      if (tile) waterTiles.push({ tile, phase: (x + y) % 3 });
    }
  }
  let waterStep = 0;
  const waterTimer = scene.time.addEvent({
    delay: WATER_STEP_MS, loop: true,
    callback: () => {
      waterStep = (waterStep + 1) % 3;
      for (let i = 0; i < waterTiles.length; i++) {
        const w = waterTiles[i];
        w.tile.index = WATER_TILES[(w.phase + waterStep) % 3];
      }
    },
  });

  scene.physics.world.setBounds(0, 0, WORLD_W, WORLD_H);

  // ---- solids: buildings + solid props --------------------------------------
  const solids = scene.physics.add.staticGroup();
  const images = [];

  const buildings = map.buildings.map((b) => {
    const img = scene.add.image(b.x, b.y, b.key).setDepth(DEPTH.PROP_HIGH);
    solids.add(img);
    img.body.setSize(b.w, b.h, true);
    img.setData('building', b);
    images.push(img);
    return img;
  });

  const lowDepth = (y) => DEPTH.PROP_LOW + y / WORLD_H;
  const props = map.props.map((p) => {
    const img = scene.add.image(p.x, p.y, p.key);
    if (p.scale) img.setScale(p.scale);
    if (p.flipX) img.setFlipX(true);
    if (p.rotation) img.setRotation(p.rotation);
    img.setDepth(p.depthLayer === 'high' ? DEPTH.PROP_HIGH : lowDepth(p.y));
    if (p.solid) {
      solids.add(img);
      const body = img.body;
      if (p.body) {
        body.setSize(p.body.w, p.body.h, true);
      } else {
        const r = p.radius;
        body.setCircle(r, img.displayWidth / 2 - r, img.displayHeight / 2 - r);
        body.reset(); // re-derive position from the game object + offset, re-insert into the static tree
      }
    }
    img.setData('prop', p);
    images.push(img);
    return img;
  });

  // ---- torches --------------------------------------------------------------
  if (!scene.anims.exists('torch_flame')) {
    scene.anims.create({
      key: 'torch_flame',
      frames: scene.anims.generateFrameNumbers('torch_flame', { start: 0, end: 2 }),
      frameRate: 8,
      repeat: -1,
    });
  }
  const torches = map.torches.map((t) => {
    const post = scene.add.image(t.x, t.y, 'torch').setDepth(lowDepth(t.y));
    const flame = scene.add.sprite(t.x, t.y - 10, 'torch_flame', 0).setDepth(DEPTH.TORCH_FLAME);
    flame.play({ key: 'torch_flame', startFrame: Phaser.Math.Between(0, 2) });
    images.push(post, flame);
    return { x: t.x, y: t.y, post, flame };
  });

  const world = {
    map,
    tilemap,
    layer,
    solids,
    buildings,
    props,
    torches,
    crateSpots: map.crates.map((c) => ({ x: c.x, y: c.y })),
    spawn: { x: map.spawn.x, y: map.spawn.y },
    openCells: map.openCells,
    waterTiles,
    destroy() {
      try { waterTimer.remove(false); } catch (e) { /* scene already gone */ }
      for (const img of images) { if (img && img.scene) img.destroy(); }
      try { if (solids.children) solids.clear(true, true); solids.destroy(); } catch (e) { /* physics already destroyed */ }
      try { layer.destroy(); tilemap.destroy(); } catch (e) { /* ignore */ }
    },
  };
  return world;
}
