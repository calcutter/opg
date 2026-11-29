// Shared UI theme: colours, fonts, text helpers, UI scale + safe-area helpers.
import Phaser from 'phaser';
import { COLORS, FONT } from '../game/constants.js';
import { isTouch } from '../game/platform.js';
import { AudioManager } from '../audio/AudioManager.js';

export const UI = {
    text: COLORS.uiText,          // bone white
    dim: COLORS.uiDim,
    accent: COLORS.uiAccent,      // torch orange
    danger: COLORS.uiDanger,
    good: COLORS.uiGood,
    textN: 0xe8e0cc,
    accentN: 0xf0a040,
    dangerN: 0xd04030,
    goodN: 0x7fc060,
    iron: 0x23211f,
    ironDark: 0x121112,
    woodTop: 0x3b2a1b,
    woodBot: 0x1e150e,
    border: COLORS.uiBorder,      // tarnished brass
    panel: COLORS.uiPanel,
    shadow: '#000000'
};

export const FONT_TITLE = 'Georgia, "Palatino Linotype", "Book Antiqua", "Times New Roman", serif';
export const FONT_BODY = FONT;

/**
 * UI scale factor. 1 on desktop; on touch devices it grows so text stays readable after
 * Scale.EXPAND shrinks the (≥1440×900) virtual canvas onto a small phone screen.
 */
export function uiK(scene) {
    if (!isTouch) return 1;
    const ds = scene.scale.displayScale.x || 1; // virtual px per CSS px
    return Phaser.Math.Clamp(0.72 * ds, 1, 2.1);
}

let _cssInsets = null;
function cssInsets() {
    if (_cssInsets) return _cssInsets;
    _cssInsets = { left: 0, right: 0, top: 0, bottom: 0 };
    try {
        const d = document.createElement('div');
        d.style.cssText = 'position:fixed;left:0;top:0;visibility:hidden;pointer-events:none;' +
            'padding-left:env(safe-area-inset-left);padding-right:env(safe-area-inset-right);' +
            'padding-top:env(safe-area-inset-top);padding-bottom:env(safe-area-inset-bottom);';
        document.body.appendChild(d);
        const cs = getComputedStyle(d);
        _cssInsets = {
            left: parseFloat(cs.paddingLeft) || 0, right: parseFloat(cs.paddingRight) || 0,
            top: parseFloat(cs.paddingTop) || 0, bottom: parseFloat(cs.paddingBottom) || 0
        };
        d.remove();
    } catch (e) { /* ignore */ }
    return _cssInsets;
}
// Re-measure on rotation (insets swap sides).
if (typeof window !== 'undefined') window.addEventListener('resize', () => { _cssInsets = null; });

/** Screen-edge margins in virtual px. On touch: ≥ 60 px left/right and ≥ the device safe-area. */
export function safeInsets(scene) {
    const ds = scene.scale.displayScale.x || 1;
    const c = cssInsets();
    const base = isTouch ? 60 : 24;
    return {
        left: Math.max(base, c.left * ds + 16),
        right: Math.max(base, c.right * ds + 16),
        top: Math.max(isTouch ? 24 : 20, c.top * ds + 8),
        bottom: Math.max(isTouch ? 24 : 20, c.bottom * ds + 8)
    };
}

/** Create a styled Text. opts: size, color, font, bold, italic, stroke, strokeW, shadow, align, spacing, origin */
export function makeText(scene, x, y, str, opts = {}) {
    const size = Math.round(opts.size || 28);
    const style = {
        fontFamily: opts.font || FONT_BODY,
        fontSize: `${size}px`,
        fontStyle: [opts.italic ? 'italic' : '', opts.bold === false ? '' : 'bold'].join(' ').trim() || 'normal',
        color: opts.color || UI.text,
        align: opts.align || 'center',
        stroke: opts.stroke || '#0a0807',
        strokeThickness: opts.strokeW ?? Math.max(2, Math.round(size / 9))
    };
    // Large blurred shadows (glows) need canvas padding or they get clipped into a visible box.
    const blur = opts.shadow && opts.shadow.blur;
    if (blur && blur > 10) { const pd = Math.ceil(blur * 1.3); style.padding = { left: pd, right: pd, top: pd, bottom: pd }; }
    if (opts.wrap) style.wordWrap = { width: opts.wrap, useAdvancedWrap: true };
    const t = scene.add.text(x, y, str, style);
    if (opts.shadow !== false) {
        const sh = opts.shadow || {};
        t.setShadow(sh.x ?? 0, sh.y ?? Math.max(2, size / 14), sh.color || 'rgba(0,0,0,0.85)', sh.blur ?? Math.max(4, size / 6), true, true);
    }
    if (opts.spacing) t.setLetterSpacing(opts.spacing);
    const o = opts.origin ?? 0.5;
    if (Array.isArray(o)) t.setOrigin(o[0], o[1]); else t.setOrigin(o);
    return t;
}

/** Shrink a Text's font (and letter spacing) until it fits maxW. */
export function fitText(t, maxW, minSize = 12) {
    const size0 = parseFloat(t.style.fontSize);
    const sp0 = t.letterSpacing || 0;
    let size = size0, guard = 0;
    while (t.width > maxW && size > minSize && guard++ < 40) {
        size = Math.max(minSize, Math.floor(size * 0.94));
        t.setFontSize(size);
        if (sp0) t.setLetterSpacing(Math.round(sp0 * size / size0));
    }
    return t;
}

export function fmtTime(sec) {
    sec = Math.max(0, Math.floor(sec || 0));
    const m = Math.floor(sec / 60), s = sec % 60;
    return `${m}:${s < 10 ? '0' : ''}${s}`;
}

export function sfx(key, opts) {
    try { AudioManager.sfx(key, opts); } catch (e) { /* audio optional */ }
}

/**
 * Generic "rebuild on resize" helper: calls build() after resize settles. Returns a cleanup fn
 * which the scene should call on shutdown (it is also auto-registered on shutdown).
 */
export function onResize(scene, fn, delay = 60) {
    let timer = null;
    const handler = () => {
        if (timer) timer.remove(false);
        timer = scene.time.delayedCall(delay, () => { timer = null; fn(); });
    };
    scene.scale.on('resize', handler);
    const off = () => scene.scale.off('resize', handler);
    scene.events.once('shutdown', off);
    scene.events.once('destroy', off);
    return off;
}
