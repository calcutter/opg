import Phaser from 'phaser';
import { COLORS } from '../config';
import type { RunStats } from '../core/Events';
import { audio } from '../core/AudioBus';
import { Backdrop } from '../ui/Backdrop';
import { makeButton } from '../ui/Widgets';
import { Panel, clockString, icon as uiIcon, insets, txt } from '../ui/Theme';
import type { Txt } from '../ui/Theme';

interface StatRow { glyph: Phaser.GameObjects.Image | null; key: Txt; value: Txt; }

/**
 * Victory / defeat screen with the run summary.
 *
 * OWNER: agent A7 — victory feels like sunrise (the sun climbs, warm light floods in),
 * defeat like the dark closing in (the vignette tightens over a cold, dead sky).
 */
export class ResultScene extends Phaser.Scene {
  private backdrop!: Backdrop;
  private title!: Txt;
  private titleShadow!: Txt;
  private tagline!: Txt;
  private panel!: Panel;
  private rows: StatRow[] = [];
  private again!: Phaser.GameObjects.Container;
  private menu!: Phaser.GameObjects.Container;
  private won = false;
  private rays: Phaser.GameObjects.Graphics | null = null;
  private t = 0;

  constructor() { super('ResultScene'); }

  create(data: { stats?: RunStats }): void {
    this.rows = [];
    this.t = 0;
    const w = this.scale.width, h = this.scale.height;
    const stats: RunStats = data?.stats
      ?? (this.registry.get('runStats') as RunStats)
      ?? { kills: 0, survived: 0, score: 0, cratesBroken: 0, shotsFired: 0, won: false };
    this.won = stats.won;

    this.backdrop = new Backdrop(this, this.won ? 'dawn' : 'death');
    this.backdrop.create();

    if (this.won) {
      this.rays = this.add.graphics().setBlendMode(Phaser.BlendModes.ADD).setDepth(44);
      this.backdrop.setSunRise(0);
      this.tweens.addCounter({
        from: 0, to: 1, duration: 4200, ease: 'Sine.Out',
        onUpdate: (tw) => this.backdrop.setSunRise(tw.getValue() ?? 0),
      });
      this.cameras.main.flash(900, 255, 220, 170);
    } else {
      this.backdrop.setVignette(0.6, 420);
      this.tweens.addCounter({
        from: 0, to: 1, duration: 2600, ease: 'Quad.InOut',
        onUpdate: (tw) => {
          const v = tw.getValue() ?? 0;
          this.backdrop.setVignette(0.6 + v * 0.4, 420 * (1 - v));
        },
      });
    }

    const headline = this.won ? 'YOU SURVIVED' : 'YOU DIED';
    this.titleShadow = txt(this, 0, 0, headline, { size: 'xl', tint: 0x05070d, letterSpacing: 4 });
    this.titleShadow.setAlpha(0.8).setDepth(60);
    this.title = txt(this, 0, 0, headline, {
      size: 'xl', tint: this.won ? 0xffd79a : COLORS.uiDanger, letterSpacing: 4,
    });
    this.title.setDepth(61);
    this.tagline = txt(this, 0, 0,
      this.won ? 'THE SUN IS UP. THE DEAD ARE STILL.' : 'THE NIGHT TOOK YOU.',
      { size: 'sm', tint: this.won ? 0xffcf9a : COLORS.uiDim, letterSpacing: 2 });
    this.tagline.setDepth(61);

    this.panel = new Panel(this, 0, 0, 560, 290, {
      alpha: 0.92, accent: this.won ? COLORS.uiAccent : COLORS.uiEdge,
    });
    this.panel.setDepth(60);

    const rows: [string, string, string][] = [
      ['gear', 'SURVIVED', clockString(stats.survived)],
      ['skull', 'KILLS', `${stats.kills}`],
      ['heart', 'SCORE', `${stats.score}`],
      ['ammo', 'CRATES SMASHED', `${stats.cratesBroken}`],
      ['shell', 'SHOTS FIRED', `${stats.shotsFired}`],
    ];
    for (const [g, k, v] of rows) {
      const glyph = this.textures.exists('icons') ? uiIcon(this, 0, 0, g, 20, COLORS.uiDim) : null;
      glyph?.setDepth(61);
      const key = txt(this, 0, 0, k, { size: 'sm', tint: COLORS.uiDim, originX: 0, letterSpacing: 1 });
      const value = txt(this, 0, 0, v, {
        size: 'md', tint: this.won ? 0xffe3bb : COLORS.uiText, originX: 1,
      });
      key.setDepth(61); value.setDepth(61);
      this.rows.push({ glyph, key, value });
    }

    this.again = makeButton(this, 0, 0, 'PLAY AGAIN', {
      width: 300, icon: 'shovel',
      onClick: () => { audio().stopMusic(300); this.scene.start('GameScene', {}); },
    });
    this.menu = makeButton(this, 0, 0, 'MAIN MENU', {
      width: 300, icon: 'gear', onClick: () => this.scene.start('MenuScene'),
    });
    this.again.setDepth(61);
    this.menu.setDepth(61);

    this.layout(w, h);
    this.scale.on('resize', this.onResize, this);
    this.input.keyboard?.on('keydown-ESC', this.toMenu, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.scale.off('resize', this.onResize, this);
      this.input.keyboard?.off('keydown-ESC', this.toMenu, this);
      this.backdrop.destroy();
    });

    // Entrance: the headline settles in, the stats fade up under it.
    this.title.setAlpha(0);
    this.titleShadow.setAlpha(0);
    this.tweens.add({
      targets: [this.title, this.titleShadow], alpha: 1,
      duration: this.won ? 900 : 1500, delay: 260, ease: 'Quad.Out',
    });
    const fadeUp: Phaser.GameObjects.GameObject[] = [
      this.panel, this.tagline, this.again, this.menu,
      ...this.rows.flatMap((r) => [r.key, r.value, ...(r.glyph ? [r.glyph] : [])]),
    ];
    fadeUp.forEach((o) => (o as Phaser.GameObjects.Image).setAlpha?.(0));
    this.tweens.add({
      targets: fadeUp, alpha: 1, duration: 600, delay: this.won ? 700 : 1100, ease: 'Quad.Out',
    });

    audio().playMusic(this.won ? 'music_dawn' : 'music_night', 1800);
    this.cameras.main.fadeIn(500, 0, 0, 0);
    (this.again as Phaser.GameObjects.Container & { focusMe?: () => void }).focusMe?.();
  }

  private toMenu(): void { this.scene.start('MenuScene'); }

  private onResize(size: Phaser.Structs.Size): void { this.layout(size.width, size.height); }

  private layout(w: number, h: number): void {
    const ins = insets(this);
    this.backdrop.layout(w, h);

    const cx = Math.round(w / 2);
    this.title.setPosition(cx, Math.round(h * 0.18));
    this.titleShadow.setPosition(cx, Math.round(h * 0.18 + 5));
    this.tagline.setPosition(cx, Math.round(h * 0.18 + 52));

    const pw = Math.min(600, w - ins.left - ins.right);
    const ph = 60 + this.rows.length * 46;
    this.panel.resize(pw, ph).setPosition(cx, Math.round(h * 0.47));

    const left = cx - pw / 2 + 42;
    const right = cx + pw / 2 - 42;
    let y = h * 0.47 - ph / 2 + 38;
    for (const r of this.rows) {
      r.glyph?.setPosition(Math.round(left + 8), Math.round(y));
      r.key.setPosition(Math.round(left + 30), Math.round(y));
      r.value.setPosition(Math.round(right), Math.round(y));
      y += 46;
    }

    const btnY = Math.round(h * 0.47 + ph / 2 + 70);
    const aw = this.again.width;
    const mw = this.menu.width;
    const gap = 36;
    const stacked = aw + mw + gap > w - ins.left - ins.right - 40;
    if (stacked) {
      this.again.setPosition(cx, btnY);
      this.menu.setPosition(cx, btnY + 80);
    } else {
      this.again.setPosition(Math.round(cx - (aw + gap) / 2), btnY);
      this.menu.setPosition(Math.round(cx + (mw + gap) / 2), btnY);
    }
  }

  override update(time: number, delta: number): void {
    const dt = Math.min(delta, 50) / 1000;
    this.t += dt;
    this.backdrop.update(time, dt);
    if (this.rays) {
      const w = this.scale.width, h = this.scale.height;
      const cx = w / 2, cy = h * 0.78 - this.backdrop.sunRise * h * 0.36;
      this.rays.clear();
      for (let i = 0; i < 9; i++) {
        const a = this.t * 0.07 + (i / 9) * Math.PI * 2;
        const spread = 0.06 + 0.02 * Math.sin(this.t * 0.6 + i);
        const len = Math.max(w, h) * 1.2;
        this.rays.fillStyle(0xffc177, 0.05 + 0.03 * Math.sin(this.t * 0.9 + i));
        this.rays.fillTriangle(
          cx, cy,
          cx + Math.cos(a - spread) * len, cy + Math.sin(a - spread) * len,
          cx + Math.cos(a + spread) * len, cy + Math.sin(a + spread) * len,
        );
      }
    }
  }
}
