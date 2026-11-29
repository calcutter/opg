import Phaser from 'phaser';
import { COLORS } from '../config';
import { FONT_BIG, FONT_SMALL, frameOf } from '../core/Assets';
import { Platform } from '../core/Platform';

/**
 * Shared look-and-feel primitives for every OPG screen: safe-area aware insets, the
 * pixel text helper (RetroFont with a plain-text fallback), the 9-sliced panel and a
 * couple of tiny drawing utilities.
 *
 * OWNER: agent A7.
 */

export const UI = {
  /** Outer margin from the canvas edge, before safe-area insets. */
  pad: 26,
  /** Minimum touch target. */
  touchMin: 44,
  radius: 6,
  fill: 0x141a28,
  fillDeep: 0x0b0f1a,
  edge: COLORS.uiEdge,
  edgeHi: 0x6c7b9c,
  accent: COLORS.uiAccent,
  danger: COLORS.uiDanger,
  good: COLORS.uiGood,
  text: COLORS.uiText,
  dim: COLORS.uiDim,
} as const;

export type Txt = Phaser.GameObjects.BitmapText | Phaser.GameObjects.Text;
export type TxtSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';

interface SizeSpec { font: string; scale: number; px: number; }

const SIZES: Record<TxtSize, SizeSpec> = {
  xs: { font: FONT_SMALL, scale: 1, px: 12 },
  sm: { font: FONT_SMALL, scale: 2, px: 16 },
  md: { font: FONT_SMALL, scale: 3, px: 22 },
  lg: { font: FONT_BIG, scale: 2, px: 30 },
  xl: { font: FONT_BIG, scale: 3, px: 44 },
};

export function hex(c: number): string {
  return '#' + (c & 0xffffff).toString(16).padStart(6, '0');
}

export interface TxtOpts {
  size?: TxtSize;
  tint?: number;
  originX?: number;
  originY?: number;
  letterSpacing?: number;
}

/** Pixel text. Uses the RetroFont when it is registered, otherwise a monospace fallback. */
export function txt(
  scene: Phaser.Scene, x: number, y: number, text: string, opts: TxtOpts = {},
): Txt {
  const spec = SIZES[opts.size ?? 'sm'];
  const tint = opts.tint ?? UI.text;
  const ox = opts.originX ?? 0.5;
  const oy = opts.originY ?? 0.5;
  if (scene.cache.bitmapFont.exists(spec.font)) {
    const bt = scene.add.bitmapText(Math.round(x), Math.round(y), spec.font, text);
    bt.setOrigin(ox, oy).setScale(spec.scale).setTint(tint);
    if (opts.letterSpacing) bt.setLetterSpacing(opts.letterSpacing);
    return bt;
  }
  const t = scene.add.text(Math.round(x), Math.round(y), text, {
    fontFamily: 'ui-monospace, "SF Mono", Menlo, monospace',
    fontSize: `${spec.px}px`,
    color: hex(tint),
  }).setOrigin(ox, oy);
  t.setLetterSpacing?.(opts.letterSpacing ?? 1);
  return t;
}

export function setTxtTint(t: Txt | null | undefined, tint: number): void {
  if (!t) return;
  const any = t as unknown as { setTint?: (c: number) => unknown; setColor?: (c: string) => unknown };
  any.setTint?.(tint);
  any.setColor?.(hex(tint));
}

/** A UI icon from the generated 'icons' sheet, sized in logical px (icons are 28px). */
export function icon(
  scene: Phaser.Scene, x: number, y: number, name: string, px = 28, tint?: number,
): Phaser.GameObjects.Image {
  const img = scene.add.image(Math.round(x), Math.round(y), 'icons', frameOf('icons', name));
  img.setScale(px / 28);
  if (tint !== undefined) img.setTint(tint);
  return img;
}

/**
 * A chiselled UI panel. Uses the generated 9-slice when it has loaded and always draws a
 * crisp 1px inner highlight + corner studs on top so it reads as pixel art.
 */
export class Panel extends Phaser.GameObjects.Container {
  private ns: Phaser.GameObjects.NineSlice | null = null;
  private g: Phaser.GameObjects.Graphics;
  private pw: number;
  private ph: number;
  private alphaFill: number;
  private accent: number;
  private studs: boolean;

  constructor(
    scene: Phaser.Scene, x: number, y: number, w: number, h: number,
    opts: { alpha?: number; accent?: number; studs?: boolean; tint?: number } = {},
  ) {
    super(scene, Math.round(x), Math.round(y));
    this.pw = w; this.ph = h;
    this.alphaFill = opts.alpha ?? 0.9;
    this.accent = opts.accent ?? UI.edge;
    this.studs = opts.studs !== false;

    if (scene.textures.exists('panel')) {
      this.ns = scene.add.nineslice(0, 0, 'panel', undefined, w, h, 16, 16, 16, 16);
      this.ns.setAlpha(this.alphaFill);
      if (opts.tint !== undefined) this.ns.setTint(opts.tint);
      this.add(this.ns);
    }
    this.g = scene.add.graphics();
    this.add(this.g);
    this.redraw();
    scene.add.existing(this);
  }

  get panelWidth(): number { return this.pw; }
  get panelHeight(): number { return this.ph; }

  setAccent(c: number): this { this.accent = c; this.redraw(); return this; }

  setFillAlpha(a: number): this {
    this.alphaFill = a;
    this.ns?.setAlpha(a);
    this.redraw();
    return this;
  }

  resize(w: number, h: number): this {
    this.pw = w; this.ph = h;
    this.ns?.setSize(w, h);
    this.redraw();
    return this;
  }

  private redraw(): void {
    const { pw: w, ph: h } = this;
    const g = this.g;
    g.clear();
    if (!this.ns) {
      g.fillStyle(UI.fill, this.alphaFill);
      g.fillRect(-w / 2, -h / 2, w, h);
    } else {
      // The 9-slice centre is stretched, so any shading baked into it smears into a
      // blob on big panels. Flatten it with a solid interior fill.
      g.fillStyle(UI.fill, this.alphaFill * 0.72);
      g.fillRect(-w / 2 + 5, -h / 2 + 5, w - 10, h - 10);
    }
    // Chisel: dark outer line, bright inner line.
    g.lineStyle(2, 0x05070d, 0.85);
    g.strokeRect(-w / 2 - 1, -h / 2 - 1, w + 2, h + 2);
    g.lineStyle(2, this.accent, 0.95);
    g.strokeRect(-w / 2, -h / 2, w, h);
    g.lineStyle(1, UI.edgeHi, 0.22);
    g.strokeRect(-w / 2 + 3, -h / 2 + 3, w - 6, h - 6);
    if (this.studs) {
      g.fillStyle(this.accent, 1);
      const s = 5;
      g.fillRect(-w / 2, -h / 2, s, s);
      g.fillRect(w / 2 - s, -h / 2, s, s);
      g.fillRect(-w / 2, h / 2 - s, s, s);
      g.fillRect(w / 2 - s, h / 2 - s, s, s);
    }
  }
}

export function panel(
  scene: Phaser.Scene, x: number, y: number, w: number, h: number,
  opts?: { alpha?: number; accent?: number; studs?: boolean; tint?: number },
): Panel {
  return new Panel(scene, x, y, w, h, opts);
}

export interface Insets { left: number; right: number; top: number; bottom: number; }

let probe: HTMLDivElement | null = null;

function cssSafeInsets(): Insets {
  try {
    if (!probe) {
      probe = document.createElement('div');
      probe.style.cssText = [
        'position:fixed', 'left:0', 'top:0', 'width:0', 'height:0',
        'visibility:hidden', 'pointer-events:none',
        'padding-left:env(safe-area-inset-left,0px)',
        'padding-right:env(safe-area-inset-right,0px)',
        'padding-top:env(safe-area-inset-top,0px)',
        'padding-bottom:env(safe-area-inset-bottom,0px)',
      ].join(';');
      document.body.appendChild(probe);
    }
    const cs = getComputedStyle(probe);
    return {
      left: parseFloat(cs.paddingLeft) || 0,
      right: parseFloat(cs.paddingRight) || 0,
      top: parseFloat(cs.paddingTop) || 0,
      bottom: parseFloat(cs.paddingBottom) || 0,
    };
  } catch {
    return { left: 0, right: 0, top: 0, bottom: 0 };
  }
}

/**
 * Safe-area insets converted into logical canvas px, plus the base UI margin. Every
 * screen anchors to these rather than to the raw canvas edge so notches never clip.
 */
export function insets(scene: Phaser.Scene): Insets {
  const css = cssSafeInsets();
  const disp = scene.scale.displaySize;
  const sx = disp.width > 0 ? scene.scale.width / disp.width : 1;
  const sy = disp.height > 0 ? scene.scale.height / disp.height : 1;
  const extra = Platform.useTouchControls ? 8 : 0;
  return {
    left: Math.round(css.left * sx) + UI.pad + extra,
    right: Math.round(css.right * sx) + UI.pad + extra,
    top: Math.round(css.top * sy) + UI.pad * 0.7,
    bottom: Math.round(css.bottom * sy) + UI.pad * 0.7,
  };
}

/** Vertical gradient fill, used by every full-screen backdrop. */
export function gradientRect(
  scene: Phaser.Scene, w: number, h: number, top: number, bottom: number,
): Phaser.GameObjects.Graphics {
  const g = scene.add.graphics();
  (g as unknown as { _opgPaint: (w: number, h: number, t: number, b: number) => void })._opgPaint =
    (ww: number, hh: number, t: number, b: number) => {
      g.clear();
      g.fillGradientStyle(t, t, b, b, 1);
      g.fillRect(0, 0, ww, hh);
    };
  g.fillGradientStyle(top, top, bottom, bottom, 1);
  g.fillRect(0, 0, w, h);
  return g;
}

export function repaintGradient(
  g: Phaser.GameObjects.Graphics, w: number, h: number, top: number, bottom: number,
): void {
  g.clear();
  g.fillGradientStyle(top, top, bottom, bottom, 1);
  g.fillRect(0, 0, w, h);
}

/** MM:SS */
export function clockString(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  const m = Math.floor(s / 60);
  return `${m}:${(s % 60).toString().padStart(2, '0')}`;
}
