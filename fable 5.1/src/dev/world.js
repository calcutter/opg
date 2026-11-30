// Dev scene: ?dev=world[&seed=123]
// WASD/arrows move a dummy player (Shift = fast), -/= zoom, M minimap, N new seed, R same seed.
import Phaser from 'phaser';
import { TILE, MAP_W, MAP_H, WORLD_W, WORLD_H, T, DEPTH, PLAYER } from '../config.js';
import { generateMap } from '../world/MapGenerator.js';
import { buildWorld } from '../world/WorldBuilder.js';

const MINI_SCALE = 4; // px per tile

const FAMILY_COLOR = (t) => {
  if (t === T.CLIFF) return 0x5a5a66;
  if (t >= T.WATER_A && t <= T.WATER_DEEP) return t === T.WATER_DEEP ? 0x1c3f8a : 0x2f6bd0;
  if (t === T.BRIDGE_H || t === T.BRIDGE_V) return 0xb07a3a;
  if (t === T.SAND) return 0xd8c48a;
  if (t === T.PATH_A || t === T.PATH_B) return 0xa89a80;
  if (t === T.GRAVEL) return 0xc4b89a;
  if (t === T.GRAVE_DIRT) return 0x5c4630;
  if (t === T.SNOW_A || t === T.SNOW_B) return 0xe8eef4;
  if (t === T.ROCKY) return 0x8a8a80;
  if (t === T.NEEDLES || t === T.GRASS_DARK) return 0x2d5a2a;
  if (t === T.DIRT_A || t === T.DIRT_B || t === T.MUD) return 0x7a5a3a;
  if (t === T.GRASS_FLOWERS) return 0x7ab050;
  return 0x4f8a3c;
};

export default class DevWorld extends Phaser.Scene {
  constructor() { super('DevWorld'); }

  init(data) {
    const url = new URLSearchParams(location.search).get('seed');
    this.seed = data && data.seed != null ? data.seed : (url != null ? Number(url) : Math.floor(Math.random() * 1e6));
  }

  create() {
    const t0 = performance.now();
    this.map = generateMap(this.seed);
    const t1 = performance.now();
    this.world = buildWorld(this, this.map);
    const t2 = performance.now();
    console.log(`[dev/world] seed ${this.seed} generate ${(t1 - t0).toFixed(1)} ms, build ${(t2 - t1).toFixed(1)} ms`, this.map.stats);

    // dummy player
    const { x, y } = this.world.spawn;
    this.player = this.add.circle(x, y, PLAYER.radius, 0xffe070).setDepth(DEPTH.ENTITY + y / WORLD_H);
    this.physics.add.existing(this.player);
    this.player.body.setCircle(PLAYER.radius).setCollideWorldBounds(true);
    this.physics.add.collider(this.player, this.world.layer);
    this.physics.add.collider(this.player, this.world.solids);

    // markers: torches (orange rings), crate spots (yellow squares), spawn (white)
    const g = this.add.graphics().setDepth(DEPTH.PROP_HIGH + 1);
    g.lineStyle(2, 0xff9030, 0.9);
    for (const t of this.world.torches) g.strokeCircle(t.x, t.y, 20);
    g.lineStyle(2, 0xffe030, 0.9);
    for (const c of this.world.crateSpots) g.strokeRect(c.x - 14, c.y - 14, 28, 28);
    g.lineStyle(2, 0xffffff, 0.8); g.strokeCircle(x, y, 26);
    this.markers = g;

    const cam = this.cameras.main;
    cam.setBounds(0, 0, WORLD_W, WORLD_H);
    cam.startFollow(this.player, true, 0.15, 0.15);
    cam.setZoom(1);

    this.keys = this.input.keyboard.addKeys('W,A,S,D,UP,DOWN,LEFT,RIGHT,SHIFT,M,N,R,MINUS,PLUS');
    this.input.keyboard.on('keydown-M', () => this.toggleMinimap());
    this.input.keyboard.on('keydown-N', () => this.scene.restart({ seed: Math.floor(Math.random() * 1e6) }));
    this.input.keyboard.on('keydown-R', () => this.scene.restart({ seed: this.seed }));
    this.input.keyboard.on('keydown', (ev) => {
      if (ev.key === '-' || ev.key === '_') cam.setZoom(Math.max(0.2, cam.zoom / 1.25));
      else if (ev.key === '=' || ev.key === '+') cam.setZoom(Math.min(3, cam.zoom * 1.25));
    });
    this.autoMove = null; // {vx, vy} normalised, set from the console to drive the dummy
    window.__devWorld = this;

    const s = this.map.stats;
    this.info = this.add.text(12, 10,
      `seed ${this.seed}   buildings ${this.map.buildings.length}  props ${this.map.props.length} (trees ${s.trees})  torches ${this.map.torches.length}  crates ${this.map.crates.length}  reach ${(s.reachFrac * 100).toFixed(1)}%  open ${this.map.openCells.length}\n` +
      `WASD move (Shift fast)   -/= zoom   M minimap   N new seed   R regen`,
      { fontFamily: 'monospace', fontSize: 15, color: '#ffffff', backgroundColor: '#00000090', padding: { x: 6, y: 4 } })
      .setScrollFactor(0).setDepth(300);
    this.fpsText = this.add.text(12, 60, '', { fontFamily: 'monospace', fontSize: 15, color: '#9f9', backgroundColor: '#00000090', padding: { x: 6, y: 4 } }).setScrollFactor(0).setDepth(300);

    this.minimap = null;
    this.miniDot = null;
    this.events.once('shutdown', () => { this.world.destroy(); });
  }

  toggleMinimap() {
    if (this.minimap) { this.minimap.destroy(); this.miniDot.destroy(); this.minimap = null; this.miniDot = null; return; }
    const m = this.map, S = MINI_SCALE;
    const ox = this.scale.width - MAP_W * S - 16, oy = 16;
    const g = this.add.graphics().setScrollFactor(0).setDepth(310);
    g.fillStyle(0x000000, 0.85).fillRect(ox - 4, oy - 4, MAP_W * S + 8, MAP_H * S + 8);
    for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) {
      g.fillStyle(FAMILY_COLOR(m.ground[y * MAP_W + x]), 1).fillRect(ox + x * S, oy + y * S, S, S);
    }
    // building footprints
    g.fillStyle(0xc03030, 1);
    for (const b of m.buildings) g.fillRect(ox + (b.x - b.w / 2) / TILE * S, oy + (b.y - b.h / 2) / TILE * S, b.w / TILE * S, b.h / TILE * S);
    // trees / boulders / fences
    for (const p of m.props) {
      if (!p.solid) continue;
      const px = ox + p.x / TILE * S, py = oy + p.y / TILE * S;
      if (p.key.startsWith('tree')) g.fillStyle(0x163d14, 1).fillRect(px - 1.5, py - 1.5, 3, 3);
      else if (p.key.startsWith('boulder')) g.fillStyle(0xaaaaaa, 1).fillRect(px - 1.5, py - 1.5, 3, 3);
      else if (p.key.startsWith('fence')) g.fillStyle(0xe0c080, 1).fillRect(px - 1, py - 1, 2, 2);
    }
    // unreachable walkable cells (magenta)
    g.fillStyle(0xff00ff, 0.8);
    for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) {
      const i = y * MAP_W + x;
      if (!m.solid[i] && !m.walkable[i] && !m.zone[i]) g.fillRect(ox + x * S + 1, oy + y * S + 1, S - 2, S - 2);
    }
    g.fillStyle(0xff9030, 1);
    for (const t of m.torches) g.fillRect(ox + t.x / TILE * S - 1.5, oy + t.y / TILE * S - 1.5, 3, 3);
    g.fillStyle(0xffe030, 1);
    for (const c of m.crates) g.fillRect(ox + c.x / TILE * S - 2, oy + c.y / TILE * S - 2, 4, 4);
    g.lineStyle(2, 0xffffff, 1).strokeCircle(ox + m.spawn.x / TILE * S, oy + m.spawn.y / TILE * S, 5);
    this.minimap = g;
    this.miniDot = this.add.graphics().setScrollFactor(0).setDepth(311);
    this.miniOrigin = { ox, oy };
  }

  update(time, dt) {
    const k = this.keys;
    const speed = k.SHIFT.isDown ? PLAYER.speed * 2.5 : PLAYER.speed;
    let vx = (k.D.isDown || k.RIGHT.isDown ? 1 : 0) - (k.A.isDown || k.LEFT.isDown ? 1 : 0);
    let vy = (k.S.isDown || k.DOWN.isDown ? 1 : 0) - (k.W.isDown || k.UP.isDown ? 1 : 0);
    if (this.autoMove) { vx = this.autoMove.vx; vy = this.autoMove.vy; }
    const len = Math.hypot(vx, vy) || 1;
    this.player.body.setVelocity(vx / len * speed, vy / len * speed);
    this.player.setDepth(DEPTH.ENTITY + this.player.y / WORLD_H);
    if (this.miniDot) {
      const { ox, oy } = this.miniOrigin;
      this.miniDot.clear().fillStyle(0x00ffff, 1).fillCircle(ox + this.player.x / TILE * MINI_SCALE, oy + this.player.y / TILE * MINI_SCALE, 4);
    }
    if ((time | 0) % 10 === 0) {
      const p = this.player;
      this.fpsText.setText(`fps ${this.game.loop.actualFps.toFixed(0)}   pos ${p.x | 0},${p.y | 0}  tile ${(p.x / TILE) | 0},${(p.y / TILE) | 0}   zoom ${this.cameras.main.zoom.toFixed(2)}`);
    }
  }
}
