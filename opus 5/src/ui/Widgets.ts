import Phaser from 'phaser';
import { COLORS } from '../config';
import { FONT_BIG, FONT_SMALL } from '../core/Assets';
import { audio } from '../core/AudioBus';

/**
 * Shared UI building blocks used by the menus, pause overlay and results screen.
 * OWNER: agent A7 (extend freely; keep the exported signatures).
 */

export interface ButtonOpts {
  width?: number;
  height?: number;
  font?: string;
  accent?: number;
  onClick: () => void;
}

/** A chunky pixel button: panel background, hover/press states, click sfx. */
export function makeButton(
  scene: Phaser.Scene, x: number, y: number, label: string, opts: ButtonOpts,
): Phaser.GameObjects.Container {
  const w = opts.width ?? 340;
  const h = opts.height ?? 64;
  const accent = opts.accent ?? COLORS.uiAccent;

  const bg = scene.add.graphics();
  const draw = (fill: number, edge: number, alpha: number) => {
    bg.clear();
    bg.fillStyle(fill, alpha);
    bg.fillRect(-w / 2, -h / 2, w, h);
    bg.lineStyle(2, edge, 1);
    bg.strokeRect(-w / 2, -h / 2, w, h);
    bg.fillStyle(edge, 1);
    bg.fillRect(-w / 2, -h / 2, 6, 6);
    bg.fillRect(w / 2 - 6, -h / 2, 6, 6);
    bg.fillRect(-w / 2, h / 2 - 6, 6, 6);
    bg.fillRect(w / 2 - 6, h / 2 - 6, 6, 6);
  };
  draw(COLORS.uiPanel, COLORS.uiEdge, 0.92);

  const fontKey = opts.font ?? (scene.cache.bitmapFont.exists(FONT_BIG) ? FONT_BIG : '');
  let text: Phaser.GameObjects.GameObject & { setTint?: (c: number) => unknown };
  if (fontKey) {
    const bt = scene.add.bitmapText(0, 0, fontKey, label).setOrigin(0.5, 0.5);
    bt.setTint(COLORS.uiText);
    text = bt;
  } else {
    text = scene.add.text(0, 0, label, {
      fontFamily: 'ui-monospace, monospace', fontSize: '22px',
      color: '#dfe6f2', letterSpacing: 4 as unknown as number,
    }).setOrigin(0.5, 0.5);
  }

  const c = scene.add.container(x, y, [bg, text as Phaser.GameObjects.GameObject]);
  c.setSize(w, h);
  c.setInteractive({ useHandCursor: true });

  c.on('pointerover', () => {
    draw(accent, accent, 0.22);
    (text as any).setTint?.(accent);
    (text as any).setColor?.('#ffb13b');
    audio().play('ui_hover', { volume: 0.4 });
  });
  c.on('pointerout', () => {
    draw(COLORS.uiPanel, COLORS.uiEdge, 0.92);
    (text as any).setTint?.(COLORS.uiText);
    (text as any).setColor?.('#dfe6f2');
  });
  c.on('pointerdown', () => { draw(accent, accent, 0.4); });
  c.on('pointerup', () => {
    draw(accent, accent, 0.22);
    audio().play('ui_click', { volume: 0.6 });
    opts.onClick();
  });
  return c;
}

export interface SliderOpts {
  width?: number;
  value: number;
  onChange: (v: number) => void;
}

/** A 0..1 slider with a pixel track and a draggable knob. */
export function makeSlider(
  scene: Phaser.Scene, x: number, y: number, opts: SliderOpts,
): Phaser.GameObjects.Container {
  const w = opts.width ?? 300;
  let value = Phaser.Math.Clamp(opts.value, 0, 1);

  const g = scene.add.graphics();
  const knob = scene.add.graphics();
  const valueText = scene.add.text(w / 2 + 28, 0, '', {
    fontFamily: 'ui-monospace, monospace', fontSize: '16px', color: '#8e9bb5',
  }).setOrigin(0, 0.5);

  const render = () => {
    g.clear();
    g.fillStyle(0x0d111b, 1);
    g.fillRect(-w / 2, -5, w, 10);
    g.fillStyle(COLORS.uiAccent, 1);
    g.fillRect(-w / 2, -5, w * value, 10);
    g.lineStyle(2, COLORS.uiEdge, 1);
    g.strokeRect(-w / 2, -5, w, 10);
    knob.clear();
    knob.fillStyle(COLORS.uiText, 1);
    knob.fillRect(-w / 2 + w * value - 6, -13, 12, 26);
    knob.lineStyle(2, 0x0d111b, 1);
    knob.strokeRect(-w / 2 + w * value - 6, -13, 12, 26);
    valueText.setText(`${Math.round(value * 100)}%`);
  };
  render();

  const c = scene.add.container(x, y, [g, knob, valueText]);
  c.setSize(w + 40, 40);
  c.setInteractive(new Phaser.Geom.Rectangle(-w / 2 - 14, -20, w + 28, 40),
    Phaser.Geom.Rectangle.Contains);

  let dragging = false;
  const setFromPointer = (p: Phaser.Input.Pointer) => {
    const local = p.x - (c.x + (c.parentContainer?.x ?? 0));
    value = Phaser.Math.Clamp((local + w / 2) / w, 0, 1);
    render();
    opts.onChange(value);
  };
  c.on('pointerdown', (p: Phaser.Input.Pointer) => { dragging = true; setFromPointer(p); });
  scene.input.on('pointermove', (p: Phaser.Input.Pointer) => { if (dragging) setFromPointer(p); });
  scene.input.on('pointerup', () => {
    if (dragging) { dragging = false; audio().play('ui_click', { volume: 0.3 }); }
  });

  (c as any).setValue = (v: number) => { value = Phaser.Math.Clamp(v, 0, 1); render(); };
  return c;
}

/** Headline text using the big RetroFont when available. */
export function heading(
  scene: Phaser.Scene, x: number, y: number, label: string, tint: number = COLORS.uiText,
): Phaser.GameObjects.GameObject {
  if (scene.cache.bitmapFont.exists(FONT_BIG)) {
    return scene.add.bitmapText(x, y, FONT_BIG, label).setOrigin(0.5, 0.5).setTint(tint);
  }
  return scene.add.text(x, y, label, {
    fontFamily: 'ui-monospace, monospace', fontSize: '28px',
    color: '#' + tint.toString(16).padStart(6, '0'),
  }).setOrigin(0.5, 0.5);
}

/** Small body text using the small RetroFont when available. */
export function label(
  scene: Phaser.Scene, x: number, y: number, text: string, tint: number = COLORS.uiDim,
  originX = 0.5,
): Phaser.GameObjects.GameObject {
  if (scene.cache.bitmapFont.exists(FONT_SMALL)) {
    return scene.add.bitmapText(x, y, FONT_SMALL, text)
      .setOrigin(originX, 0.5).setTint(tint).setScale(2);
  }
  return scene.add.text(x, y, text, {
    fontFamily: 'ui-monospace, monospace', fontSize: '16px',
    color: '#' + tint.toString(16).padStart(6, '0'),
  }).setOrigin(originX, 0.5);
}
