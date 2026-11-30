import Phaser from 'phaser';
import { isTouchDevice } from '../platform.js';
import { GAME_W, GAME_H } from '../config.js';
import { audio } from '../systems/AudioManager.js';
import { makeLabel, UI } from '../ui/widgets.js';

/**
 * Unified desktop + touch input. Lives in the HUD scene (so joysticks render
 * above the world) but computes world-space aim through the game camera.
 *
 *   const im = new InputManager(hudScene, gameScene.cameras.main, { touch?: bool });
 *   im.update(player.x, player.y)      // call once per frame (GameScene does this)
 *   im.moveX, im.moveY                 // -1..1 (normalised, deadzone 0.15)
 *   im.aimAngle                        // radians, world space
 *   im.aimActive                       // bool (desktop: always true)
 *   im.firing                          // bool
 *   im.aimWorldX / im.aimWorldY        // desktop only: pointer world position
 *   im.isTouch
 *   im.consume('nextWeapon' | 'weapon1' | 'weapon2' | 'weapon3' | 'flashlight' | 'pause') -> bool (one-shot)
 *   im.on('action', name) / im.on(name)  EventEmitter: fires when a one-shot action is triggered
 *   im.setWeapon(key), im.setFlashlight(owned, on)   update the touch button icons
 *   im.setEnabled(bool), im.destroy()
 */
const DEADZONE = 0.15;
const STICK_RADIUS = 70;        // px of thumb travel at full deflection
const AIM_ACTIVE_T = 0.30;
const AIM_FIRE_T = 0.55;
const ONE_SHOTS = ['nextWeapon', 'weapon1', 'weapon2', 'weapon3', 'flashlight', 'pause'];

export default class InputManager extends Phaser.Events.EventEmitter {
  constructor(uiScene, worldCamera, opts = {}) {
    super();
    this.scene = uiScene;
    this.worldCamera = worldCamera;
    const params = new URLSearchParams(location.search);
    this.isTouch = opts.touch ?? (params.get('touch') === '1' || isTouchDevice());
    this.enabled = true;

    this.moveX = 0; this.moveY = 0;
    this.aimAngle = 0; this.aimActive = !this.isTouch; this.firing = false;
    this.aimWorldX = 0; this.aimWorldY = 0;
    this.flags = Object.fromEntries(ONE_SHOTS.map((k) => [k, false]));
    this.sideInset = this.isTouch ? 40 : 0;

    this._listeners = [];
    this._setupKeyboard();
    this._setupMouse();
    if (this.isTouch) this._setupTouch();
  }

  // ------------------------------------------------------------------ public
  consume(name) {
    const v = !!this.flags[name];
    this.flags[name] = false;
    return v;
  }

  trigger(name) {
    // 'pause' must get through while disabled so the pause overlay can be closed again
    if (!this.enabled && name !== 'pause') return;
    if (this.enabled) this.flags[name] = true;
    this.emit('action', name);
    this.emit(name);
  }

  setEnabled(v) {
    this.enabled = !!v;
    if (!this.enabled) {
      this.moveX = this.moveY = 0;
      this.firing = false;
      if (this.isTouch) this.aimActive = false;
      for (const k of ONE_SHOTS) this.flags[k] = false;
      if (this.moveStick) this._releaseStick(this.moveStick);
      if (this.aimStick) this._releaseStick(this.aimStick);
    }
    if (this.touchUI) this.touchUI.setVisible(this.enabled);
  }

  /** Update the icon shown on the touch weapon button. */
  setWeapon(key) {
    this.weaponKey = key;
    if (this.weaponIcon) {
      const tex = `icon_${key}`;
      if (this.scene.textures.exists(tex)) this.weaponIcon.setTexture(tex).setVisible(true);
      else this.weaponIcon.setVisible(false);
    }
  }

  setFlashlight(owned, on) {
    if (!this.flashBtn) return;
    this.flashBtn.setVisible(!!owned);
    if (this.flashIcon) {
      this.flashIcon.setAlpha(on ? 1 : 0.45);
      if (on) this.flashIcon.setTint(0xfff2c0); else this.flashIcon.clearTint();
    }
  }

  /** Call once per frame with the player's world position. */
  update(playerX = 0, playerY = 0) {
    if (!this.enabled) return;
    if (this.isTouch) this._updateTouch();
    else this._updateDesktop(playerX, playerY);
  }

  destroy() {
    for (const [emitter, ev, fn] of this._listeners) emitter.off(ev, fn);
    this._listeners.length = 0;
    if (this.touchUI) this.touchUI.destroy();
    if (this.moveStick) { this.moveStick.base.destroy(); this.moveStick.thumb.destroy(); }
    if (this.aimStick) { this.aimStick.base.destroy(); this.aimStick.thumb.destroy(); }
    this.removeAllListeners();
  }

  // ---------------------------------------------------------------- desktop
  _on(emitter, ev, fn) { emitter.on(ev, fn); this._listeners.push([emitter, ev, fn]); }

  _setupKeyboard() {
    const kb = this.scene.input.keyboard;
    if (!kb) return;
    const K = Phaser.Input.Keyboard.KeyCodes;
    this.keys = kb.addKeys({
      up: K.W, down: K.S, left: K.A, right: K.D,
      up2: K.UP, down2: K.DOWN, left2: K.LEFT, right2: K.RIGHT,
      space: K.SPACE,
    });
    kb.addCapture([K.TAB, K.SPACE, K.UP, K.DOWN, K.LEFT, K.RIGHT]);
    const map = {
      'keydown-Q': 'nextWeapon', 'keydown-TAB': 'nextWeapon',
      'keydown-ONE': 'weapon1', 'keydown-TWO': 'weapon2', 'keydown-THREE': 'weapon3',
      'keydown-F': 'flashlight',
      'keydown-ESC': 'pause', 'keydown-P': 'pause',
    };
    for (const [ev, name] of Object.entries(map)) {
      this._on(kb, ev, (e) => { if (e && e.preventDefault) e.preventDefault(); this.trigger(name); });
    }
  }

  _setupMouse() {
    this._on(this.scene.input, 'wheel', (pointer, over, dx, dy) => {
      if (this.isTouch || !this.enabled) return;
      if (Math.abs(dy) > 0 || Math.abs(dx) > 0) this.trigger('nextWeapon');
    });
    // keep the context menu off the canvas (right click)
    this.scene.input.mouse && this.scene.input.mouse.disableContextMenu();
  }

  _updateDesktop(px, py) {
    const k = this.keys || {};
    const down = (a, b) => (a && a.isDown) || (b && b.isDown);
    let mx = (down(k.right, k.right2) ? 1 : 0) - (down(k.left, k.left2) ? 1 : 0);
    let my = (down(k.down, k.down2) ? 1 : 0) - (down(k.up, k.up2) ? 1 : 0);
    const len = Math.hypot(mx, my);
    if (len > 0) { mx /= len; my /= len; }
    this.moveX = mx; this.moveY = my;

    const pointer = this.scene.input.mousePointer || this.scene.input.activePointer;
    const wp = this.worldCamera.getWorldPoint(pointer.x, pointer.y);
    this.aimWorldX = wp.x; this.aimWorldY = wp.y;
    this.aimAngle = Math.atan2(wp.y - py, wp.x - px);
    this.aimActive = true;
    this.firing = pointer.leftButtonDown() || (k.space && k.space.isDown);
  }

  // ------------------------------------------------------------------ touch
  _setupTouch() {
    const s = this.scene;
    this.moveStick = this._makeStick();
    this.aimStick = this._makeStick();
    this._buildTouchUI();

    this._on(s.input, 'pointerdown', (pointer) => {
      if (!this.enabled) return;
      if (s.input.hitTestPointer(pointer).length > 0) return; // tapped a button
      const stick = pointer.x < GAME_W / 2 ? this.moveStick : this.aimStick;
      if (stick.pointerId !== null) return;
      stick.pointerId = pointer.id;
      stick.ox = pointer.x; stick.oy = pointer.y;
      stick.base.setPosition(pointer.x, pointer.y).setVisible(true).setAlpha(0);
      stick.thumb.setPosition(pointer.x, pointer.y).setVisible(true).setAlpha(0);
      s.tweens.add({ targets: [stick.base, stick.thumb], alpha: stick === this.moveStick ? 0.55 : 0.6, duration: 90 });
      stick.dx = 0; stick.dy = 0; stick.mag = 0;
    });
    this._on(s.input, 'pointermove', (pointer) => {
      const stick = this._stickFor(pointer);
      if (stick) this._dragStick(stick, pointer);
    });
    const release = (pointer) => {
      const stick = this._stickFor(pointer);
      if (stick) this._releaseStick(stick);
    };
    this._on(s.input, 'pointerup', release);
    this._on(s.input, 'pointerupoutside', release);
    this._on(s.input, 'pointercancel', release);
  }

  _makeStick() {
    const base = this.scene.add.image(0, 0, 'joystick_base').setDepth(60).setVisible(false).setScrollFactor(0);
    const thumb = this.scene.add.image(0, 0, 'joystick_thumb').setDepth(61).setVisible(false).setScrollFactor(0);
    return { base, thumb, pointerId: null, ox: 0, oy: 0, dx: 0, dy: 0, mag: 0 };
  }

  _stickFor(pointer) {
    if (this.moveStick && this.moveStick.pointerId === pointer.id) return this.moveStick;
    if (this.aimStick && this.aimStick.pointerId === pointer.id) return this.aimStick;
    return null;
  }

  _dragStick(stick, pointer) {
    let dx = pointer.x - stick.ox;
    let dy = pointer.y - stick.oy;
    const d = Math.hypot(dx, dy);
    if (d > STICK_RADIUS) {
      if (stick === this.moveStick) {
        // move stick follows the finger when dragged beyond its radius
        const ex = (d - STICK_RADIUS) / d;
        stick.ox += dx * ex; stick.oy += dy * ex;
        stick.base.setPosition(stick.ox, stick.oy);
        dx = pointer.x - stick.ox; dy = pointer.y - stick.oy;
      } else {
        dx = dx / d * STICK_RADIUS; dy = dy / d * STICK_RADIUS;
      }
    }
    stick.thumb.setPosition(stick.ox + dx, stick.oy + dy);
    const mag = Math.min(1, Math.hypot(dx, dy) / STICK_RADIUS);
    stick.mag = mag;
    if (mag > 0) { stick.dx = dx / STICK_RADIUS; stick.dy = dy / STICK_RADIUS; }
    else { stick.dx = 0; stick.dy = 0; }
  }

  _releaseStick(stick) {
    stick.pointerId = null;
    stick.dx = stick.dy = stick.mag = 0;
    this.scene.tweens.add({ targets: [stick.base, stick.thumb], alpha: 0, duration: 120, onComplete: () => { stick.base.setVisible(false); stick.thumb.setVisible(false); } });
  }

  _updateTouch() {
    const m = this.moveStick;
    if (m.mag > DEADZONE) {
      const scaled = (m.mag - DEADZONE) / (1 - DEADZONE);
      const len = Math.hypot(m.dx, m.dy) || 1;
      this.moveX = (m.dx / len) * scaled;
      this.moveY = (m.dy / len) * scaled;
    } else { this.moveX = 0; this.moveY = 0; }

    const a = this.aimStick;
    if (a.pointerId !== null && a.mag > AIM_ACTIVE_T) {
      this.aimAngle = Math.atan2(a.dy, a.dx);
      this.aimActive = true;
      this.firing = a.mag > AIM_FIRE_T;
    } else {
      this.aimActive = false;
      this.firing = false;
    }
  }

  _buildTouchUI() {
    const s = this.scene;
    const ui = s.add.container(0, 0).setDepth(50).setScrollFactor(0);
    this.touchUI = ui;
    const inset = this.sideInset + 24;

    const mkBtn = (x, y, size, onTap) => {
      const bg = s.add.nineslice(x, y, 'ui_panel', undefined, size, size, 24, 24, 24, 24).setAlpha(0.85);
      bg.setInteractive({ useHandCursor: true });
      bg.on('pointerdown', () => { bg.setScale(0.92); bg.setTint(0xffe0a0); });
      const up = () => { bg.setScale(1); bg.clearTint(); };
      bg.on('pointerout', up);
      bg.on('pointerup', () => { up(); if (!this.enabled) return; audio.play('ui_click', { volume: 0.6 }); onTap(); });
      ui.add(bg);
      return bg;
    };

    // bottom-right cluster, sitting above the aim stick zone (which is the lower right quadrant centre)
    const size = 76;
    const cy = GAME_H - 24 - 150 - size / 2 - 160;   // well above where a thumb usually lands
    const cx = GAME_W - inset - size / 2;
    const weaponBtn = mkBtn(cx, cy, size, () => this.trigger('nextWeapon'));
    this.weaponBtn = weaponBtn;
    this.weaponIcon = s.add.image(cx, cy, 'icon_shovel').setDisplaySize(48, 48);
    ui.add(this.weaponIcon);
    const swapHint = makeLabel(s, cx, cy + size / 2 - 2, 'SWAP', { font: 'body', size: 11, color: UI.color.muted, origin: [0.5, 1] });
    ui.add(swapHint);

    const fy = cy - size - 14;
    this.flashBtn = mkBtn(cx, fy, size, () => this.trigger('flashlight'));
    this.flashIcon = s.add.image(cx, fy, 'icon_flashlight').setDisplaySize(48, 48).setAlpha(0.45);
    ui.add(this.flashIcon);
    this.flashBtn.setVisible(false);
    this.flashIcon.setVisible(false);
    const fbVisible = this.flashBtn.setVisible.bind(this.flashBtn);
    this.flashBtn.setVisible = (v) => { fbVisible(v); this.flashIcon.setVisible(v); return this.flashBtn; };

    // pause: top-right
    const psize = 56;
    const px = GAME_W - inset - psize / 2;
    const py = 24 + psize / 2;
    this.pauseBtn = mkBtn(px, py, psize, () => this.trigger('pause'));
    const g = s.add.graphics();
    g.fillStyle(0xe8e2d0, 1);
    g.fillRoundedRect(px - 11, py - 12, 8, 24, 2);
    g.fillRoundedRect(px + 3, py - 12, 8, 24, 2);
    ui.add(g);
    if (this.weaponKey) this.setWeapon(this.weaponKey);
  }
}

export { InputManager };
