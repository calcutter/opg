import Phaser from 'phaser';
import { audio } from '../systems/AudioManager.js';

/**
 * Reusable UI factories. All return Phaser game objects (Containers mostly) so
 * callers can position / depth / tween them like anything else.
 */
export const UI = {
  font: {
    heading: 'Georgia, "Times New Roman", serif',
    body: '"Segoe UI", Helvetica, Arial, sans-serif',
    mono: '"SF Mono", Menlo, Consolas, monospace',
  },
  color: {
    parchment: '#e8e2d0',
    amber: '#ffb347',
    muted: '#9aa3b8',
    red: '#ff5a5a',
    green: '#7ad17a',
    dark: '#0b0e18',
  },
  hex: {
    parchment: 0xe8e2d0,
    amber: 0xffb347,
    muted: 0x9aa3b8,
    red: 0xff5a5a,
    green: 0x7ad17a,
    dark: 0x0b0e18,
  },
};

/** Text with a consistent style. opts: { size, color, font: 'heading'|'body'|'mono', align, shadow, origin, stroke, wrap } */
export function makeLabel(scene, x, y, text, opts = {}) {
  const font = UI.font[opts.font || 'body'];
  const style = {
    fontFamily: font,
    fontSize: `${opts.size ?? 22}px`,
    color: opts.color || UI.color.parchment,
    align: opts.align || 'left',
    fontStyle: opts.bold ? 'bold' : (opts.fontStyle || 'normal'),
  };
  if (opts.wrap) style.wordWrap = { width: opts.wrap, useAdvancedWrap: true };
  if (opts.stroke) { style.stroke = opts.stroke; style.strokeThickness = opts.strokeThickness ?? 3; }
  const t = scene.add.text(x, y, text, style);
  if (opts.shadow !== false) t.setShadow(2, 2, '#000000', opts.shadowBlur ?? 4, false, true);
  if (opts.origin !== undefined) {
    if (Array.isArray(opts.origin)) t.setOrigin(opts.origin[0], opts.origin[1]);
    else t.setOrigin(opts.origin);
  }
  if (opts.lineSpacing) t.setLineSpacing(opts.lineSpacing);
  return t;
}

/**
 * 9-slice panel (24px borders) centred on x,y, with an opaque dark backing so
 * overlays never bleed through. Returns a Container (.frame = nineslice, .bg = backing).
 */
export function makePanel(scene, x, y, w, h, opts = {}) {
  const c = scene.add.container(x, y);
  const bg = scene.add.graphics();
  bg.fillStyle(opts.bgColor ?? 0x0b0e18, opts.bgAlpha ?? 0.94);
  bg.fillRoundedRect(-w / 2 + 6, -h / 2 + 6, w - 12, h - 12, 14);
  const frame = scene.add.nineslice(0, 0, 'ui_panel', undefined, w, h, 24, 24, 24, 24);
  if (opts.alpha !== undefined) frame.setAlpha(opts.alpha);
  if (opts.tint !== undefined) frame.setTint(opts.tint);
  c.add([bg, frame]);
  c.bg = bg; c.frame = frame;
  c.setSize(w, h);
  return c;
}

/**
 * Button with hover/press feedback. Returns a Container with:
 *   .setLabel(text), .setEnabled(bool), .label (Text), .bg (Image)
 */
export function makeButton(scene, x, y, label, onClick, opts = {}) {
  const width = opts.width ?? 320;
  const height = opts.height ?? 80;
  const c = scene.add.container(x, y);
  const bg = scene.add.image(0, 0, 'ui_button').setDisplaySize(width, height);
  const txt = makeLabel(scene, 0, opts.textOffsetY ?? -2, label, {
    font: opts.font || 'heading',
    size: opts.fontSize ?? Math.round(height * 0.40),
    color: opts.color || UI.color.parchment,
    origin: 0.5,
    align: 'center',
  });
  if (opts.icon) {
    const icon = scene.add.image(-width / 2 + height / 2, 0, opts.icon).setDisplaySize(height * 0.7, height * 0.7);
    c.add(icon);
    c.icon = icon;
  }
  c.add([bg, txt]);
  c.bg = bg;
  c.label = txt;
  c.enabled = true;
  c.setSize(width, height);
  c.setInteractive({ useHandCursor: true });

  let hovered = false;
  let pressed = false;
  const refresh = () => {
    if (!c.enabled) { bg.setTexture('ui_button'); bg.setDisplaySize(width, height); c.setAlpha(0.5); c.setScale(1); return; }
    c.setAlpha(1);
    bg.setTexture(hovered ? 'ui_button_hover' : 'ui_button');
    bg.setDisplaySize(width, height);
    txt.setColor(hovered ? (opts.hoverColor || UI.color.amber) : (opts.color || UI.color.parchment));
    const target = pressed ? 0.95 : (hovered ? 1.04 : 1);
    scene.tweens.add({ targets: c, scaleX: target, scaleY: target, duration: 90, ease: 'Quad.easeOut' });
  };
  c.on('pointerover', () => { if (!c.enabled) return; hovered = true; audio.play('ui_hover', { volume: 0.5 }); refresh(); });
  c.on('pointerout', () => { hovered = false; pressed = false; refresh(); });
  c.on('pointerdown', (pointer) => { if (!c.enabled) return; pressed = true; refresh(); });
  c.on('pointerup', (pointer, lx, ly, event) => {
    if (!c.enabled) return;
    const wasPressed = pressed;
    pressed = false;
    refresh();
    if (wasPressed) {
      audio.play('ui_click', { volume: 0.8 });
      if (onClick) onClick(c, pointer);
    }
  });
  c.setLabel = (t) => { txt.setText(t); return c; };
  c.setEnabled = (v) => { c.enabled = !!v; if (!v) { hovered = false; pressed = false; } refresh(); return c; };
  c.flash = () => {
    hovered = true; refresh();
    scene.time.delayedCall(140, () => { hovered = false; refresh(); });
  };
  return c;
}

/**
 * Horizontal slider. value01 in 0..1. onChange(value, final) is called while
 * dragging (final=false) and on release / click (final=true).
 * Returns a Container with .setValue(v), .getValue(), .label, .valueText
 */
export function makeSlider(scene, x, y, value01, onChange, opts = {}) {
  const width = opts.width ?? 400;
  const c = scene.add.container(x, y);
  let value = Phaser.Math.Clamp(value01 ?? 0, 0, 1);

  const track = scene.add.image(0, 0, 'ui_slider_track').setDisplaySize(width, 16);
  // filled portion: a cropped tinted copy of the track
  const fill = scene.add.image(-width / 2, 0, 'ui_slider_track').setOrigin(0, 0.5).setDisplaySize(width, 16).setTint(0xffb347).setAlpha(0.9);
  const knob = scene.add.image(0, 0, 'ui_slider_knob').setDisplaySize(32, 32);
  const hit = scene.add.zone(0, 0, width + 32, 44).setInteractive({ useHandCursor: true });
  c.add([track, fill, knob, hit]);

  const valueText = makeLabel(scene, width / 2 + 24, 0, '', { font: 'mono', size: 20, color: UI.color.amber, origin: [0, 0.5] });
  c.add(valueText);
  c.valueText = valueText;
  if (opts.label) {
    const label = makeLabel(scene, -width / 2, -34, opts.label, { font: 'heading', size: 22, color: UI.color.parchment, origin: [0, 0.5] });
    c.add(label);
    c.label = label;
  }

  const layout = () => {
    const kx = -width / 2 + value * width;
    knob.x = kx;
    fill.setCrop(0, 0, Math.max(0, value * fill.width), fill.height);
    valueText.setText(`${Math.round(value * 100)}%`);
  };
  const setFromLocalX = (lx, final) => {
    const v = Phaser.Math.Clamp((lx + width / 2) / width, 0, 1);
    const changed = v !== value;
    value = v;
    layout();
    if (onChange && (changed || final)) onChange(value, !!final);
  };

  let dragging = false;
  const toLocal = (pointer) => {
    const m = c.getWorldTransformMatrix();
    const out = new Phaser.Math.Vector2();
    m.applyInverse(pointer.x, pointer.y, out);
    return out.x;
  };
  hit.on('pointerdown', (pointer) => {
    dragging = true;
    scene.tweens.add({ targets: knob, scaleX: knob.scaleX * 1.15, scaleY: knob.scaleY * 1.15, duration: 80 });
    setFromLocalX(toLocal(pointer), false);
  });
  const onMove = (pointer) => { if (dragging && pointer.isDown) setFromLocalX(toLocal(pointer), false); };
  const onUp = (pointer) => {
    if (!dragging) return;
    dragging = false;
    knob.setDisplaySize(32, 32);
    setFromLocalX(toLocal(pointer), true);
  };
  scene.input.on('pointermove', onMove);
  scene.input.on('pointerup', onUp);
  scene.input.on('pointerupoutside', onUp);
  c.once('destroy', () => {
    scene.input.off('pointermove', onMove);
    scene.input.off('pointerup', onUp);
    scene.input.off('pointerupoutside', onUp);
  });

  c.setValue = (v) => { value = Phaser.Math.Clamp(v, 0, 1); layout(); return c; };
  c.getValue = () => value;
  layout();
  return c;
}

/** Two-frame toggle (ui_toggle: frame 0 off, frame 1 on). Returns Container with .setValue / .getValue */
export function makeToggle(scene, x, y, on, onChange, opts = {}) {
  const c = scene.add.container(x, y);
  let value = !!on;
  const sprite = scene.add.image(0, 0, 'ui_toggle', value ? 1 : 0);
  c.add(sprite);
  if (opts.label) {
    const label = makeLabel(scene, -sprite.width / 2 - 20, 0, opts.label, { font: 'heading', size: 22, color: UI.color.parchment, origin: [1, 0.5] });
    c.add(label);
    c.label = label;
  }
  const state = makeLabel(scene, sprite.width / 2 + 16, 0, value ? 'ON' : 'OFF', { font: 'mono', size: 20, color: value ? UI.color.amber : UI.color.muted, origin: [0, 0.5] });
  c.add(state);
  const refresh = () => {
    sprite.setFrame(value ? 1 : 0);
    state.setText(value ? 'ON' : 'OFF').setColor(value ? UI.color.amber : UI.color.muted);
  };
  sprite.setInteractive({ useHandCursor: true });
  sprite.on('pointerover', () => { sprite.setTint(0xfff0d0); audio.play('ui_hover', { volume: 0.5 }); });
  sprite.on('pointerout', () => sprite.clearTint());
  sprite.on('pointerup', () => {
    value = !value;
    refresh();
    audio.play('ui_click', { volume: 0.8 });
    scene.tweens.add({ targets: sprite, scaleX: 1.1, scaleY: 1.1, duration: 70, yoyo: true });
    if (onChange) onChange(value);
  });
  c.setValue = (v) => { value = !!v; refresh(); return c; };
  c.getValue = () => value;
  return c;
}

/** Full-screen dim rectangle that swallows input. */
export function makeDim(scene, alpha = 0.6, color = 0x000000) {
  const r = scene.add.rectangle(0, 0, scene.scale.width, scene.scale.height, color, alpha).setOrigin(0);
  r.setInteractive();
  return r;
}
