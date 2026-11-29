import Phaser from 'phaser';
import { Platform } from './Platform';
import { VirtualJoysticks } from '../ui/VirtualJoystick';
import type { GameScene } from '../scenes/GameScene';

/**
 * One unified control surface for the whole game.
 *
 *  - Desktop: WASD / arrows to move, the mouse aims, left mouse (or space) attacks,
 *    Q / Tab / mouse-wheel swaps weapon, F toggles the flashlight, Esc / P pauses.
 *  - Touch: left stick moves, right stick aims AND fires while held, on-screen buttons
 *    swap weapon / toggle the flashlight / pause.
 *
 * Systems only ever read the resolved fields below — they never touch Phaser input.
 */
export class InputManager {
  /** Normalised move direction, magnitude 0..1. */
  readonly move = { x: 0, y: 0 };
  /** World-space aim angle in radians. */
  aimAngle = 0;
  /** True while the attack input is held. */
  firing = false;
  /** True on the frame the attack input went down. */
  firePressed = false;
  swapPressed = false;
  swapDir = 1;
  flashPressed = false;
  pausePressed = false;
  /** Interact / use (reserved). */
  interactPressed = false;
  /** Whether the on-screen sticks are active. */
  readonly touchMode: boolean;
  /** Last known pointer position in world space (desktop aiming + crosshair). */
  readonly pointerWorld = { x: 0, y: 0 };

  private scene: GameScene;
  private keys!: Record<string, Phaser.Input.Keyboard.Key>;
  private sticks: VirtualJoysticks | null = null;
  private prevFiring = false;
  private queuedSwap = 0;
  private queuedFlash = false;
  private queuedPause = false;

  constructor(scene: GameScene) {
    this.scene = scene;
    this.touchMode = Platform.useTouchControls;
  }

  create(): void {
    const kb = this.scene.input.keyboard;
    if (kb) {
      kb.addCapture(['SPACE', 'TAB', 'Q', 'E', 'F', 'P', 'ESC']);
      this.keys = kb.addKeys(
        'W,A,S,D,UP,DOWN,LEFT,RIGHT,SPACE,SHIFT,Q,E,F,P,ESC,TAB,ONE,TWO,THREE',
      ) as Record<string, Phaser.Input.Keyboard.Key>;
      this.keys.Q?.on('down', () => { this.queuedSwap = -1; });
      this.keys.E?.on('down', () => { this.queuedSwap = 1; });
      this.keys.TAB?.on('down', () => { this.queuedSwap = 1; });
      this.keys.F?.on('down', () => { this.queuedFlash = true; });
      this.keys.P?.on('down', () => { this.queuedPause = true; });
      this.keys.ESC?.on('down', () => { this.queuedPause = true; });
    }

    this.scene.input.on('wheel', (_p: unknown, _o: unknown, _dx: number, dy: number) => {
      if (Math.abs(dy) > 2) this.queuedSwap = dy > 0 ? 1 : -1;
    });

    if (this.touchMode) {
      this.sticks = new VirtualJoysticks(this.scene);
      this.sticks.create();
      this.sticks.onSwap(() => { this.queuedSwap = 1; });
      this.sticks.onFlash(() => { this.queuedFlash = true; });
      this.sticks.onPause(() => { this.queuedPause = true; });
    }
  }

  /** Call once per frame, before anything reads the fields. */
  update(): void {
    const k = this.keys ?? ({} as Record<string, Phaser.Input.Keyboard.Key>);
    let mx = 0, my = 0;

    if (this.touchMode && this.sticks) {
      const l = this.sticks.leftVector;
      mx = l.x; my = l.y;
    }
    if (k.A?.isDown || k.LEFT?.isDown) mx -= 1;
    if (k.D?.isDown || k.RIGHT?.isDown) mx += 1;
    if (k.W?.isDown || k.UP?.isDown) my -= 1;
    if (k.S?.isDown || k.DOWN?.isDown) my += 1;

    const len = Math.hypot(mx, my);
    if (len > 1) { mx /= len; my /= len; }
    this.move.x = mx; this.move.y = my;

    let firing = false;
    if (this.touchMode && this.sticks) {
      const r = this.sticks.rightVector;
      const rl = Math.hypot(r.x, r.y);
      if (rl > 0.25) {
        this.aimAngle = Math.atan2(r.y, r.x);
        firing = true;
      } else if (this.sticks.rightActive) {
        firing = true;
      }
      if (this.sticks.fireHeld) firing = true;
    }

    const player = this.scene.player;
    if (!this.touchMode) {
      const p = this.scene.input.activePointer;
      const cam = this.scene.cameras.main;
      const wp = cam.getWorldPoint(p.x, p.y);
      this.pointerWorld.x = wp.x; this.pointerWorld.y = wp.y;
      if (player) this.aimAngle = Math.atan2(wp.y - player.y, wp.x - player.x);
      firing = p.leftButtonDown() || !!k.SPACE?.isDown;
    } else if (player) {
      this.pointerWorld.x = player.x + Math.cos(this.aimAngle) * 220;
      this.pointerWorld.y = player.y + Math.sin(this.aimAngle) * 220;
    }

    // Keyboard-only aiming fallback: if there's no mouse movement, face the move direction.
    if (!this.touchMode && len > 0.1 && this.scene.input.activePointer.getDistance() < 1 &&
        !this.scene.input.activePointer.isDown && player && !this.pointerEverMoved) {
      this.aimAngle = Math.atan2(my, mx);
    }

    this.firePressed = firing && !this.prevFiring;
    this.prevFiring = firing;
    this.firing = firing;

    this.swapPressed = this.queuedSwap !== 0;
    this.swapDir = this.queuedSwap || 1;
    this.queuedSwap = 0;
    this.flashPressed = this.queuedFlash; this.queuedFlash = false;
    this.pausePressed = this.queuedPause; this.queuedPause = false;
    this.interactPressed = false;
  }

  private pointerEverMoved = false;

  markPointerMoved(): void { this.pointerEverMoved = true; }

  setTouchVisible(v: boolean): void { this.sticks?.setVisible(v); }

  destroy(): void { this.sticks?.destroy(); }
}
