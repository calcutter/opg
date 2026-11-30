import Phaser from 'phaser';
import { GAME_W, GAME_H, DEPTH, TORCHES, PLAYER, TEX } from '../config.js';
import LightingSystem from '../fx/Lighting.js';
import FogSystem from '../fx/Fog.js';
import DawnPipeline from '../fx/DawnPipeline.js';

/**
 * Lighting / fog dev scene:  http://localhost:5181/?dev=light
 *  WASD move, mouse aim, F flashlight, LMB muzzle flash (shift = big),
 *  [ / ] scrub progress, 1-5 jump to presets, G fog, P dawn pipeline, L lighting on/off, S sun on/off
 */
const AREA_W = 3000, AREA_H = 2000;

export default class DevLight extends Phaser.Scene {
  constructor() { super('DevLight'); }

  create() {
    this.ensureTextures();
    this.cameras.main.setBounds(0, 0, AREA_W, AREA_H);
    this.physics.world.setBounds(0, 0, AREA_W, AREA_H);

    // ground
    this.add.tileSprite(0, 0, AREA_W, AREA_H, this.groundKey, this.groundFrame).setOrigin(0).setDepth(DEPTH.GROUND);

    // reference props
    const rnd = new Phaser.Math.RandomDataGenerator(['opg-light']);
    for (let i = 0; i < 60; i++) {
      const key = rnd.pick(['tree_pine_1', 'tree_pine_2', 'tree_oak']);
      this.add.image(rnd.between(40, AREA_W - 40), rnd.between(40, AREA_H - 40), key).setDepth(DEPTH.PROP_HIGH);
    }
    const houses = [[600, 500], [1200, 700], [1900, 450], [2400, 1100], [900, 1400], [1700, 1500], [500, 1100]];
    for (const [x, y] of houses) this.add.image(x, y, rnd.pick(['house_1', 'house_2', 'house_3'])).setDepth(DEPTH.PROP_LOW);
    for (let i = 0; i < 25; i++) this.add.image(rnd.between(0, AREA_W), rnd.between(0, AREA_H), 'crate').setDepth(DEPTH.PROP_LOW);

    // systems - fog BELOW the lightmap, lightmap on top of everything in the world
    this.fog = new FogSystem(this);
    this.lighting = new LightingSystem(this);

    // ~40 torches
    this.torches = [];
    for (let i = 0; i < 40; i++) {
      const x = rnd.between(80, AREA_W - 80), y = rnd.between(80, AREA_H - 80);
      this.add.image(x, y, 'torch').setDepth(DEPTH.PROP_LOW);
      this.torches.push(this.lighting.addLight({ x, y, radius: TORCHES.radius, color: TORCHES.color, intensity: 1, flicker: 1 }));
    }

    // player stand-in
    this.player = this.physics.add.image(AREA_W / 2, AREA_H / 2, 'player_shovel').setDepth(DEPTH.ENTITY);
    this.player.setCircle(PLAYER.radius, this.player.width / 2 - PLAYER.radius, this.player.height / 2 - PLAYER.radius);
    this.player.setCollideWorldBounds(true);
    this.cameras.main.startFollow(this.player, true, 0.12, 0.12);
    this.lighting.setPlayer(this.player);
    this.flashlight = true;
    this.lighting.setFlashlight(true);

    // dawn pipeline (toggle with P)
    this.dawn = DawnPipeline.attach(this.cameras.main);
    this.dawnOn = !!this.dawn;

    // input
    this.keys = this.input.keyboard.addKeys('W,A,S,D,UP,DOWN,LEFT,RIGHT,OPEN_BRACKET,CLOSED_BRACKET,SHIFT');
    this.input.keyboard.on('keydown-F', () => { this.flashlight = !this.flashlight; this.lighting.setFlashlight(this.flashlight); });
    this.input.keyboard.on('keydown-G', () => this.fog.setVisible(!this.fog.visible));
    this.input.keyboard.on('keydown-L', () => this.lighting.setEnabled(!this.lighting.enabled));
    this.input.keyboard.on('keydown-S', () => { this.lighting.sunEnabled = !this.lighting.sunEnabled; });
    this.input.keyboard.on('keydown-P', () => {
      if (this.dawnOn) { DawnPipeline.detach(this.cameras.main); this.dawn = null; this.dawnOn = false; }
      else { this.dawn = DawnPipeline.attach(this.cameras.main); this.dawnOn = !!this.dawn; }
    });
    const presets = { ONE: 0, TWO: 0.5, THREE: 0.85, FOUR: 0.92, FIVE: 1 };
    for (const [k, v] of Object.entries(presets)) this.input.keyboard.on(`keydown-${k}`, () => { this.progress = v; });
    this.input.on('pointerdown', (p) => {
      if (p.leftButtonDown()) {
        const big = this.keys.SHIFT.isDown;
        const d = 34;
        this.events.emit('fx:muzzle', this.player.x + Math.cos(this.player.rotation) * d, this.player.y + Math.sin(this.player.rotation) * d, big);
      }
    });

    this.progress = 0;
    this.hud = this.add.text(12, 10, '', { fontFamily: 'monospace', fontSize: 16, color: '#ffffff', backgroundColor: '#00000088', padding: { x: 8, y: 6 } })
      .setScrollFactor(0).setDepth(DEPTH.OVERLAY);
    this.fpsAcc = 0; this.fpsN = 0; this.fpsShown = 60;

    // expose for console poking
    window.__devLight = this;
  }

  update(time, delta) {
    const k = this.keys, pl = this.player;
    const sp = PLAYER.speed;
    let vx = 0, vy = 0;
    if (k.A.isDown || k.LEFT.isDown) vx -= 1;
    if (k.D.isDown || k.RIGHT.isDown) vx += 1;
    if (k.W.isDown || k.UP.isDown) vy -= 1;
    if (k.S.isDown || k.DOWN.isDown) vy += 1;
    const len = Math.hypot(vx, vy) || 1;
    pl.setVelocity(vx / len * sp, vy / len * sp);
    const ptr = this.input.activePointer;
    pl.setRotation(Phaser.Math.Angle.Between(pl.x, pl.y, ptr.worldX, ptr.worldY));

    const scrub = (k.SHIFT.isDown ? 0.5 : 0.15) * delta * 0.001;
    if (k.OPEN_BRACKET.isDown) this.progress = Math.max(0, this.progress - scrub);
    if (k.CLOSED_BRACKET.isDown) this.progress = Math.min(1, this.progress + scrub);

    this.lighting.setProgress(this.progress);
    this.fog.setIntensity(1 - this.progress * 0.6);
    if (this.dawn) this.dawn.setProgress(this.progress);
    this.fog.update(time, delta);
    this.lighting.update(time, delta);

    this.fpsAcc += delta; this.fpsN++;
    if (this.fpsAcc >= 500) { this.fpsShown = Math.round(1000 * this.fpsN / this.fpsAcc); this.fpsAcc = 0; this.fpsN = 0; }
    const a = this.lighting.getAmbient();
    this.hud.setText(
      `fps ${this.fpsShown}   progress ${this.progress.toFixed(3)}   ambient ${a.map((v) => v.toFixed(2)).join(' ')}\n` +
      `flashlight ${this.flashlight ? 'ON' : 'off'} (F)  fog ${this.fog.visible ? 'ON' : 'off'} (G)  dawnFX ${this.dawnOn ? 'ON' : 'off'} (P)  ` +
      `lighting ${this.lighting.enabled ? 'ON' : 'off'} (L)  sun ${this.lighting.sunEnabled ? 'ON' : 'off'} (S)\n` +
      `WASD move  mouse aim  LMB muzzle (shift=big)  [ ] scrub (shift=fast)  1-5 presets  lights ${this.lighting.lights.length}`
    );
  }

  // --------------------------------------------------------- textures ----

  /** Replace Preload's labelled placeholders with usable runtime art for the keys this scene depends on. */
  ensureTextures() {
    const isPlaceholder = (key) => {
      if (!this.textures.exists(key)) return true;
      const src = this.textures.get(key).getSourceImage();
      return typeof HTMLCanvasElement !== 'undefined' && src instanceof HTMLCanvasElement;
    };
    const replace = (key, canvas) => {
      if (this.textures.exists(key)) this.textures.remove(key);
      this.textures.addCanvas(key, canvas);
    };

    if (isPlaceholder('light_radial')) replace('light_radial', makeRadial(TEX.light_radial.w));
    if (isPlaceholder('light_cone')) replace('light_cone', makeCone(TEX.light_cone.w, TEX.light_cone.h));
    if (isPlaceholder('fog_1')) replace('fog_1', makeFog(TEX.fog_1.w, 11));
    if (isPlaceholder('fog_2')) replace('fog_2', makeFog(TEX.fog_2.w, 23));

    if (isPlaceholder('tiles')) {
      replace('dev_ground', makeGround(192));
      this.groundKey = 'dev_ground'; this.groundFrame = undefined;
    } else {
      this.groundKey = 'tiles'; this.groundFrame = 0;
    }
  }
}

// ------------------------------------------------------------ generators ----

function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }

function makeRadial(size) {
  const c = canvas(size, size), ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size), d = img.data;
  const r = size / 2;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const dx = (x + 0.5 - r) / r, dy = (y + 0.5 - r) / r;
    const dist = Math.min(1, Math.hypot(dx, dy));
    const f = 1 - dist;
    const a = f * f * (3 - 2 * f) * (0.35 + 0.65 * f); // smooth, hot centre, long tail
    const i = (y * size + x) * 4;
    d[i] = d[i + 1] = d[i + 2] = 255; d[i + 3] = Math.round(a * 255);
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

function makeCone(w, h) {
  const c = canvas(w, h), ctx = c.getContext('2d');
  const img = ctx.createImageData(w, h), d = img.data;
  const ax = 16, ay = h / 2;
  const half = Math.atan2(h / 2, w - ax);         // cone fills the texture height at the far edge
  const maxLen = w - ax;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    d[i] = d[i + 1] = d[i + 2] = 255;
    const dx = x + 0.5 - ax, dy = y + 0.5 - ay;
    if (dx <= 0) { d[i + 3] = 0; continue; }
    const ang = Math.abs(Math.atan2(dy, dx));
    const dist = Math.hypot(dx, dy) / maxLen;
    const edge = 1 - Phaser.Math.Clamp((ang - half * 0.55) / (half * 0.45), 0, 1);
    const angular = edge * edge * (3 - 2 * edge);
    const falloff = Math.pow(Phaser.Math.Clamp(1 - dist, 0, 1), 1.4);
    const near = Phaser.Math.Clamp(dist * 14, 0, 1);  // don't blow out right at the apex
    d[i + 3] = Math.round(255 * angular * falloff * (0.3 + 0.7 * near));
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

/** Tileable fbm value noise, white with alpha. */
function makeFog(size, seed) {
  const c = canvas(size, size), ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size), d = img.data;
  let s = seed * 9301 + 49297;
  const rnd = () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; };
  const octaves = [[8, 0.5], [16, 0.3], [32, 0.15], [64, 0.05]].map(([n, amp]) => {
    const g = new Float32Array(n * n);
    for (let i = 0; i < g.length; i++) g[i] = rnd();
    return { n, amp, g };
  });
  const sm = (t) => t * t * (3 - 2 * t);
  const out = new Float32Array(size * size);
  let min = 1, max = 0;
  for (const { n, amp, g } of octaves) {
    const cell = size / n;
    for (let y = 0; y < size; y++) {
      const fy = y / cell, y0 = Math.floor(fy), ty = sm(fy - y0), y1 = (y0 + 1) % n;
      for (let x = 0; x < size; x++) {
        const fx = x / cell, x0 = Math.floor(fx), tx = sm(fx - x0), x1 = (x0 + 1) % n;
        const a = g[y0 * n + x0], b = g[y0 * n + x1], cc = g[y1 * n + x0], dd = g[y1 * n + x1];
        const v = (a + (b - a) * tx) * (1 - ty) + (cc + (dd - cc) * tx) * ty;
        out[y * size + x] += v * amp;
      }
    }
  }
  for (let i = 0; i < out.length; i++) { if (out[i] < min) min = out[i]; if (out[i] > max) max = out[i]; }
  for (let i = 0; i < out.length; i++) {
    let v = (out[i] - min) / (max - min);
    v = Phaser.Math.Clamp((v - 0.3) / 0.7, 0, 1);
    v = v * v;
    d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = 255; d[i * 4 + 3] = Math.round(v * 255);
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

function makeGround(size) {
  const c = canvas(size, size), ctx = c.getContext('2d');
  const n = 4, cell = size / n;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    ctx.fillStyle = (x + y) % 2 ? '#4f7a3a' : '#5c8a44';
    ctx.fillRect(x * cell, y * cell, cell, cell);
  }
  ctx.fillStyle = '#7a6a48';
  ctx.fillRect(0, size * 0.42, size, size * 0.16);
  return c;
}
