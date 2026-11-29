// Iron-and-wood panels (folk-horror style). Canvas-drawn per size and cached as textures.
// If ART provides `ui_panel` / `ui_button` / `ui_button_hover`, those are used as 9-slices instead
// (except for the translucent HUD variant, which is always drawn here).
import { canvas, roundRect, rng } from './uiTextures.js';

const ART = { panel: 'ui_panel', button: 'ui_button', button_hover: 'ui_button_hover' };
const ART_INSET = { panel: [24, 24, 24, 24], button: [40, 40, 20, 20], button_hover: [40, 40, 20, 20] }; // l r t b

function rivet(g, x, y, r) {
    const gr = g.createRadialGradient(x - r * 0.3, y - r * 0.3, 0, x, y, r);
    gr.addColorStop(0, '#c9b48a'); gr.addColorStop(0.5, '#6b5a3a'); gr.addColorStop(1, '#2a2218');
    g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
}

function grain(g, x, y, w, h, seed, alpha) {
    const r = rng(seed);
    g.save(); roundRect(g, x, y, w, h, 6); g.clip();
    for (let i = 0; i < h / 5; i++) {
        const yy = y + r() * h;
        g.strokeStyle = `rgba(0,0,0,${alpha * (0.4 + r() * 0.6)})`;
        g.lineWidth = 1 + r() * 1.5;
        g.beginPath(); g.moveTo(x, yy);
        const amp = 1 + r() * 3, f = 0.005 + r() * 0.02, ph = r() * 6;
        for (let xx = 0; xx <= w; xx += 16) g.lineTo(x + xx, yy + Math.sin(xx * f + ph) * amp);
        g.stroke();
    }
    g.restore();
}

function drawPanel(w, h, variant) {
    const pad = 10; // room for drop shadow
    const [c, g] = canvas(w + pad * 2, h + pad * 2);
    const x = pad, y = pad;
    const R = Math.min(18, h / 4);
    if (variant === 'hud' || variant === 'hud_hi') {
        roundRect(g, x, y, w, h, R);
        g.fillStyle = 'rgba(10,10,14,0.62)'; g.fill();
        g.lineWidth = 2; g.strokeStyle = variant === 'hud_hi' ? 'rgba(240,160,64,0.95)' : 'rgba(150,126,84,0.75)'; g.stroke();
        roundRect(g, x + 4, y + 4, w - 8, h - 8, Math.max(2, R - 4));
        g.lineWidth = 1; g.strokeStyle = 'rgba(0,0,0,0.6)'; g.stroke();
        return c;
    }
    const isBtn = variant.startsWith('button');
    const hover = variant === 'button_hover';
    const down = variant === 'button_down';
    // shadow
    roundRect(g, x + 2, y + 5, w, h, R); g.fillStyle = 'rgba(0,0,0,0.55)'; g.fill();
    // iron frame
    roundRect(g, x, y, w, h, R);
    let gr = g.createLinearGradient(0, y, 0, y + h);
    gr.addColorStop(0, '#3a3632'); gr.addColorStop(0.5, '#1f1c1a'); gr.addColorStop(1, '#141210');
    g.fillStyle = gr; g.fill();
    // inner surface
    const b = isBtn ? 6 : 9;
    const ix = x + b, iy = y + b, iw = w - b * 2, ih = h - b * 2;
    roundRect(g, ix, iy, iw, ih, Math.max(3, R - b));
    gr = g.createLinearGradient(0, iy, 0, iy + ih);
    if (isBtn) {
        const top = hover ? '#6a4524' : down ? '#2c1d10' : '#4a311b';
        const bot = hover ? '#3a240f' : down ? '#1c120a' : '#26180d';
        gr.addColorStop(0, top); gr.addColorStop(1, bot);
    } else {
        gr.addColorStop(0, 'rgba(26,24,30,0.97)'); gr.addColorStop(1, 'rgba(12,11,15,0.97)');
    }
    g.fillStyle = gr; g.fill();
    grain(g, ix, iy, iw, ih, w * 31 + h, isBtn ? 0.22 : 0.12);
    // top highlight
    g.save(); roundRect(g, ix, iy, iw, ih, Math.max(3, R - b)); g.clip();
    gr = g.createLinearGradient(0, iy, 0, iy + ih * 0.5);
    gr.addColorStop(0, hover ? 'rgba(255,200,120,0.22)' : 'rgba(255,240,210,0.08)'); gr.addColorStop(1, 'rgba(255,240,210,0)');
    g.fillStyle = gr; g.fillRect(ix, iy, iw, ih * 0.5);
    if (hover) { // inner torch glow
        g.shadowColor = 'rgba(240,160,64,0.9)'; g.shadowBlur = 18;
        g.strokeStyle = 'rgba(240,160,64,0.6)'; g.lineWidth = 3; roundRect(g, ix + 1, iy + 1, iw - 2, ih - 2, Math.max(3, R - b)); g.stroke();
    }
    g.restore();
    // brass edge lines
    roundRect(g, ix, iy, iw, ih, Math.max(3, R - b));
    g.lineWidth = 2; g.strokeStyle = hover ? '#f0a040' : '#6b5a3a'; g.stroke();
    roundRect(g, x + 1, y + 1, w - 2, h - 2, R);
    g.lineWidth = 1.5; g.strokeStyle = 'rgba(0,0,0,0.9)'; g.stroke();
    // rivets
    const rr = isBtn ? 3.2 : 4.5, ro = b / 2 + (isBtn ? 0.5 : 1);
    const pts = [[x + ro + R * 0.35, y + ro + R * 0.35], [x + w - ro - R * 0.35, y + ro + R * 0.35], [x + ro + R * 0.35, y + h - ro - R * 0.35], [x + w - ro - R * 0.35, y + h - ro - R * 0.35]];
    if (!isBtn && w > 300) pts.push([x + w / 2, y + ro], [x + w / 2, y + h - ro]);
    for (const [px, py] of pts) rivet(g, px, py, rr);
    return c;
}

/** Texture key for a panel of the given size/variant (cached). */
export function panelTexture(scene, w, h, variant = 'panel') {
    w = Math.round(w); h = Math.round(h);
    const key = `uifb_pnl_${variant}_${w}x${h}`;
    if (!scene.textures.exists(key)) scene.textures.addCanvas(key, drawPanel(w, h, variant));
    return key;
}

/**
 * Add a panel image centred at (x,y) of size w×h. variant: 'panel' | 'button' | 'button_hover' | 'button_down' | 'hud' | 'hud_hi'.
 * Returns a Phaser Image (or NineSlice when ART supplied the texture). Use setPanelVariant to swap.
 */
export function addPanel(scene, x, y, w, h, variant = 'panel') {
    const artKey = ART[variant];
    if (artKey && scene.textures.exists(artKey)) {
        const [l, r, t, b] = ART_INSET[variant];
        const ns = scene.add.nineslice(x, y, artKey, undefined, w, h, l, r, t, b);
        ns.__panel = { w, h, variant, art: true };
        return ns;
    }
    const img = scene.add.image(x, y, panelTexture(scene, w, h, variant));
    img.__panel = { w, h, variant, art: false };
    return img;
}

export function setPanelVariant(scene, obj, variant) {
    const p = obj.__panel;
    if (!p || p.variant === variant) return;
    p.variant = variant;
    if (p.art) {
        const k = ART[variant] || ART.button;
        if (scene.textures.exists(k)) obj.setTexture(k);
        if (variant === 'button_down') obj.setTint(0xb0a090); else obj.clearTint();
    } else {
        obj.setTexture(panelTexture(scene, p.w, p.h, variant));
    }
}
