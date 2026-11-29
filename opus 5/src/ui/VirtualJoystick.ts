import Phaser from 'phaser';
import { COLORS, DEPTH } from '../config';
import { frameOf } from '../core/Assets';
import { clamp } from '../core/MathUtil';
import type { GameScene } from '../scenes/GameScene';
import { insets, txt } from './Theme';
import type { Txt } from './Theme';

interface StickState {
  base: Phaser.GameObjects.Image;
  thumb: Phaser.GameObjects.Image;
  ring: Phaser.GameObjects.Graphics;
  hint: Txt;
  active: boolean;
  pointerId: number;
  originX: number;
  originY: number;
  vec: { x: number; y: number };
  homeX: number;
  homeY: number;
  accent: number;
  fire: boolean;
}

interface TouchButton {
  root: Phaser.GameObjects.Container;
  bg: Phaser.GameObjects.Image;
  glyph: Phaser.GameObjects.Image;
  radius: number;
}

const STICK_RADIUS = 82;
const DEAD_ZONE = 0.14;
const BTN_SIZE = 84;

/**
 * Twin floating joysticks for touch play. Each half of the screen owns one stick: it
 * appears wherever the thumb lands and snaps back to its resting corner on release.
 * The right stick both aims and fires while held — it lights up amber so the fire
 * affordance is unmistakable.
 *
 * OWNER: agent A7.
 */
export class VirtualJoysticks {
  private scene: GameScene;
  private left!: StickState;
  private right!: StickState;
  private buttons: TouchButton[] = [];
  private swapCb: (() => void) | null = null;
  private flashCb: (() => void) | null = null;
  private pauseCb: (() => void) | null = null;
  private root!: Phaser.GameObjects.Container;
  private t = 0;
  private hintFade = 7;
  fireHeld = false;

  constructor(scene: GameScene) { this.scene = scene; }

  get leftVector(): { x: number; y: number } { return this.left.vec; }
  get rightVector(): { x: number; y: number } { return this.right.vec; }
  get rightActive(): boolean { return this.right.active; }

  create(): void {
    const cam = this.scene.cameras.main;
    const w = cam.width, h = cam.height;
    this.root = this.scene.add.container(0, 0).setDepth(DEPTH.UI).setScrollFactor(0);

    this.left = this.makeStick(150, h - 150, 0x9fc4ff, 'MOVE', false);
    this.right = this.makeStick(w - 150, h - 150, COLORS.uiAccent, 'AIM + FIRE', true);

    this.buttons.push(this.makeButton(0, 0, 'shovel', () => this.swapCb?.()));
    this.buttons.push(this.makeButton(0, 0, 'flashlight', () => this.flashCb?.()));
    this.buttons.push(this.makeButton(0, 0, 'gear', () => this.pauseCb?.()));

    this.scene.input.addPointer(3);
    this.scene.input.on('pointerdown', this.onDown, this);
    this.scene.input.on('pointermove', this.onMove, this);
    this.scene.input.on('pointerup', this.onUp, this);
    this.scene.input.on('pointerupoutside', this.onUp, this);
    this.scene.events.on(Phaser.Scenes.Events.UPDATE, this.onSceneUpdate, this);
    this.scene.scale.on('resize', this.onResize, this);

    this.layout(w, h);
  }

  private onResize(size: Phaser.Structs.Size): void { this.layout(size.width, size.height); }

  private makeStick(
    x: number, y: number, accent: number, hintText: string, fire: boolean,
  ): StickState {
    const s = this.scene;
    const ring = s.add.graphics().setScrollFactor(0).setDepth(DEPTH.UI);
    const base = s.add.image(x, y, 'joy_base')
      .setScrollFactor(0).setDepth(DEPTH.UI).setAlpha(0.2).setTint(0xcfd9f0);
    const thumb = s.add.image(x, y, 'joy_thumb')
      .setScrollFactor(0).setDepth(DEPTH.UI + 1).setAlpha(0.3).setTint(accent);
    const hint = txt(s, x, y - 112, hintText, { size: 'xs', tint: accent });
    hint.setScrollFactor(0).setDepth(DEPTH.UI + 1).setAlpha(0.55);
    this.root.add([ring, base, thumb, hint as Phaser.GameObjects.GameObject]);
    return {
      base, thumb, ring, hint, active: false, pointerId: -1,
      originX: x, originY: y, vec: { x: 0, y: 0 }, homeX: x, homeY: y, accent, fire,
    };
  }

  private makeButton(x: number, y: number, iconName: string, cb: () => void): TouchButton {
    const s = this.scene;
    const bg = s.add.image(0, 0, 'btn_round').setAlpha(0.3).setScale(BTN_SIZE / 72);
    const glyph = s.add.image(0, 0, 'icons', frameOf('icons', iconName))
      .setAlpha(0.85).setScale(1.25);
    const root = s.add.container(x, y, [bg, glyph])
      .setScrollFactor(0).setDepth(DEPTH.UI + 2)
      .setSize(BTN_SIZE, BTN_SIZE);
    root.setInteractive(
      new Phaser.Geom.Circle(0, 0, BTN_SIZE / 2),
      Phaser.Geom.Circle.Contains,
    );
    const press = () => {
      bg.setAlpha(0.62);
      glyph.setTint(COLORS.uiAccent);
      s.tweens.killTweensOf(root);
      root.setScale(1);
      s.tweens.add({ targets: root, scaleX: 0.88, scaleY: 0.88, duration: 70, yoyo: true });
      cb();
    };
    const release = () => { bg.setAlpha(0.3); glyph.clearTint(); };
    root.on('pointerdown', (p: Phaser.Input.Pointer) => {
      (p.event as Event | undefined)?.stopPropagation?.();
      press();
    });
    root.on('pointerup', release);
    root.on('pointerout', release);
    root.on('pointerupoutside', release);
    this.root.add(root);
    return { root, bg, glyph, radius: BTN_SIZE * 0.62 };
  }

  /** True when a pointer landed on an on-screen button, so no stick should claim it. */
  private overButton(p: Phaser.Input.Pointer): boolean {
    for (const b of this.buttons) {
      const dx = p.x - b.root.x, dy = p.y - b.root.y;
      if (dx * dx + dy * dy < b.radius * b.radius) return true;
    }
    return false;
  }

  private onDown(p: Phaser.Input.Pointer): void {
    if (this.overButton(p)) return;
    const mid = this.scene.cameras.main.width * 0.5;
    const stick = p.x < mid ? this.left : this.right;
    if (stick.active) return;
    stick.active = true;
    stick.pointerId = p.id;
    stick.originX = p.x; stick.originY = p.y;
    stick.base.setPosition(p.x, p.y);
    stick.thumb.setPosition(p.x, p.y);
    this.scene.tweens.killTweensOf([stick.base, stick.thumb]);
    this.scene.tweens.add({ targets: stick.base, alpha: 0.4, duration: 110 });
    this.scene.tweens.add({
      targets: stick.thumb, alpha: 0.78, scaleX: 1.12, scaleY: 1.12, duration: 110,
    });
    this.hintFade = Math.min(this.hintFade, 0.6);
    this.onMove(p);
  }

  private onMove(p: Phaser.Input.Pointer): void {
    for (const stick of [this.left, this.right]) {
      if (!stick.active || stick.pointerId !== p.id) continue;
      let dx = p.x - stick.originX;
      let dy = p.y - stick.originY;
      const d = Math.hypot(dx, dy);
      if (d > STICK_RADIUS) { dx = (dx / d) * STICK_RADIUS; dy = (dy / d) * STICK_RADIUS; }
      stick.thumb.setPosition(stick.originX + dx, stick.originY + dy);
      const nx = dx / STICK_RADIUS, ny = dy / STICK_RADIUS;
      const nl = Math.hypot(nx, ny);
      if (nl < DEAD_ZONE) { stick.vec.x = 0; stick.vec.y = 0; }
      else {
        const scaled = clamp((nl - DEAD_ZONE) / (1 - DEAD_ZONE), 0, 1);
        stick.vec.x = (nx / nl) * scaled;
        stick.vec.y = (ny / nl) * scaled;
      }
    }
  }

  private onUp(p: Phaser.Input.Pointer): void {
    for (const stick of [this.left, this.right]) {
      if (!stick.active || stick.pointerId !== p.id) continue;
      stick.active = false;
      stick.pointerId = -1;
      stick.vec.x = 0; stick.vec.y = 0;
      this.scene.tweens.killTweensOf([stick.base, stick.thumb]);
      stick.base.setPosition(stick.homeX, stick.homeY).setAlpha(0.2);
      this.scene.tweens.add({
        targets: stick.thumb, alpha: 0.3, scaleX: 1, scaleY: 1, duration: 130,
        onStart: () => stick.thumb.setPosition(stick.homeX, stick.homeY),
      });
    }
  }

  private onSceneUpdate(_time: number, delta: number): void {
    const dt = Math.min(delta, 50) / 1000;
    this.t += dt;

    if (this.hintFade > 0) {
      this.hintFade -= dt;
      const a = clamp(this.hintFade, 0, 1) * 0.55;
      this.left.hint.setAlpha(a);
      this.right.hint.setAlpha(a);
    }

    for (const stick of [this.left, this.right]) {
      const g = stick.ring;
      g.clear();
      if (!stick.active) continue;
      const mag = Math.hypot(stick.vec.x, stick.vec.y);
      // Outer travel ring.
      g.lineStyle(3, stick.accent, 0.4 + 0.25 * mag);
      g.strokeCircle(stick.originX, stick.originY, STICK_RADIUS);
      // Direction wedge.
      if (mag > 0.02) {
        const a = Math.atan2(stick.vec.y, stick.vec.x);
        const spread = 0.42;
        const r0 = 30, r1 = STICK_RADIUS + 14 + 6 * Math.sin(this.t * 9);
        g.fillStyle(stick.accent, 0.16 + 0.2 * mag);
        g.beginPath();
        g.moveTo(stick.originX + Math.cos(a - spread) * r0, stick.originY + Math.sin(a - spread) * r0);
        g.lineTo(stick.originX + Math.cos(a - spread) * r1, stick.originY + Math.sin(a - spread) * r1);
        g.lineTo(stick.originX + Math.cos(a + spread) * r1, stick.originY + Math.sin(a + spread) * r1);
        g.lineTo(stick.originX + Math.cos(a + spread) * r0, stick.originY + Math.sin(a + spread) * r0);
        g.closePath();
        g.fillPath();
      }
      // The right stick is also the trigger: pulse a hot ring while it is held.
      if (stick.fire) {
        const pulse = 0.5 + 0.5 * Math.sin(this.t * 11);
        g.lineStyle(4, COLORS.uiAccent, 0.35 + 0.4 * pulse);
        g.strokeCircle(stick.originX, stick.originY, 40 + pulse * 7);
      }
    }
  }

  onSwap(cb: () => void): void { this.swapCb = cb; }
  onFlash(cb: () => void): void { this.flashCb = cb; }
  onPause(cb: () => void): void { this.pauseCb = cb; }

  setVisible(v: boolean): void { this.root?.setVisible(v); }

  /** Re-place the sticks and buttons after a resize. */
  layout(w: number, h: number): void {
    const ins = insets(this.scene);
    const lx = Math.round(ins.left + 122);
    const rx = Math.round(w - ins.right - 122);
    const by = Math.round(h - ins.bottom - 118);

    this.left.homeX = lx; this.left.homeY = by;
    this.right.homeX = rx; this.right.homeY = by;
    for (const stick of [this.left, this.right]) {
      stick.hint.setPosition(stick.homeX, Math.max(16, stick.homeY - 112));
      if (stick.active) continue;
      stick.base.setPosition(stick.homeX, stick.homeY);
      stick.thumb.setPosition(stick.homeX, stick.homeY);
    }

    const bx = Math.round(w - ins.right - BTN_SIZE / 2);
    this.buttons[0]?.root.setPosition(bx, Math.round(ins.top + BTN_SIZE / 2));
    this.buttons[1]?.root.setPosition(bx, Math.round(ins.top + BTN_SIZE / 2 + BTN_SIZE + 18));
    this.buttons[2]?.root.setPosition(
      Math.round(ins.left + BTN_SIZE / 2), Math.round(ins.top + BTN_SIZE / 2),
    );
  }

  destroy(): void {
    this.scene.input.off('pointerdown', this.onDown, this);
    this.scene.input.off('pointermove', this.onMove, this);
    this.scene.input.off('pointerup', this.onUp, this);
    this.scene.input.off('pointerupoutside', this.onUp, this);
    this.scene.events.off(Phaser.Scenes.Events.UPDATE, this.onSceneUpdate, this);
    this.scene.scale.off('resize', this.onResize, this);
    this.root?.destroy(true);
  }
}
