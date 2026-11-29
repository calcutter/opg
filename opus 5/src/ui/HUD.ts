import Phaser from 'phaser';
import { COLORS, RUN, WEAPONS } from '../config';
import type { WeaponId } from '../config';
import { Platform } from '../core/Platform';
import { SettingsStore } from '../core/Settings';
import type { HudScene } from '../scenes/HudScene';
import {
  Panel, UI, clockString, icon as uiIcon, insets, setTxtTint, txt,
} from './Theme';
import type { Txt } from './Theme';

/**
 * The in-game HUD, drawn in its own scene so it never scales or shakes with the world.
 *
 * OWNER: agent A7. Contains:
 *  - Health bottom-left: segmented bar + heart, white damage flash, lagging ghost bar.
 *  - Weapon rack bottom-right: all three slots, dimmed when un-owned, active one lifted
 *    and highlighted with a pop on swap, ammo (INF for the shovel).
 *  - Night clock top-centre: a dusk-to-dawn arc with a travelling moon, MM:SS remaining
 *    and a dawn marker at RUN.dawnStart.
 *  - Kills + score top-left with a skull icon.
 *  - Transient messages, centred, fading in and out.
 *  - A red pulsing vignette under 30% health.
 *  - A flashlight indicator once acquired, and an FPS readout when settings ask for it.
 *
 * Lays out for canvas widths 1200..2000 and keeps clear of the virtual joysticks.
 */

const ORDER: WeaponId[] = ['shovel', 'handgun', 'shotgun'];
const SEGMENTS = 10;

interface WeaponSlot {
  id: WeaponId;
  root: Phaser.GameObjects.Container;
  panel: Panel;
  glyph: Phaser.GameObjects.Image | null;
  name: Txt;
  ammo: Txt;
  bar: Phaser.GameObjects.Graphics;
  owned: boolean;
  ammoVal: number;
  ammoMax: number;
}

export class HUD {
  private scene: HudScene;

  // Clusters
  private killsRoot!: Phaser.GameObjects.Container;
  private killsPanel!: Panel;
  private killsText!: Txt;
  private scoreText!: Txt;

  private clockRoot!: Phaser.GameObjects.Container;
  private clockBack!: Panel;
  private clockG!: Phaser.GameObjects.Graphics;
  private clockGlow!: Phaser.GameObjects.Graphics;
  private moon!: Phaser.GameObjects.Image;
  private moonHalo: Phaser.GameObjects.Image | null = null;
  private timeText!: Txt;
  private timeCaption!: Txt;
  private duskLabel!: Txt;
  private dawnLabel!: Txt;
  private clockW = 520;
  private clockSag = 48;
  private clockR = 0;
  private clockAlpha = 0;

  private healthRoot!: Phaser.GameObjects.Container;
  private healthPanel!: Panel;
  private healthG!: Phaser.GameObjects.Graphics;
  private heart!: Phaser.GameObjects.Image;
  private hpText!: Txt;
  private barW = 250;
  private barH = 26;

  private weaponRoot!: Phaser.GameObjects.Container;
  private slots: WeaponSlot[] = [];

  private flashRoot!: Phaser.GameObjects.Container;
  private flashPanel!: Panel;
  private flashGlyph: Phaser.GameObjects.Image | null = null;
  private flashText!: Txt;

  private msgRoot!: Phaser.GameObjects.Container;
  private msgText!: Txt;
  private msgShadow!: Txt;

  private damageFlash!: Phaser.GameObjects.Rectangle;
  private lowVignette: Phaser.GameObjects.Image | null = null;
  private fpsText!: Txt;

  // State
  private hp = 100;
  private maxHp = 100;
  private ghost = 100;
  private ghostHold = 0;
  private active: WeaponId = 'shovel';
  private hasFlash = false;
  private flashOn = false;
  private progress = 0;
  private remaining = RUN.duration;
  private t = 0;
  private lowPulse = 0;
  private heartBeat = 0;

  constructor(scene: HudScene) { this.scene = scene; }

  // ---------------------------------------------------------------- create

  create(): void {
    const s = this.scene;

    this.buildKills();
    this.buildClock();
    this.buildHealth();
    this.buildWeapons();
    this.buildFlashlight();
    this.buildMessage();

    this.damageFlash = s.add.rectangle(0, 0, 10, 10, 0xff5566, 0)
      .setOrigin(0, 0).setDepth(80).setBlendMode(Phaser.BlendModes.ADD);

    if (s.textures.exists('vignette')) {
      this.lowVignette = s.add.image(0, 0, 'vignette')
        .setTint(0xd8232f).setAlpha(0).setDepth(70);
    }

    this.fpsText = txt(s, 0, 0, '', { size: 'sm', tint: COLORS.uiDim, originX: 1 });
    this.fpsText.setDepth(90);
    this.fpsText.setVisible(SettingsStore.get().showFps);

    this.layout(s.scale.width, s.scale.height);
    this.setTime(0, RUN.duration, 0);
    // The run's opening beat. GameScene emits HUD_MESSAGE before this scene exists, so
    // the HUD shows it itself; a later message() simply replaces it.
  }

  private buildKills(): void {
    const s = this.scene;
    this.killsPanel = new Panel(s, 0, 0, 236, 72, { alpha: 0.82 });
    const skull = s.textures.exists('icons') ? uiIcon(s, -86, 0, 'skull', 30, COLORS.uiText) : null;
    this.killsText = txt(s, -58, -13, 'KILLS 0', { size: 'md', tint: COLORS.uiText, originX: 0 });
    this.scoreText = txt(s, -58, 15, 'SCORE 0', { size: 'sm', tint: COLORS.uiDim, originX: 0 });
    const kids: Phaser.GameObjects.GameObject[] = [this.killsPanel, this.killsText, this.scoreText];
    if (skull) kids.push(skull);
    this.killsRoot = s.add.container(0, 0, kids).setDepth(20);
  }

  private buildClock(): void {
    const s = this.scene;
    this.clockBack = new Panel(s, 0, 56, 600, 176, { alpha: 0.55, studs: false });
    this.clockG = s.add.graphics();
    this.clockGlow = s.add.graphics().setBlendMode(Phaser.BlendModes.ADD);
    if (s.textures.exists('light_soft')) {
      this.moonHalo = s.add.image(0, 0, 'light_soft')
        .setBlendMode(Phaser.BlendModes.ADD).setTint(0xaccbff)
        .setScale(0.85).setAlpha(0.5);
    }
    this.moon = s.textures.exists('moon')
      ? s.add.image(0, 0, 'moon').setScale(30 / 96)
      : (s.add.image(0, 0, '__WHITE') as Phaser.GameObjects.Image);
    this.timeText = txt(s, 0, 86, '5:00', { size: 'xl', tint: COLORS.uiText, letterSpacing: 2 });
    this.timeCaption = txt(s, 0, 122, 'UNTIL DAWN', { size: 'sm', tint: COLORS.uiDim, letterSpacing: 3 });
    this.duskLabel = txt(s, 0, 0, 'DUSK', { size: 'xs', tint: COLORS.uiDim });
    this.dawnLabel = txt(s, 0, 0, 'DAWN', { size: 'xs', tint: COLORS.uiAccent });
    this.clockRoot = s.add.container(0, 0, [
      this.clockBack, this.clockG, this.clockGlow,
      ...(this.moonHalo ? [this.moonHalo] : []),
      this.moon, this.timeText, this.timeCaption, this.duskLabel, this.dawnLabel,
    ]).setDepth(20);
  }

  private buildHealth(): void {
    const s = this.scene;
    this.healthPanel = new Panel(s, 0, 0, 372, 80, { alpha: 0.82 });
    this.heart = s.textures.exists('icons')
      ? uiIcon(s, -150, 2, 'heart', 32, COLORS.uiDanger)
      : s.add.image(-150, 0, '__WHITE');
    this.healthG = s.add.graphics();
    this.hpText = txt(s, 172, -22, '100', { size: 'sm', tint: COLORS.uiText, originX: 1 });
    this.healthRoot = s.add.container(0, 0, [
      this.healthPanel, this.heart, this.healthG, this.hpText,
    ]).setDepth(20);
  }

  private buildWeapons(): void {
    const s = this.scene;
    this.weaponRoot = s.add.container(0, 0).setDepth(20);
    for (const id of ORDER) {
      const def = WEAPONS[id];
      const p = new Panel(s, 0, 0, 128, 92, { alpha: 0.8 });
      const glyph = s.textures.exists('icons') ? uiIcon(s, 0, -22, id, 30, COLORS.uiText) : null;
      const name = txt(s, 0, 8, def.name, { size: 'xs', tint: COLORS.uiDim, letterSpacing: 1 });
      const ammo = txt(s, 0, 28, def.infinite ? 'INF' : '0', { size: 'sm', tint: COLORS.uiText });
      const bar = s.add.graphics();
      const kids: Phaser.GameObjects.GameObject[] = [p, bar, name, ammo];
      if (glyph) kids.push(glyph);
      const root = s.add.container(0, 0, kids);
      this.weaponRoot.add(root);
      this.slots.push({
        id, root, panel: p, glyph, name, ammo, bar,
        owned: id === 'shovel',
        ammoVal: def.infinite ? -1 : (def.startAmmo ?? 0),
        ammoMax: def.ammoMax ?? 0,
      });
    }
    this.refreshSlots();
  }

  private buildFlashlight(): void {
    const s = this.scene;
    this.flashPanel = new Panel(s, 0, 0, 176, 50, { alpha: 0.78 });
    this.flashGlyph = s.textures.exists('icons')
      ? uiIcon(s, -62, 0, 'flashlight', 26, COLORS.uiDim) : null;
    this.flashText = txt(s, -38, 1, 'TORCH OFF', { size: 'sm', tint: COLORS.uiDim, originX: 0 });
    const kids: Phaser.GameObjects.GameObject[] = [this.flashPanel, this.flashText];
    if (this.flashGlyph) kids.push(this.flashGlyph);
    this.flashRoot = s.add.container(0, 0, kids).setDepth(20).setVisible(false);
  }

  private buildMessage(): void {
    const s = this.scene;
    this.msgShadow = txt(s, 0, 4, '', { size: 'lg', tint: 0x05070d, letterSpacing: 3 });
    this.msgShadow.setAlpha(0.8);
    this.msgText = txt(s, 0, 0, '', { size: 'lg', tint: COLORS.uiText, letterSpacing: 3 });
    this.msgRoot = s.add.container(0, 0, [this.msgShadow, this.msgText])
      .setDepth(60).setAlpha(0);
  }

  // ---------------------------------------------------------------- layout

  layout(w: number, h: number): void {
    const ins = insets(this.scene);
    const touch = Platform.useTouchControls;

    // Bottom baseline: on phones the corners belong to the joysticks, so the health and
    // weapon clusters sit above them.
    const bottom = touch ? h - 274 : h - ins.bottom;
    const top = ins.top;

    // Kills / score: top-left, nudged right of the on-screen pause button on touch.
    this.killsRoot.setPosition(
      Math.round(ins.left + (touch ? 128 : 0) + this.killsPanel.panelWidth / 2),
      Math.round(top + this.killsPanel.panelHeight / 2),
    );

    // Night clock: top-centre, width scales with the canvas.
    this.clockW = Math.round(Phaser.Math.Clamp(w * 0.36, 420, 640));
    this.clockSag = 48;
    this.clockR = (this.clockW * this.clockW / 4 + this.clockSag * this.clockSag)
      / (2 * this.clockSag);
    this.clockAlpha = Math.asin(Phaser.Math.Clamp((this.clockW / 2) / this.clockR, -1, 1));
    this.clockRoot.setPosition(Math.round(w / 2), Math.round(top + 26));
    this.clockBack.resize(this.clockW + 96, 182).setPosition(0, 58);
    this.duskLabel.setPosition(Math.round(-this.clockW / 2 - 4), Math.round(this.clockSag + 24));
    this.dawnLabel.setPosition(Math.round(this.clockW / 2 + 4), Math.round(this.clockSag + 24));
    this.redrawClock();

    // Health: bottom-left.
    this.barW = touch ? 212 : 250;
    const hpW = this.barW + 122;
    this.healthPanel.resize(hpW, 80);
    this.heart.setPosition(Math.round(-hpW / 2 + 36), 2);
    this.hpText.setPosition(Math.round(hpW / 2 - 18), -22);
    this.healthRoot.setPosition(
      Math.round(ins.left + hpW / 2),
      Math.round(bottom - 40),
    );
    this.redrawHealth();

    // Flashlight chip, directly above the health panel.
    this.flashRoot.setPosition(
      Math.round(ins.left + this.flashPanel.panelWidth / 2),
      Math.round(bottom - 40 - 80 / 2 - 34),
    );

    // Weapon rack: bottom-right, three slots.
    const cw = touch ? 112 : 128;
    const ch = touch ? 86 : 92;
    const gap = 10;
    const total = cw * 3 + gap * 2;
    this.weaponRoot.setPosition(
      Math.round(w - ins.right - total / 2),
      Math.round(bottom - ch / 2),
    );
    this.slots.forEach((slot, i) => {
      slot.panel.resize(cw, ch);
      slot.root.setPosition(Math.round(-total / 2 + cw / 2 + i * (cw + gap)), 0);
      slot.glyph?.setPosition(0, Math.round(-ch / 2 + 24));
      slot.name.setPosition(0, Math.round(-ch / 2 + 48));
      slot.ammo.setPosition(0, Math.round(ch / 2 - 20));
    });
    this.refreshSlots();

    // Messages above the HUD, below the clock.
    this.msgRoot.setPosition(Math.round(w / 2), Math.round(h * 0.3));

    // Full-screen overlays.
    this.damageFlash.setPosition(0, 0).setSize(w, h);
    this.lowVignette?.setPosition(w / 2, h / 2).setDisplaySize(w + 4, h + 4);

    // FPS: top-right on desktop; under the clock on touch (the sticks own the corner).
    if (touch) {
      this.fpsText.setPosition(Math.round(w / 2 + this.clockW / 2), Math.round(top + this.clockSag + 54));
    } else {
      this.fpsText.setPosition(Math.round(w - ins.right), Math.round(top + 6));
    }
  }

  // ---------------------------------------------------------------- drawing

  private arcPoint(f: number): { x: number; y: number } {
    const a = -Math.PI / 2 + (f * 2 - 1) * this.clockAlpha;
    return {
      x: Math.cos(a) * this.clockR,
      y: this.clockR + Math.sin(a) * this.clockR,
    };
  }

  private strokeArc(
    g: Phaser.GameObjects.Graphics, from: number, to: number, width: number,
    color: number, alpha: number,
  ): void {
    if (to <= from) return;
    g.lineStyle(width, color, alpha);
    g.beginPath();
    const steps = Math.max(2, Math.round((to - from) * 56));
    for (let i = 0; i <= steps; i++) {
      const p = this.arcPoint(from + (to - from) * (i / steps));
      if (i === 0) g.moveTo(p.x, p.y); else g.lineTo(p.x, p.y);
    }
    g.strokePath();
  }

  private redrawClock(): void {
    const g = this.clockG;
    const glow = this.clockGlow;
    const dawnF = RUN.dawnStart / RUN.duration;
    const p = this.progress;
    g.clear();
    glow.clear();

    // Track: dark casing, cold night stretch, warm dawn stretch.
    this.strokeArc(g, 0, 1, 22, 0x05070d, 0.92);
    this.strokeArc(g, 0, 1, 14, 0x37426b, 1);
    this.strokeArc(g, dawnF, 1, 14, 0x5c3a2a, 1);
    // Travelled.
    this.strokeArc(g, 0, Math.min(p, dawnF), 14, 0x4f74c4, 1);
    if (p > dawnF) this.strokeArc(g, dawnF, p, 14, COLORS.uiAccent, 1);

    // Minute ticks.
    for (let i = 1; i < 5; i++) {
      const tp = this.arcPoint(i / 5);
      g.fillStyle(0x05070d, 0.85);
      g.fillRect(tp.x - 1, tp.y - 9, 2, 18);
    }
    // End caps.
    for (const f of [0, 1]) {
      const ep = this.arcPoint(f);
      g.fillStyle(f === 1 ? COLORS.uiAccent : COLORS.uiEdge, 1);
      g.fillRect(ep.x - 3, ep.y - 13, 6, 26);
    }
    // Dawn marker.
    const dp = this.arcPoint(dawnF);
    g.fillStyle(COLORS.uiAccent, 1);
    g.fillRect(dp.x - 2, dp.y - 16, 4, 32);
    g.fillStyle(0xffe2b0, 1);
    g.fillRect(dp.x - 5, dp.y - 22, 10, 5);

    // Moon token.
    const mp = this.arcPoint(p);
    glow.fillStyle(p > dawnF ? 0xffc27a : 0x8fb6ff, 0.16);
    glow.fillCircle(mp.x, mp.y, 24);
    this.moon.setPosition(Math.round(mp.x), Math.round(mp.y));
    this.moon.setTint(p > dawnF ? 0xffd9a0 : 0xffffff);
    this.moonHalo?.setPosition(Math.round(mp.x), Math.round(mp.y))
      .setTint(p > dawnF ? 0xffc27a : 0xaccbff);

    (this.timeText as Phaser.GameObjects.BitmapText).setText(clockString(this.remaining));
    const urgent = this.remaining <= 60;
    if (!urgent) {
      this.timeText.setScale(1);
      setTxtTint(this.timeText, p > dawnF ? COLORS.uiAccent : COLORS.uiText);
    }
    (this.timeCaption as Phaser.GameObjects.BitmapText)
      .setText(p >= dawnF ? 'DAWN IS BREAKING' : urgent ? 'HOLD ON' : 'UNTIL DAWN');
    setTxtTint(this.timeCaption, p >= dawnF ? COLORS.uiAccent : COLORS.uiDim);
  }

  private redrawHealth(): void {
    const g = this.healthG;
    const w = this.barW;
    const h = this.barH;
    const x0 = -this.healthPanel.panelWidth / 2 + 70;
    const y0 = -4;
    const frac = Phaser.Math.Clamp(this.hp / this.maxHp, 0, 1);
    const gf = Phaser.Math.Clamp(this.ghost / this.maxHp, 0, 1);
    const col = frac > 0.6 ? COLORS.uiGood : frac > 0.3 ? 0xe0b43c : COLORS.uiDanger;

    g.clear();
    g.fillStyle(0x05070d, 0.95);
    g.fillRect(x0 - 3, y0 - 3, w + 6, h + 6);
    g.fillStyle(0x1a2133, 1);
    g.fillRect(x0, y0, w, h);
    if (gf > frac) {
      g.fillStyle(0xffffff, 0.5);
      g.fillRect(x0 + w * frac, y0, w * (gf - frac), h);
    }
    g.fillStyle(col, 1);
    g.fillRect(x0, y0, w * frac, h);
    g.fillStyle(0xffffff, 0.2);
    g.fillRect(x0, y0, w * frac, 4);
    for (let i = 1; i < SEGMENTS; i++) {
      g.fillStyle(0x05070d, 0.9);
      g.fillRect(x0 + (w * i) / SEGMENTS - 1, y0, 2, h);
    }
    g.lineStyle(2, frac < 0.3 ? COLORS.uiDanger : COLORS.uiEdge, 0.95);
    g.strokeRect(x0, y0, w, h);

    (this.hpText as Phaser.GameObjects.BitmapText)
      .setText(`${Math.ceil(this.hp)} / ${this.maxHp}`);
    setTxtTint(this.hpText, frac < 0.3 ? COLORS.uiDanger : COLORS.uiText);
    this.heart.setTint(frac < 0.3 ? COLORS.uiDanger : 0xe8606c);
  }

  private refreshSlots(): void {
    for (const slot of this.slots) {
      const def = WEAPONS[slot.id];
      const isActive = slot.id === this.active && slot.owned;
      const cw = slot.panel.panelWidth;
      const ch = slot.panel.panelHeight;

      slot.root.setAlpha(slot.owned ? 1 : 0.36);
      slot.panel.setAccent(isActive ? COLORS.uiAccent : UI.edge)
        .setFillAlpha(isActive ? 0.95 : 0.7);
      slot.root.y = isActive ? -8 : 0;
      slot.glyph?.setTint(!slot.owned ? COLORS.uiDim : isActive ? COLORS.uiAccent : COLORS.uiText);
      setTxtTint(slot.name, isActive ? COLORS.uiText : COLORS.uiDim);

      const text = !slot.owned ? '- -' : def.infinite ? 'INF' : `${Math.max(0, slot.ammoVal)}`;
      (slot.ammo as Phaser.GameObjects.BitmapText).setText(text);
      const ratio = slot.ammoMax > 0 ? slot.ammoVal / slot.ammoMax : 1;
      setTxtTint(
        slot.ammo,
        !slot.owned ? COLORS.uiDim
          : def.infinite ? COLORS.uiDim
            : slot.ammoVal <= 0 ? COLORS.uiDanger
              : ratio < 0.25 ? 0xe0b43c : COLORS.uiText,
      );

      const bg = slot.bar;
      bg.clear();
      if (slot.owned && !def.infinite && slot.ammoMax > 0) {
        const bw = cw - 28;
        const f = Phaser.Math.Clamp(ratio, 0, 1);
        bg.fillStyle(0x05070d, 0.95);
        bg.fillRect(-bw / 2, ch / 2 - 11, bw, 5);
        bg.fillStyle(isActive ? COLORS.uiAccent : COLORS.uiDim, 1);
        bg.fillRect(-bw / 2, ch / 2 - 11, bw * f, 5);
      }
      if (isActive) {
        bg.fillStyle(COLORS.uiAccent, 1);
        bg.fillRect(-cw / 2 + 6, -ch / 2 - 7, cw - 12, 3);
      }
    }
  }

  // ---------------------------------------------------------------- api

  setHealth(hp: number, max: number): void {
    this.maxHp = Math.max(1, max);
    const prev = this.hp;
    this.hp = Phaser.Math.Clamp(hp, 0, this.maxHp);
    if (this.hp < prev) this.ghostHold = 0.3;
    else this.ghost = this.hp;
    this.redrawHealth();
  }

  setWeapon(id: string): void {
    this.active = id as WeaponId;
    this.refreshSlots();
    const slot = this.slots.find((s) => s.id === id);
    if (!slot) return;
    this.scene.tweens.killTweensOf(slot.root);
    slot.root.setScale(1);
    this.scene.tweens.add({
      targets: slot.root, scaleX: 1.14, scaleY: 1.14,
      duration: 110, yoyo: true, ease: 'Back.Out',
    });
  }

  setAmmo(id: string, ammo: number, max: number): void {
    const slot = this.slots.find((s) => s.id === id);
    if (!slot) return;
    slot.ammoVal = ammo;
    slot.ammoMax = max || slot.ammoMax;
    this.refreshSlots();
  }

  setOwned(id: string, owned: boolean): void {
    const slot = this.slots.find((s) => s.id === id);
    if (!slot) return;
    slot.owned = owned;
    this.refreshSlots();
    if (owned) {
      this.scene.tweens.add({
        targets: slot.root, scaleX: 1.2, scaleY: 1.2,
        duration: 160, yoyo: true, ease: 'Back.Out',
      });
    }
  }

  setTime(_elapsed: number, remaining: number, progress: number): void {
    this.remaining = remaining;
    this.progress = Phaser.Math.Clamp(progress, 0, 1);
    this.redrawClock();
  }

  setKills(kills: number, score: number): void {
    (this.killsText as Phaser.GameObjects.BitmapText).setText(`KILLS ${kills}`);
    (this.scoreText as Phaser.GameObjects.BitmapText).setText(`SCORE ${score}`);
  }

  setFlashlight(has: boolean, on: boolean): void {
    this.hasFlash = has;
    this.flashOn = on;
    this.flashRoot.setVisible(has);
    if (!has) return;
    (this.flashText as Phaser.GameObjects.BitmapText).setText(on ? 'TORCH ON' : 'TORCH OFF');
    setTxtTint(this.flashText, on ? COLORS.uiAccent : COLORS.uiDim);
    this.flashGlyph?.setTint(on ? COLORS.uiAccent : COLORS.uiDim);
    this.flashPanel.setAccent(on ? COLORS.uiAccent : UI.edge);
  }

  message(text: string, durationMs = 1900, color: number = COLORS.uiText): void {
    const s = this.scene;
    (this.msgText as Phaser.GameObjects.BitmapText).setText(text);
    (this.msgShadow as Phaser.GameObjects.BitmapText).setText(text);
    setTxtTint(this.msgText, color);
    s.tweens.killTweensOf(this.msgRoot);
    this.msgRoot.setAlpha(0).setScale(0.92);
    this.msgRoot.y = this.scene.scale.height * 0.3 + 14;
    s.tweens.add({
      targets: this.msgRoot, alpha: 1, scaleX: 1, scaleY: 1,
      y: this.scene.scale.height * 0.3, duration: 190, ease: 'Back.Out',
    });
    s.tweens.add({
      targets: this.msgRoot, alpha: 0, y: this.scene.scale.height * 0.3 - 22,
      delay: Math.max(240, durationMs), duration: 460, ease: 'Quad.In',
    });
  }

  flashDamage(): void {
    const s = this.scene;
    s.tweens.killTweensOf(this.damageFlash);
    this.damageFlash.setAlpha(0.26);
    s.tweens.add({ targets: this.damageFlash, alpha: 0, duration: 260, ease: 'Quad.Out' });

    s.tweens.killTweensOf(this.healthRoot);
    this.healthRoot.setScale(1);
    s.tweens.add({
      targets: this.healthRoot, scaleX: 1.06, scaleY: 1.06,
      duration: 80, yoyo: true, ease: 'Quad.Out',
    });
    this.heartBeat = 1;
  }

  update(_time: number, dt: number): void {
    this.t += dt;

    // Ghost health drains behind the real bar after a short hold.
    if (this.ghostHold > 0) this.ghostHold -= dt;
    else if (this.ghost > this.hp) {
      this.ghost = Math.max(this.hp, this.ghost - this.maxHp * 0.55 * dt);
      this.redrawHealth();
    }

    if (this.heartBeat > 0) {
      this.heartBeat = Math.max(0, this.heartBeat - dt * 3);
      const k = 1 + this.heartBeat * 0.35;
      this.heart.setScale((32 / 28) * k);
    }

    // Low-health vignette.
    const frac = this.hp / this.maxHp;
    if (frac < 0.3 && this.hp > 0) {
      this.lowPulse += dt * (3 + (0.3 - frac) * 12);
      const a = 0.26 + 0.2 * (0.5 + 0.5 * Math.sin(this.lowPulse));
      this.lowVignette?.setAlpha(a * (1 - frac / 0.3) * 0.9 + 0.12);
      const beat = 1 + 0.12 * Math.max(0, Math.sin(this.lowPulse));
      this.heart.setScale((32 / 28) * beat);
    } else if (this.lowVignette && this.lowVignette.alpha > 0) {
      this.lowVignette.setAlpha(Math.max(0, this.lowVignette.alpha - dt * 1.4));
    }

    // Clock: moon bob + urgency pulse.
    if (this.moonHalo) {
      this.moonHalo.setAlpha(0.35 + 0.12 * Math.sin(this.t * 2.2));
    }
    if (this.remaining <= 60 && this.remaining > 0) {
      const p = 0.5 + 0.5 * Math.sin(this.t * Math.PI * 2);
      this.timeText.setScale(1 + p * 0.04);
      setTxtTint(this.timeText, p > 0.5 ? COLORS.uiDanger : 0xffd9a0);
    }

    if (this.fpsText.visible !== SettingsStore.get().showFps) {
      this.fpsText.setVisible(SettingsStore.get().showFps);
    }
    if (this.fpsText.visible && this.t % 0.25 < dt) {
      (this.fpsText as Phaser.GameObjects.BitmapText)
        .setText(`${Math.round(this.scene.game.loop.actualFps)} FPS`);
    }
  }

  destroy(): void {
    const s = this.scene;
    [this.killsRoot, this.clockRoot, this.healthRoot, this.weaponRoot,
      this.flashRoot, this.msgRoot].forEach((c) => {
      if (c) { s.tweens.killTweensOf(c); c.destroy(true); }
    });
    this.slots.forEach((sl) => s.tweens.killTweensOf(sl.root));
    this.slots = [];
    this.damageFlash?.destroy();
    this.lowVignette?.destroy();
    this.fpsText?.destroy();
  }
}
