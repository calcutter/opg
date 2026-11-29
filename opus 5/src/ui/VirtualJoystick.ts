import Phaser from 'phaser';
import { DEPTH } from '../config';
import { clamp } from '../core/MathUtil';
import type { GameScene } from '../scenes/GameScene';

interface StickState {
  base: Phaser.GameObjects.Image;
  thumb: Phaser.GameObjects.Image;
  active: boolean;
  pointerId: number;
  originX: number;
  originY: number;
  vec: { x: number; y: number };
  homeX: number;
  homeY: number;
}

const STICK_RADIUS = 78;
const DEAD_ZONE = 0.14;

/**
 * Twin floating joysticks for touch play. Each half of the screen owns one stick: it
 * appears wherever the thumb lands and snaps back to its resting corner on release.
 * The right stick both aims and fires while held.
 */
export class VirtualJoysticks {
  private scene: GameScene;
  private left!: StickState;
  private right!: StickState;
  private buttons: Phaser.GameObjects.Container[] = [];
  private swapCb: (() => void) | null = null;
  private flashCb: (() => void) | null = null;
  private pauseCb: (() => void) | null = null;
  private root!: Phaser.GameObjects.Container;
  fireHeld = false;

  constructor(scene: GameScene) { this.scene = scene; }

  get leftVector(): { x: number; y: number } { return this.left.vec; }
  get rightVector(): { x: number; y: number } { return this.right.vec; }
  get rightActive(): boolean { return this.right.active; }

  create(): void {
    const cam = this.scene.cameras.main;
    const w = cam.width, h = cam.height;
    this.root = this.scene.add.container(0, 0).setDepth(DEPTH.UI).setScrollFactor(0);

    this.left = this.makeStick(150, h - 150);
    this.right = this.makeStick(w - 150, h - 150);

    this.buttons.push(this.makeButton(w - 92, 92, 'shovel', () => this.swapCb?.()));
    this.buttons.push(this.makeButton(w - 92, 186, 'flashlight', () => this.flashCb?.()));
    this.buttons.push(this.makeButton(72, 72, 'gear', () => this.pauseCb?.()));

    this.scene.input.addPointer(3);
    this.scene.input.on('pointerdown', this.onDown, this);
    this.scene.input.on('pointermove', this.onMove, this);
    this.scene.input.on('pointerup', this.onUp, this);
    this.scene.input.on('pointerupoutside', this.onUp, this);
  }

  private makeStick(x: number, y: number): StickState {
    const base = this.scene.add.image(x, y, 'joy_base')
      .setScrollFactor(0).setDepth(DEPTH.UI).setAlpha(0.22);
    const thumb = this.scene.add.image(x, y, 'joy_thumb')
      .setScrollFactor(0).setDepth(DEPTH.UI + 1).setAlpha(0.34);
    this.root.add([base, thumb]);
    return {
      base, thumb, active: false, pointerId: -1,
      originX: x, originY: y, vec: { x: 0, y: 0 }, homeX: x, homeY: y,
    };
  }

  private makeButton(x: number, y: number, icon: string, cb: () => void): Phaser.GameObjects.Container {
    const bg = this.scene.add.image(0, 0, 'btn_round').setAlpha(0.3);
    const ic = this.scene.add.image(0, 0, 'icons', this.iconFrame(icon)).setAlpha(0.8).setScale(1.3);
    const c = this.scene.add.container(x, y, [bg, ic])
      .setScrollFactor(0).setDepth(DEPTH.UI + 2).setSize(76, 76).setInteractive({ useHandCursor: false });
    c.on('pointerdown', (p: Phaser.Input.Pointer) => {
      p.event?.stopPropagation?.();
      (c as any)._claimed = true;
      bg.setAlpha(0.55);
      cb();
    });
    c.on('pointerup', () => bg.setAlpha(0.3));
    c.on('pointerout', () => bg.setAlpha(0.3));
    this.root.add(c);
    return c;
  }

  private iconFrame(name: string): number {
    const names = ['heart', 'shovel', 'handgun', 'shotgun', 'ammo', 'shell',
      'flashlight', 'skull', 'gear', 'sfx', 'music', 'fullscreen'];
    const i = names.indexOf(name);
    return i < 0 ? 0 : i;
  }

  private overButton(p: Phaser.Input.Pointer): boolean {
    for (const b of this.buttons) {
      const dx = p.x - b.x, dy = p.y - b.y;
      if (dx * dx + dy * dy < 54 * 54) return true;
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
    stick.base.setPosition(p.x, p.y).setAlpha(0.3);
    stick.thumb.setPosition(p.x, p.y).setAlpha(0.5);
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
      stick.base.setPosition(stick.homeX, stick.homeY).setAlpha(0.22);
      stick.thumb.setPosition(stick.homeX, stick.homeY).setAlpha(0.34);
    }
  }

  onSwap(cb: () => void): void { this.swapCb = cb; }
  onFlash(cb: () => void): void { this.flashCb = cb; }
  onPause(cb: () => void): void { this.pauseCb = cb; }

  setVisible(v: boolean): void { this.root?.setVisible(v); }

  /** Re-place the sticks and buttons after a resize. */
  layout(w: number, h: number): void {
    this.left.homeX = 150; this.left.homeY = h - 150;
    this.right.homeX = w - 150; this.right.homeY = h - 150;
    if (!this.left.active) { this.left.base.setPosition(150, h - 150); this.left.thumb.setPosition(150, h - 150); }
    if (!this.right.active) { this.right.base.setPosition(w - 150, h - 150); this.right.thumb.setPosition(w - 150, h - 150); }
    this.buttons[0]?.setPosition(w - 92, 92);
    this.buttons[1]?.setPosition(w - 92, 186);
    this.buttons[2]?.setPosition(72, 72);
  }

  destroy(): void {
    this.scene.input.off('pointerdown', this.onDown, this);
    this.scene.input.off('pointermove', this.onMove, this);
    this.scene.input.off('pointerup', this.onUp, this);
    this.scene.input.off('pointerupoutside', this.onUp, this);
    this.root?.destroy(true);
  }
}
