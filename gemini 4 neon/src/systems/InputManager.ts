import Phaser from 'phaser';
import { EVENTS } from '../config/constants';
import { WeaponId } from '../types/game';

export interface TouchMovePayload {
  x: number;
  y: number;
}

export interface TouchAimPayload {
  x: number;
  y: number;
  active: boolean;
  firing: boolean;
}

export interface InputCallbacks {
  onSelectWeapon?: (weapon: WeaponId) => void;
  onCycleWeapon?: (delta: 1 | -1) => void;
  onToggleFlashlight?: () => void;
  onTogglePause?: () => void;
  onTouchModeChange?: (isTouch: boolean) => void;
}

export class InputManager {
  private scene: Phaser.Scene;
  private callbacks: InputCallbacks;

  private isTouchDevice: boolean;
  private keys: {
    w: Phaser.Input.Keyboard.Key;
    a: Phaser.Input.Keyboard.Key;
    s: Phaser.Input.Keyboard.Key;
    d: Phaser.Input.Keyboard.Key;
    up: Phaser.Input.Keyboard.Key;
    down: Phaser.Input.Keyboard.Key;
    left: Phaser.Input.Keyboard.Key;
    right: Phaser.Input.Keyboard.Key;
  } | null = null;

  private mouseDown = false;
  private lastAimAngle = 0;

  private touchMove: TouchMovePayload = { x: 0, y: 0 };
  private touchAim: TouchAimPayload = { x: 0, y: 0, active: false, firing: false };

  private onKeyDownHandler: ((ev: KeyboardEvent) => void) | null = null;
  private onPointerDownHandler: ((pointer: Phaser.Input.Pointer) => void) | null = null;
  private onPointerUpHandler: ((pointer: Phaser.Input.Pointer) => void) | null = null;
  private onWheelHandler: (
    pointer: Phaser.Input.Pointer,
    gameObjects: Phaser.GameObjects.GameObject[],
    deltaX: number,
    deltaY: number
  ) => void;
  private onTouchMoveEvent: (payload: TouchMovePayload) => void;
  private onTouchAimEvent: (payload: TouchAimPayload) => void;
  private onWindowTouchStart: () => void;
  private onWindowBlur: () => void;

  constructor(scene: Phaser.Scene, callbacks: InputCallbacks = {}) {
    this.scene = scene;
    this.callbacks = callbacks;

    this.isTouchDevice =
      typeof window !== 'undefined' &&
      ('ontouchstart' in window || (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0));

    this.onWheelHandler = (_pointer, _objects, _dx, deltaY) => {
      if (Math.abs(deltaY) < 1) return;
      this.callbacks.onCycleWeapon?.(deltaY > 0 ? 1 : -1);
    };

    this.onTouchMoveEvent = (payload) => {
      this.setTouchMode(true);
      this.touchMove.x = Phaser.Math.Clamp(payload?.x ?? 0, -1, 1);
      this.touchMove.y = Phaser.Math.Clamp(payload?.y ?? 0, -1, 1);
    };

    this.onTouchAimEvent = (payload) => {
      this.setTouchMode(true);
      this.touchAim.x = Phaser.Math.Clamp(payload?.x ?? 0, -1, 1);
      this.touchAim.y = Phaser.Math.Clamp(payload?.y ?? 0, -1, 1);
      this.touchAim.active = Boolean(payload?.active);
      this.touchAim.firing = Boolean(payload?.firing);

      const mag = Math.hypot(this.touchAim.x, this.touchAim.y);
      if (this.touchAim.active && mag > 0.12) {
        this.lastAimAngle = Math.atan2(this.touchAim.y, this.touchAim.x);
      }
    };

    this.onWindowTouchStart = () => {
      this.setTouchMode(true);
    };

    this.onWindowBlur = () => {
      this.resetInputs();
    };

    this.setupKeyboard();
    this.setupPointer();
    this.setupEvents();
  }

  public setCallbacks(callbacks: InputCallbacks): void {
    this.callbacks = { ...this.callbacks, ...callbacks };
  }

  public isTouchMode(): boolean {
    return this.isTouchDevice;
  }

  public getMoveVector(): { x: number; y: number } {
    let x = 0;
    let y = 0;

    if (this.keys) {
      if (this.keys.a.isDown || this.keys.left.isDown) x -= 1;
      if (this.keys.d.isDown || this.keys.right.isDown) x += 1;
      if (this.keys.w.isDown || this.keys.up.isDown) y -= 1;
      if (this.keys.s.isDown || this.keys.down.isDown) y += 1;
    }

    if (x === 0 && y === 0) {
      const tx = this.touchMove.x;
      const ty = this.touchMove.y;
      const tMag = Math.hypot(tx, ty);
      if (tMag > 0.08) {
        if (tMag > 1) {
          return { x: tx / tMag, y: ty / tMag };
        }
        return { x: tx, y: ty };
      }
      return { x: 0, y: 0 };
    }

    const mag = Math.hypot(x, y);
    return mag > 0 ? { x: x / mag, y: y / mag } : { x: 0, y: 0 };
  }

  public getAimAngle(
    playerX: number,
    playerY: number,
    camera: Phaser.Cameras.Scene2D.Camera
  ): number {
    if (this.isTouchDevice) {
      const aimMag = Math.hypot(this.touchAim.x, this.touchAim.y);
      if (this.touchAim.active && aimMag > 0.12) {
        this.lastAimAngle = Math.atan2(this.touchAim.y, this.touchAim.x);
        return this.lastAimAngle;
      }

      const moveMag = Math.hypot(this.touchMove.x, this.touchMove.y);
      if (!this.touchAim.active && moveMag > 0.2) {
        this.lastAimAngle = Math.atan2(this.touchMove.y, this.touchMove.x);
      }
      return this.lastAimAngle;
    }

    const pointer = this.scene.input.activePointer;
    if (pointer) {
      const worldPoint = camera.getWorldPoint(pointer.x, pointer.y);
      const dx = worldPoint.x - playerX;
      const dy = worldPoint.y - playerY;
      if (dx * dx + dy * dy > 1) {
        this.lastAimAngle = Math.atan2(dy, dx);
      }
    }

    return this.lastAimAngle;
  }

  public isAttacking(): boolean {
    if (this.isTouchDevice) {
      return this.touchAim.firing;
    }
    const pointer = this.scene.input.activePointer;
    return this.mouseDown || Boolean(pointer?.isDown && pointer.leftButtonDown());
  }

  public resetInputs(): void {
    this.mouseDown = false;
    this.touchMove = { x: 0, y: 0 };
    this.touchAim = { x: 0, y: 0, active: false, firing: false };
  }

  public destroy(): void {
    const kb = this.scene.input.keyboard;
    if (kb && this.onKeyDownHandler) {
      kb.off('keydown', this.onKeyDownHandler);
    }

    if (this.onPointerDownHandler) {
      this.scene.input.off('pointerdown', this.onPointerDownHandler);
    }
    if (this.onPointerUpHandler) {
      this.scene.input.off('pointerup', this.onPointerUpHandler);
    }
    this.scene.input.off('wheel', this.onWheelHandler);

    this.scene.game.events.off(EVENTS.TOUCH_MOVE, this.onTouchMoveEvent);
    this.scene.game.events.off(EVENTS.TOUCH_AIM, this.onTouchAimEvent);

    if (typeof window !== 'undefined') {
      window.removeEventListener('touchstart', this.onWindowTouchStart);
      window.removeEventListener('blur', this.onWindowBlur);
    }
  }

  private setTouchMode(enabled: boolean): void {
    if (this.isTouchDevice !== enabled) {
      this.isTouchDevice = enabled;
      this.callbacks.onTouchModeChange?.(enabled);
    }
  }

  private setupKeyboard(): void {
    const kb = this.scene.input.keyboard;
    if (!kb) return;

    this.keys = {
      w: kb.addKey(Phaser.Input.Keyboard.KeyCodes.W),
      a: kb.addKey(Phaser.Input.Keyboard.KeyCodes.A),
      s: kb.addKey(Phaser.Input.Keyboard.KeyCodes.S),
      d: kb.addKey(Phaser.Input.Keyboard.KeyCodes.D),
      up: kb.addKey(Phaser.Input.Keyboard.KeyCodes.UP),
      down: kb.addKey(Phaser.Input.Keyboard.KeyCodes.DOWN),
      left: kb.addKey(Phaser.Input.Keyboard.KeyCodes.LEFT),
      right: kb.addKey(Phaser.Input.Keyboard.KeyCodes.RIGHT),
    };

    this.onKeyDownHandler = (ev: KeyboardEvent) => {
      if (ev.repeat) return;

      switch (ev.code) {
        case 'Digit1':
          this.callbacks.onSelectWeapon?.('shovel');
          break;
        case 'Digit2':
          this.callbacks.onSelectWeapon?.('handgun');
          break;
        case 'Digit3':
          this.callbacks.onSelectWeapon?.('shotgun');
          break;
        case 'KeyQ':
          this.callbacks.onCycleWeapon?.(-1);
          break;
        case 'KeyE':
          this.callbacks.onCycleWeapon?.(1);
          break;
        case 'KeyF':
          this.callbacks.onToggleFlashlight?.();
          break;
        case 'Escape':
        case 'KeyP':
          this.callbacks.onTogglePause?.();
          break;
        default:
          break;
      }
    };

    kb.on('keydown', this.onKeyDownHandler);
  }

  private setupPointer(): void {
    this.onPointerDownHandler = (pointer: Phaser.Input.Pointer) => {
      if (pointer.wasTouch) {
        this.setTouchMode(true);
        return;
      }
      if (pointer.leftButtonDown()) {
        this.mouseDown = true;
      }
    };

    this.onPointerUpHandler = (pointer: Phaser.Input.Pointer) => {
      if (pointer.wasTouch) return;
      if (!pointer.leftButtonDown()) {
        this.mouseDown = false;
      }
    };

    this.scene.input.on('pointerdown', this.onPointerDownHandler);
    this.scene.input.on('pointerup', this.onPointerUpHandler);
    this.scene.input.on('wheel', this.onWheelHandler);
  }

  private setupEvents(): void {
    this.scene.game.events.on(EVENTS.TOUCH_MOVE, this.onTouchMoveEvent);
    this.scene.game.events.on(EVENTS.TOUCH_AIM, this.onTouchAimEvent);

    if (typeof window !== 'undefined') {
      window.addEventListener('touchstart', this.onWindowTouchStart, { passive: true });
      window.addEventListener('blur', this.onWindowBlur);
    }
  }
}
