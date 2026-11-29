import { GAME_HEIGHT, GAME_WIDTH, isTouchDevice } from '../config.js';

/** Dual-stick touch controls. Read `state`, call getState(), or subscribe to
 * `scene.game.events` event `virtual-controls` each frame. Aim is normalized. */
export class VirtualControls {
  constructor(scene) {
    this.scene = scene;
    this.enabled = isTouchDevice();
    this.state = { moveX: 0, moveY: 0, aimX: 0, aimY: 0, firing: false, active: false };
    this.pointerStick = new Map();
    this.radius = 82;
    this.knobRange = 56;
    this.createStick('move', 155, GAME_HEIGHT - 150, 'MOVE');
    this.createStick('aim', GAME_WIDTH - 155, GAME_HEIGHT - 150, 'AIM / FIRE');
    this.setVisible(this.enabled);
    scene.input.on('pointerdown', this.onDown, this);
    scene.input.on('pointermove', this.onMove, this);
    scene.input.on('pointerup', this.onUp, this);
    scene.input.on('pointerupoutside', this.onUp, this);
    scene.events.once('shutdown', () => this.destroy());
  }

  createStick(name, x, y, label) {
    const ring = this.scene.add.circle(x, y, this.radius, 0x081016, 0.32).setScrollFactor(0).setDepth(900).setStrokeStyle(4, 0xd4e8d8, 0.34);
    const inner = this.scene.add.circle(x, y, 30, 0xf4e5c2, 0.26).setScrollFactor(0).setDepth(901).setStrokeStyle(2, 0xe9b95c, 0.6);
    const text = this.scene.add.text(x, y - this.radius - 27, label, { fontFamily: 'sans-serif', fontSize: '14px', fontStyle: 'bold', color: '#d4e8d8', letterSpacing: 2 }).setOrigin(0.5).setScrollFactor(0).setDepth(902).setAlpha(0.58);
    this[`${name}Stick`] = { name, x, y, ring, knob: inner, label: text, pointerId: null };
  }

  onDown(pointer) {
    if (!this.enabled) return;
    // Reserve the upper half for HUD/pause interactions and prevent an
    // accidental sprint when a player taps a status element.
    if (pointer.y < GAME_HEIGHT * 0.48) return;
    const name = pointer.x < GAME_WIDTH / 2 ? 'move' : 'aim';
    const stick = this[`${name}Stick`];
    if (stick.pointerId !== null) return;
    stick.pointerId = pointer.id;
    this.pointerStick.set(pointer.id, stick);
    stick.ring.setAlpha(0.8); stick.knob.setAlpha(0.9); stick.label.setAlpha(0.9);
    this.updateStick(stick, pointer.x, pointer.y);
  }

  onMove(pointer) {
    if (!pointer.isDown) return;
    const stick = this.pointerStick.get(pointer.id);
    if (stick) this.updateStick(stick, pointer.x, pointer.y);
  }

  onUp(pointer) {
    const stick = this.pointerStick.get(pointer.id);
    if (!stick) return;
    this.pointerStick.delete(pointer.id); stick.pointerId = null;
    stick.knob.setPosition(stick.x, stick.y); stick.ring.setAlpha(0.42); stick.knob.setAlpha(0.45); stick.label.setAlpha(0.58);
    if (stick.name === 'move') { this.state.moveX = 0; this.state.moveY = 0; }
    else { this.state.aimX = 0; this.state.aimY = 0; this.state.firing = false; }
    this.publish();
  }

  updateStick(stick, x, y) {
    let dx = x - stick.x; let dy = y - stick.y;
    const length = Math.hypot(dx, dy) || 1;
    const clamped = Math.min(this.knobRange, length);
    dx /= length; dy /= length;
    stick.knob.setPosition(stick.x + dx * clamped, stick.y + dy * clamped);
    const strength = Math.min(1, length / this.knobRange);
    if (stick.name === 'move') { this.state.moveX = dx * strength; this.state.moveY = dy * strength; }
    else { this.state.aimX = dx; this.state.aimY = dy; this.state.firing = length > 16; }
    this.publish();
  }

  publish() {
    this.state.active = this.pointerStick.size > 0;
    this.scene.game.events.emit('virtual-controls', this.getState());
  }

  getState() { return { ...this.state }; }
  update() { if (this.enabled) this.publish(); return this.state; }
  setVisible(visible) {
    this.enabled = !!visible;
    ['moveStick', 'aimStick'].forEach((key) => Object.values(this[key]).filter((o) => o?.setVisible).forEach((o) => o.setVisible(this.enabled)));
  }
  destroy() {
    this.scene?.input.off('pointerdown', this.onDown, this);
    this.scene?.input.off('pointermove', this.onMove, this);
    this.scene?.input.off('pointerup', this.onUp, this);
    this.scene?.input.off('pointerupoutside', this.onUp, this);
    ['moveStick', 'aimStick'].forEach((key) => Object.values(this[key] || {}).filter((o) => o?.destroy).forEach((o) => o.destroy()));
  }
}
