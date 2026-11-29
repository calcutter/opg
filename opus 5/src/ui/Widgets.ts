import Phaser from 'phaser';
import { COLORS } from '../config';
import { audio } from '../core/AudioBus';
import { Platform } from '../core/Platform';
import { Panel, UI, icon as uiIcon, setTxtTint, txt } from './Theme';
import type { Txt } from './Theme';

/**
 * Shared UI building blocks used by the menus, pause overlay and results screen.
 * OWNER: agent A7 (extend freely; keep the exported signatures).
 *
 * Everything here is pointer AND keyboard driven: each scene gets a focus group, arrow
 * keys / Tab move the highlight, Enter or Space activates, and left/right nudges a
 * focused slider. Touch targets are never smaller than 44px.
 */

interface Focusable {
  root: Phaser.GameObjects.Container;
  setFocus: (on: boolean) => void;
  activate: () => void;
  adjust?: (dir: number) => void;
}

class FocusGroup {
  items: Focusable[] = [];
  index = -1;
  enabled = Platform.isDesktop;

  add(f: Focusable): void {
    this.items.push(f);
    if (this.index < 0) this.select(0);
  }

  remove(f: Focusable): void {
    const i = this.items.indexOf(f);
    if (i < 0) return;
    this.items.splice(i, 1);
    if (this.index >= this.items.length) this.index = this.items.length - 1;
  }

  select(i: number): void {
    if (!this.items.length) return;
    const n = this.items.length;
    const next = ((i % n) + n) % n;
    if (next === this.index) return;
    this.items.forEach((it, k) => it.setFocus(this.enabled && k === next));
    this.index = next;
  }

  focusOf(f: Focusable): void { this.select(this.items.indexOf(f)); }

  move(delta: number): void {
    if (!this.items.length) return;
    this.select((this.index < 0 ? 0 : this.index) + delta);
    audio().play('ui_hover', { volume: 0.35 });
  }

  activate(): void {
    const it = this.items[this.index];
    if (it) it.activate();
  }

  adjust(dir: number): void {
    const it = this.items[this.index];
    if (it?.adjust) { it.adjust(dir); return; }
    this.move(dir);
  }
}

const groups = new WeakMap<Phaser.Scene, FocusGroup>();

/** The scene's keyboard focus ring, created on first use. */
export function focusGroup(scene: Phaser.Scene): FocusGroup {
  let g = groups.get(scene);
  if (g) return g;
  g = new FocusGroup();
  groups.set(scene, g);
  const kb = scene.input.keyboard;
  if (kb) {
    const down = (e: KeyboardEvent) => {
      const grp = groups.get(scene);
      if (!grp || !grp.enabled || !grp.items.length) return;
      switch (e.key) {
        case 'ArrowDown': case 'ArrowRight': grp.move(1); break;
        case 'ArrowUp': case 'ArrowLeft': grp.move(-1); break;
        case 'Tab': grp.move(e.shiftKey ? -1 : 1); break;
        case 'Enter': case ' ': grp.activate(); break;
        default: return;
      }
      e.preventDefault?.();
    };
    const downAdjust = (e: KeyboardEvent) => {
      const grp = groups.get(scene);
      if (!grp || !grp.enabled) return;
      const it = grp.items[grp.index];
      if (!it?.adjust) return;
      if (e.key === 'ArrowLeft') it.adjust(-1);
      else if (e.key === 'ArrowRight') it.adjust(1);
    };
    kb.on('keydown', downAdjust);
    kb.on('keydown', down);
    scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      kb.off('keydown', down);
      kb.off('keydown', downAdjust);
      groups.delete(scene);
    });
  } else {
    scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () => groups.delete(scene));
  }
  return g;
}

export interface ButtonOpts {
  width?: number;
  height?: number;
  font?: string;
  accent?: number;
  /** Small 'icons' sheet glyph shown to the left of the label. */
  icon?: string;
  /** Skip keyboard-focus registration (e.g. for decorative toggles). */
  noFocus?: boolean;
  onClick: () => void;
}

export interface ButtonApi {
  setLabel(text: string): void;
  focusMe(): void;
}

/** A chunky pixel button: 9-slice panel, hover / press / focus states, click sfx. */
export function makeButton(
  scene: Phaser.Scene, x: number, y: number, labelText: string, opts: ButtonOpts,
): Phaser.GameObjects.Container {
  const w = Math.max(opts.width ?? 340, 96);
  const h = Math.max(opts.height ?? 64, Platform.useTouchControls ? UI.touchMin + 12 : UI.touchMin);
  const accent = opts.accent ?? COLORS.uiAccent;

  const bg = new Panel(scene, 0, 0, w, h, { alpha: 0.82, accent: UI.edge });
  const cwRef = () => bg.panelWidth;
  const glow = scene.add.graphics();
  const drawGlow = (a: number) => {
    glow.clear();
    if (a <= 0) return;
    glow.fillStyle(accent, a);
    glow.fillRect(-cwRef() / 2 + 2, -h / 2 + 2, cwRef() - 4, h - 4);
  };
  drawGlow(0);

  // Focus chevrons either side of the label.
  const chev = scene.add.graphics();
  const drawChev = (on: boolean) => {
    chev.clear();
    if (!on) return;
    chev.fillStyle(accent, 1);
    const cx = cwRef() / 2 - 14, cy = 0, s = 7;
    chev.fillTriangle(-cx - s, cy - s, -cx + s, cy, -cx - s, cy + s);
    chev.fillTriangle(cx + s, cy - s, cx - s, cy, cx + s, cy + s);
  };

  let glyph: Phaser.GameObjects.Image | null = null;
  const hasIcon = !!opts.icon && scene.textures.exists('icons');
  if (hasIcon) glyph = uiIcon(scene, 0, 0, opts.icon as string, 24, COLORS.uiText);

  const t = txt(scene, 0, 1, labelText, { size: 'md', tint: COLORS.uiText, letterSpacing: 2 });
  const shadow = txt(scene, 0, 3, labelText, { size: 'md', tint: 0x05070d, letterSpacing: 2 });
  shadow.setAlpha(0.65);

  /** Current drawn width — grows if a label does not fit the requested width. */
  let cw = w;
  const place = () => {
    const tw = (t as unknown as { displayWidth: number }).displayWidth ?? 0;
    const need = Math.ceil(tw) + (glyph ? 40 : 0) + 48;
    const next = Math.max(w, need);
    if (next !== cw) {
      cw = next;
      bg.resize(cw, h);
      drawGlow(0);
      c?.setSize(cw, h);
      c?.setInteractive({ useHandCursor: true });
    }
    if (glyph) {
      const total = tw + 40;
      glyph.setPosition(Math.round(-total / 2 + 14), 0);
      t.setX(Math.round(-total / 2 + 40 + tw / 2));
      shadow.setX(t.x);
    } else {
      t.setX(0); shadow.setX(0);
    }
  };

  const kids: Phaser.GameObjects.GameObject[] = [bg, glow, chev, shadow, t];
  if (glyph) kids.push(glyph);
  const c = scene.add.container(Math.round(x), Math.round(y), kids);
  c.setSize(w, h);
  c.setInteractive({ useHandCursor: true });
  place();

  let focused = false;
  let hovered = false;
  let pressed = false;

  const paint = () => {
    const hot = hovered || focused;
    bg.setAccent(hot ? accent : UI.edge);
    bg.setFillAlpha(hot ? 0.92 : 0.8);
    drawGlow(pressed ? 0.34 : hot ? 0.16 : 0);
    drawChev(focused);
    setTxtTint(t, hot ? accent : COLORS.uiText);
    glyph?.setTint(hot ? accent : COLORS.uiText);
  };
  paint();

  const pop = () => {
    scene.tweens.killTweensOf(c);
    c.setScale(1);
    scene.tweens.add({ targets: c, scaleX: 0.96, scaleY: 0.9, duration: 70, yoyo: true, ease: 'Quad.Out' });
  };

  const fire = () => {
    audio().play('ui_click', { volume: 0.6 });
    pop();
    opts.onClick();
  };

  const self: Focusable = {
    root: c,
    setFocus: (on) => { focused = on; paint(); },
    activate: () => fire(),
  };

  const group = opts.noFocus ? null : focusGroup(scene);
  group?.add(self);

  c.on('pointerover', () => {
    hovered = true;
    group?.focusOf(self);
    paint();
    audio().play('ui_hover', { volume: 0.35 });
  });
  c.on('pointerout', () => { hovered = false; pressed = false; paint(); });
  c.on('pointerdown', () => { pressed = true; paint(); });
  c.on('pointerup', () => {
    if (!pressed) return;
    pressed = false; paint();
    fire();
  });
  c.once(Phaser.GameObjects.Events.DESTROY, () => group?.remove(self));

  const api = c as Phaser.GameObjects.Container & ButtonApi;
  api.setLabel = (s: string) => {
    (t as Phaser.GameObjects.BitmapText).setText(s);
    (shadow as Phaser.GameObjects.BitmapText).setText(s);
    place();
  };
  api.focusMe = () => group?.focusOf(self);
  return c;
}

export interface SliderOpts {
  width?: number;
  value: number;
  onChange: (v: number) => void;
  /** Optional 'icons' glyph drawn at the left of the track. */
  icon?: string;
}

/** A 0..1 slider with a segmented pixel track and a chunky draggable knob. */
export function makeSlider(
  scene: Phaser.Scene, x: number, y: number, opts: SliderOpts,
): Phaser.GameObjects.Container {
  const w = opts.width ?? 300;
  const SEGS = 16;
  let value = Phaser.Math.Clamp(opts.value, 0, 1);
  let focused = false;
  let hovered = false;

  const g = scene.add.graphics();
  const knob = scene.add.graphics();
  const valueText = txt(scene, w / 2 + 22, 0, '', { size: 'sm', tint: COLORS.uiDim, originX: 0 });

  let glyph: Phaser.GameObjects.Image | null = null;
  if (opts.icon && scene.textures.exists('icons')) {
    glyph = uiIcon(scene, -w / 2 - 28, 0, opts.icon, 22, COLORS.uiDim);
  }

  const render = () => {
    const hot = focused || hovered;
    const accent = hot ? COLORS.uiAccent : 0xd79433;
    g.clear();
    g.fillStyle(UI.fillDeep, 1);
    g.fillRect(-w / 2 - 2, -9, w + 4, 18);
    g.lineStyle(2, hot ? COLORS.uiAccent : COLORS.uiEdge, 1);
    g.strokeRect(-w / 2 - 2, -9, w + 4, 18);
    const segW = (w - (SEGS - 1) * 2) / SEGS;
    const lit = value * SEGS;
    for (let i = 0; i < SEGS; i++) {
      const fill = Phaser.Math.Clamp(lit - i, 0, 1);
      if (fill <= 0) continue;
      g.fillStyle(accent, 0.35 + 0.65 * fill);
      g.fillRect(-w / 2 + i * (segW + 2), -5, Math.max(1, segW * fill), 10);
    }
    knob.clear();
    const kx = -w / 2 + w * value;
    knob.fillStyle(0x05070d, 1);
    knob.fillRect(kx - 8, -16, 16, 32);
    knob.fillStyle(hot ? COLORS.uiAccent : COLORS.uiText, 1);
    knob.fillRect(kx - 6, -14, 12, 28);
    knob.fillStyle(0xffffff, hot ? 0.9 : 0.5);
    knob.fillRect(kx - 6, -14, 12, 3);
    (valueText as Phaser.GameObjects.BitmapText).setText(`${Math.round(value * 100)}%`);
    setTxtTint(valueText, hot ? COLORS.uiText : COLORS.uiDim);
    glyph?.setTint(hot ? COLORS.uiAccent : COLORS.uiDim);
  };
  render();

  const kids: Phaser.GameObjects.GameObject[] = [g, knob, valueText as Phaser.GameObjects.GameObject];
  if (glyph) kids.push(glyph);
  const c = scene.add.container(Math.round(x), Math.round(y), kids);
  c.setSize(w + 40, 48);
  c.setInteractive(
    new Phaser.Geom.Rectangle(-w / 2 - 18, -24, w + 36, 48),
    Phaser.Geom.Rectangle.Contains,
  );

  const tmp = new Phaser.Math.Vector2();
  const setFromPointer = (p: Phaser.Input.Pointer) => {
    c.getWorldTransformMatrix().applyInverse(p.x, p.y, tmp);
    const next = Phaser.Math.Clamp((tmp.x + w / 2) / w, 0, 1);
    if (next === value) return;
    value = next;
    render();
    opts.onChange(value);
  };

  let dragging = false;
  const onMove = (p: Phaser.Input.Pointer) => { if (dragging) setFromPointer(p); };
  const onUp = () => {
    if (!dragging) return;
    dragging = false;
    audio().play('ui_click', { volume: 0.3 });
    render();
  };
  scene.input.on('pointermove', onMove);
  scene.input.on('pointerup', onUp);
  scene.input.on('pointerupoutside', onUp);
  c.once(Phaser.GameObjects.Events.DESTROY, () => {
    scene.input.off('pointermove', onMove);
    scene.input.off('pointerup', onUp);
    scene.input.off('pointerupoutside', onUp);
  });

  const group = focusGroup(scene);
  const self: Focusable = {
    root: c,
    setFocus: (on) => { focused = on; render(); },
    activate: () => { /* sliders activate by dragging */ },
    adjust: (dir) => {
      value = Phaser.Math.Clamp(value + dir * 0.05, 0, 1);
      render();
      opts.onChange(value);
      audio().play('ui_hover', { volume: 0.3 });
    },
  };
  group.add(self);
  c.once(Phaser.GameObjects.Events.DESTROY, () => group.remove(self));

  c.on('pointerover', () => { hovered = true; group.focusOf(self); render(); });
  c.on('pointerout', () => { hovered = false; render(); });
  c.on('pointerdown', (p: Phaser.Input.Pointer) => { dragging = true; setFromPointer(p); });

  (c as Phaser.GameObjects.Container & { setValue: (v: number) => void }).setValue = (v: number) => {
    value = Phaser.Math.Clamp(v, 0, 1);
    render();
  };
  return c;
}

/** Headline text using the big RetroFont when available. */
export function heading(
  scene: Phaser.Scene, x: number, y: number, labelText: string, tint: number = COLORS.uiText,
): Phaser.GameObjects.GameObject {
  const shadow = txt(scene, x, y + 4, labelText, { size: 'xl', tint: 0x05070d, letterSpacing: 3 });
  shadow.setAlpha(0.7);
  const t = txt(scene, x, y, labelText, { size: 'xl', tint, letterSpacing: 3 });
  (t as Phaser.GameObjects.GameObject & { _opgShadow?: Txt })._opgShadow = shadow;
  return t;
}

/** Small body text using the small RetroFont when available. */
export function label(
  scene: Phaser.Scene, x: number, y: number, text: string, tint: number = COLORS.uiDim,
  originX = 0.5,
): Phaser.GameObjects.GameObject {
  return txt(scene, x, y, text, { size: 'sm', tint, originX, letterSpacing: 1 });
}

/** Move a heading (and its drop shadow) as one. */
export function moveHeading(obj: Phaser.GameObjects.GameObject, x: number, y: number): void {
  const t = obj as Phaser.GameObjects.Image & { _opgShadow?: Phaser.GameObjects.Image };
  t.setPosition?.(Math.round(x), Math.round(y));
  t._opgShadow?.setPosition?.(Math.round(x), Math.round(y + 4));
}
