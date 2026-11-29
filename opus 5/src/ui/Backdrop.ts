import Phaser from 'phaser';
import { FOG } from '../config';
import { repaintGradient } from './Theme';

/**
 * The moody animated backdrop shared by the menu, settings and results screens:
 * a graded sky, stars, a moon (or a rising sun), parallax fog, a silhouette treeline
 * and a vignette. One object, laid out from `layout(w, h)`.
 *
 * OWNER: agent A7.
 */

export type Mood = 'night' | 'dawn' | 'death';

const MOODS: Record<Mood, {
  top: number; bottom: number; fogTint: number; fogAlpha: number;
  ground: number; tree: number; treeFar: number; stars: number;
}> = {
  night: {
    top: 0x060a16, bottom: 0x18203a, fogTint: 0x7f91bd, fogAlpha: 1,
    ground: 0x05070d, tree: 0x070b16, treeFar: 0x121a30, stars: 0.9,
  },
  dawn: {
    top: 0x3c2a4a, bottom: 0xffa551, fogTint: 0xffd9ab, fogAlpha: 0.6,
    ground: 0x1b0f12, tree: 0x1d1014, treeFar: 0x3a222a, stars: 0.18,
  },
  death: {
    top: 0x04050a, bottom: 0x160a10, fogTint: 0x6a5a72, fogAlpha: 1.25,
    ground: 0x03040a, tree: 0x05060c, treeFar: 0x0c1020, stars: 0.3,
  },
};

interface TreeItem { img: Phaser.GameObjects.Image; fx: number; fy: number; row: number; scale: number; }

export class Backdrop {
  private scene: Phaser.Scene;
  private mood: Mood;
  private sky!: Phaser.GameObjects.Graphics;
  private stars!: Phaser.GameObjects.Graphics;
  private starSeeds: { x: number; y: number; r: number; a: number; tw: number }[] = [];
  private fogs: { ts: Phaser.GameObjects.TileSprite; cfg: typeof FOG.layers[number] }[] = [];
  private trees: TreeItem[] = [];
  private ground!: Phaser.GameObjects.Graphics;
  private vignette: Phaser.GameObjects.Image | null = null;
  private celestial: Phaser.GameObjects.Image | null = null;
  private halo: Phaser.GameObjects.Image | null = null;
  private embers: Phaser.GameObjects.Particles.ParticleEmitter | null = null;
  private drift = 0;
  private t = 0;
  /** 0..1 — how far the sun has risen on the dawn backdrop. */
  sunRise = 0;

  constructor(scene: Phaser.Scene, mood: Mood = 'night') {
    this.scene = scene;
    this.mood = mood;
  }

  create(): void {
    const s = this.scene;
    const m = MOODS[this.mood];
    const w = s.scale.width, h = s.scale.height;

    this.sky = s.add.graphics().setDepth(0);
    repaintGradient(this.sky, w, h, m.top, m.bottom);

    this.stars = s.add.graphics().setDepth(1);
    const rnd = new Phaser.Math.RandomDataGenerator(['opg-backdrop']);
    for (let i = 0; i < 150; i++) {
      this.starSeeds.push({
        x: rnd.frac(), y: rnd.frac() * 0.62, r: rnd.between(1, 2),
        a: 0.25 + rnd.frac() * 0.65, tw: rnd.frac() * Math.PI * 2,
      });
    }

    // Moon (night / death) or sun (dawn).
    const celKey = this.mood === 'dawn' ? 'sun' : 'moon';
    if (s.textures.exists('light_soft')) {
      this.halo = s.add.image(0, 0, 'light_soft')
        .setBlendMode(Phaser.BlendModes.ADD)
        .setTint(this.mood === 'dawn' ? 0xffb860 : 0x9fc4ff)
        .setAlpha(this.mood === 'death' ? 0.18 : 0.45)
        .setDepth(2);
    }
    if (s.textures.exists(celKey)) {
      this.celestial = s.add.image(0, 0, celKey)
        .setDepth(this.mood === 'dawn' ? 46 : 3)
        .setAlpha(this.mood === 'death' ? 0.4 : 0.92);
      if (this.mood === 'dawn') this.celestial.setBlendMode(Phaser.BlendModes.ADD);
    }

    // Parallax fog.
    FOG.layers.forEach((cfg, i) => {
      if (!s.textures.exists(cfg.key)) return;
      const ts = s.add.tileSprite(0, 0, w, h, cfg.key)
        .setOrigin(0, 0)
        .setTint(m.fogTint)
        .setAlpha(Phaser.Math.Clamp(cfg.alpha * m.fogAlpha, 0, 1))
        .setTileScale(cfg.scale, cfg.scale)
        .setBlendMode(Phaser.BlendModes.SCREEN)
        .setDepth(10 + i);
      this.fogs.push({ ts, cfg });
    });

    // Silhouette treeline: a far row and a near row.
    const keys = ['tree_pine_a', 'tree_pine_b', 'tree_dead_a', 'tree_dead_b'];
    const bigKeys = ['building_barn', 'building_church', 'building_cabin_a'];
    const trnd = new Phaser.Math.RandomDataGenerator(['opg-trees']);
    const mk = (row: number, count: number) => {
      for (let i = 0; i < count; i++) {
        const far = row === 0;
        const useBig = far && i % 7 === 3;
        const pool = useBig ? bigKeys : keys;
        const key = pool[trnd.between(0, pool.length - 1)];
        if (!s.textures.exists(key)) continue;
        const img = s.add.image(0, 0, key)
          .setOrigin(0.5, 1)
          .setTint(far ? m.treeFar : m.tree)
          .setDepth(far ? 20 : 30);
        let scale = far ? 0.85 + trnd.frac() * 0.45 : 1.45 + trnd.frac() * 0.75;
        if (useBig) scale *= 0.62;
        this.trees.push({
          img,
          fx: (i + trnd.frac() * 0.7) / count,
          fy: far ? 0.875 : 1.012,
          row,
          scale,
        });
      }
    };
    mk(0, 20);
    mk(1, 11);

    this.ground = s.add.graphics().setDepth(40);

    if (s.textures.exists('ember')) {
      this.embers = s.add.particles(0, 0, 'ember', {
        x: { min: 0, max: w },
        y: h + 12,
        lifespan: { min: 5200, max: 9000 },
        speedY: { min: -52, max: -16 },
        speedX: { min: -16, max: 16 },
        scale: { start: this.mood === 'dawn' ? 1.3 : 1.0, end: 0 },
        alpha: { start: this.mood === 'death' ? 0.3 : 0.7, end: 0 },
        quantity: 1,
        frequency: this.mood === 'death' ? 340 : 170,
        blendMode: 'ADD',
        tint: this.mood === 'dawn' ? 0xffd089 : 0xffa554,
      }).setDepth(45);
    }

    if (s.textures.exists('vignette')) {
      this.vignette = s.add.image(0, 0, 'vignette')
        .setOrigin(0.5, 0.5)
        .setAlpha(this.mood === 'death' ? 1 : this.mood === 'dawn' ? 0.5 : 0.72)
        .setDepth(50);
    }

    this.layout(w, h);
  }

  layout(w: number, h: number): void {
    const m = MOODS[this.mood];
    repaintGradient(this.sky, w, h, m.top, m.bottom);

    this.stars.clear();
    for (const st of this.starSeeds) {
      this.stars.fillStyle(0xdfe6f2, st.a * m.stars);
      this.stars.fillRect(Math.round(st.x * w), Math.round(st.y * h), st.r, st.r);
    }

    for (const f of this.fogs) {
      f.ts.setSize(w, h);
      f.ts.setPosition(0, 0);
    }

    const cx = this.mood === 'dawn' ? w * 0.5 : w - Math.min(180, w * 0.13);
    const cy = this.mood === 'dawn' ? h * 0.78 - this.sunRise * h * 0.36 : h * 0.145;
    const cscale = this.mood === 'dawn' ? 2.3 : 1.15;
    this.celestial?.setPosition(Math.round(cx), Math.round(cy)).setScale(cscale);
    this.halo?.setPosition(Math.round(cx), Math.round(cy))
      .setScale(this.mood === 'dawn' ? 7.5 : 3.4);

    for (const t of this.trees) {
      t.img.setPosition(Math.round(t.fx * w + (t.row === 0 ? 0 : 0)), Math.round(t.fy * h));
      t.img.setScale(t.scale);
    }

    this.ground.clear();
    this.ground.fillStyle(MOODS[this.mood].ground, 1);
    this.ground.fillRect(0, Math.round(h * 0.965), w, Math.ceil(h * 0.05));

    this.embers?.setConfig({
      x: { min: 0, max: w },
      y: h + 12,
    } as Phaser.Types.GameObjects.Particles.ParticleEmitterConfig);

    if (this.vignette) {
      this.vignette.setPosition(w / 2, h / 2);
      this.vignette.setDisplaySize(w + 4, h + 4);
    }
  }

  /** Tighten the vignette (used by the defeat screen as the dark closes in). */
  setVignette(alpha: number, inset = 0): void {
    if (!this.vignette) return;
    this.vignette.setAlpha(alpha);
    const w = this.scene.scale.width, h = this.scene.scale.height;
    this.vignette.setDisplaySize(w + 4 + inset, h + 4 + inset);
  }

  /** 0..1 sun height for the victory screen. */
  setSunRise(v: number): void {
    this.sunRise = Phaser.Math.Clamp(v, 0, 1);
    this.layout(this.scene.scale.width, this.scene.scale.height);
  }

  update(_time: number, dt: number): void {
    this.t += dt;
    this.drift += dt;
    this.fogs.forEach((f, i) => {
      f.ts.tilePositionX += f.cfg.driftX * dt * (0.5 + i * 0.35);
      f.ts.tilePositionY += f.cfg.driftY * dt * 0.3;
    });
    // Slow camera-like parallax on the treeline.
    const sway = Math.sin(this.t * 0.14);
    for (const t of this.trees) {
      const amp = t.row === 0 ? 5 : 13;
      t.img.x = Math.round(t.fx * this.scene.scale.width + sway * amp);
    }
    // Star twinkle, cheap: repaint every ~0.2s.
    if (this.t % 0.2 < dt) {
      const w = this.scene.scale.width, h = this.scene.scale.height;
      const m = MOODS[this.mood];
      this.stars.clear();
      for (const st of this.starSeeds) {
        const a = st.a * m.stars * (0.68 + 0.32 * Math.sin(this.t * 1.6 + st.tw));
        this.stars.fillStyle(0xdfe6f2, a);
        this.stars.fillRect(Math.round(st.x * w), Math.round(st.y * h), st.r, st.r);
      }
    }
    if (this.celestial && this.mood !== 'dawn') {
      this.celestial.y += Math.sin(this.t * 0.3) * 0.06;
    }
  }

  destroy(): void {
    this.sky?.destroy();
    this.stars?.destroy();
    this.ground?.destroy();
    this.vignette?.destroy();
    this.celestial?.destroy();
    this.halo?.destroy();
    this.embers?.destroy();
    this.fogs.forEach((f) => f.ts.destroy());
    this.trees.forEach((t) => t.img.destroy());
    this.fogs = [];
    this.trees = [];
  }
}
