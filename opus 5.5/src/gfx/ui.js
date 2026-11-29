// Folk-horror dark wood + iron UI textures.
import { makeCanvas, makeRng, draw, circle, ellipse, roundRect, shade, grain, limb } from './util.js';

const IRON = '#3b3c42', IRON_L = '#7a7c86', IRON_D = '#1c1c20', WOOD = '#3a2818', WOOD_L = '#5a4028', AMBER = '#f0a040';

function woodGrain(ctx, x, y, w, h, rng, base = WOOD, horizontal = true) {
    ctx.fillStyle = base; ctx.fillRect(x, y, w, h);
    const lines = horizontal ? h / 2.2 : w / 2.2;
    for (let i = 0; i < lines; i++) {
        ctx.strokeStyle = rng.chance(0.5) ? shade(base, rng.float(0.05, 0.2), 0.6) : shade(base, -rng.float(0.15, 0.4), 0.6);
        ctx.lineWidth = rng.float(0.6, 1.4);
        ctx.beginPath();
        if (horizontal) {
            const yy = y + rng.float(0, h), amp = rng.float(0.3, 1.5), ph = rng.float(0, 6);
            ctx.moveTo(x, yy);
            for (let s = 0; s <= w; s += 8) ctx.lineTo(x + s, yy + Math.sin(s * 0.03 + ph) * amp);
        } else {
            const xx = x + rng.float(0, w), amp = rng.float(0.3, 1.5), ph = rng.float(0, 6);
            ctx.moveTo(xx, y);
            for (let s = 0; s <= h; s += 8) ctx.lineTo(xx + Math.sin(s * 0.03 + ph) * amp, y + s);
        }
        ctx.stroke();
    }
    // knots
    for (let i = 0; i < Math.max(1, (w * h) / 9000); i++) {
        const kx = x + rng.float(8, w - 8), ky = y + rng.float(4, h - 4);
        ellipse(ctx, kx, ky, rng.float(2, 4), rng.float(1, 2), shade(base, -0.45, 0.7));
    }
}

function rivet(ctx, x, y, r = 3) {
    circle(ctx, x + 0.6, y + 0.8, r, 'rgba(0,0,0,0.6)');
    const g = ctx.createRadialGradient(x - r * 0.4, y - r * 0.4, 0, x, y, r);
    g.addColorStop(0, '#b8bac4'); g.addColorStop(0.5, IRON_L); g.addColorStop(1, IRON_D);
    circle(ctx, x, y, r, g);
}

// ui_panel 96×96: 9-slice friendly — keep corners inside 24 px (use NineSlice with 24 px insets).
export function drawPanel() {
    const rng = makeRng(2001);
    const c = draw(96, 96, (ctx) => {
        roundRect(ctx, 0, 0, 96, 96, 10); ctx.fillStyle = IRON_D; ctx.fill();
        roundRect(ctx, 2, 2, 92, 92, 9); ctx.fillStyle = IRON; ctx.fill();
        ctx.save(); roundRect(ctx, 7, 7, 82, 82, 5); ctx.clip();
        woodGrain(ctx, 7, 7, 82, 82, rng, '#1f1812');
        ctx.fillStyle = 'rgba(10,8,14,0.35)'; ctx.fillRect(7, 7, 82, 82);
        // inner bevel shadow
        const g = ctx.createLinearGradient(0, 7, 0, 20); g.addColorStop(0, 'rgba(0,0,0,0.5)'); g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g; ctx.fillRect(7, 7, 82, 13);
        ctx.restore();
        // iron rim highlight
        ctx.strokeStyle = 'rgba(160,162,172,0.45)'; ctx.lineWidth = 1;
        roundRect(ctx, 2.5, 2.5, 91, 91, 9); ctx.stroke();
        ctx.strokeStyle = 'rgba(107,90,58,0.9)'; roundRect(ctx, 6.5, 6.5, 83, 83, 5); ctx.stroke();
        for (const [x, y] of [[11, 11], [85, 11], [11, 85], [85, 85]]) rivet(ctx, x, y, 2.6);
    });
    return c;
}

export function drawButton(hover) {
    const rng = makeRng(2002); // same grain for both states
    const W = 320, H = 80;
    const c = draw(W, H, (ctx) => {
        roundRect(ctx, 0, 0, W, H, 12); ctx.fillStyle = IRON_D; ctx.fill();
        ctx.save(); roundRect(ctx, 3, 3, W - 6, H - 6, 10); ctx.clip();
        // two planks
        woodGrain(ctx, 3, 3, W - 6, (H - 6) / 2, rng, hover ? '#5a3e24' : '#432e1c');
        woodGrain(ctx, 3, 3 + (H - 6) / 2, W - 6, (H - 6) / 2, rng, hover ? '#533820' : '#3c2918');
        ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fillRect(3, H / 2 - 0.5, W - 6, 1.5);
        // top light / bottom shade
        const g = ctx.createLinearGradient(0, 3, 0, H - 3);
        g.addColorStop(0, 'rgba(255,230,190,0.16)'); g.addColorStop(0.5, 'rgba(255,230,190,0)'); g.addColorStop(1, 'rgba(0,0,0,0.35)');
        ctx.fillStyle = g; ctx.fillRect(3, 3, W - 6, H - 6);
        // iron straps at both ends
        for (const x of [16, W - 34]) {
            ctx.fillStyle = IRON; ctx.fillRect(x, 3, 18, H - 6);
            ctx.fillStyle = 'rgba(160,162,172,0.4)'; ctx.fillRect(x, 3, 2, H - 6);
            ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fillRect(x + 16, 3, 2, H - 6);
            rivet(ctx, x + 9, 16, 3); rivet(ctx, x + 9, H - 16, 3);
        }
        ctx.restore();
        ctx.lineWidth = 2;
        ctx.strokeStyle = hover ? AMBER : 'rgba(107,90,58,0.95)';
        roundRect(ctx, 4, 4, W - 8, H - 8, 9); ctx.stroke();
        if (hover) {
            ctx.strokeStyle = 'rgba(240,160,64,0.35)'; ctx.lineWidth = 4;
            roundRect(ctx, 7, 7, W - 14, H - 14, 7); ctx.stroke();
        }
    });
    return c;
}

export function drawSliderTrack() {
    return draw(400, 16, (ctx) => {
        roundRect(ctx, 0, 0, 400, 16, 8); ctx.fillStyle = IRON_D; ctx.fill();
        roundRect(ctx, 2, 2, 396, 12, 6); ctx.fillStyle = '#101014'; ctx.fill();
        const g = ctx.createLinearGradient(0, 2, 0, 14); g.addColorStop(0, 'rgba(0,0,0,0.6)'); g.addColorStop(1, 'rgba(90,90,100,0.25)');
        roundRect(ctx, 2, 2, 396, 12, 6); ctx.fillStyle = g; ctx.fill();
        for (let x = 40; x < 400; x += 40) { ctx.fillStyle = 'rgba(150,140,120,0.35)'; ctx.fillRect(x, 5, 1, 6); }
    });
}

export function drawSliderKnob() {
    return draw(36, 36, (ctx) => {
        circle(ctx, 18.5, 19.5, 16, 'rgba(0,0,0,0.55)');
        const g = ctx.createRadialGradient(13, 12, 1, 18, 18, 16);
        g.addColorStop(0, '#b0b2bc'); g.addColorStop(0.5, '#5a5c66'); g.addColorStop(1, '#202026');
        circle(ctx, 18, 18, 15, g);
        circle(ctx, 18, 18, 8, '#2a1c10');
        const a = ctx.createRadialGradient(16, 16, 0, 18, 18, 7);
        a.addColorStop(0, '#ffd890'); a.addColorStop(1, '#c06a18');
        circle(ctx, 18, 18, 6.5, a);
    });
}

export function drawJoystickBase() {
    return draw(200, 200, (ctx) => {
        const g = ctx.createRadialGradient(100, 100, 40, 100, 100, 98);
        g.addColorStop(0, 'rgba(20,22,31,0.25)'); g.addColorStop(0.85, 'rgba(20,22,31,0.45)'); g.addColorStop(1, 'rgba(20,22,31,0)');
        circle(ctx, 100, 100, 98, g);
        ctx.strokeStyle = 'rgba(232,224,204,0.5)'; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(100, 100, 88, 0, Math.PI * 2); ctx.stroke();
        ctx.strokeStyle = 'rgba(107,90,58,0.7)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(100, 100, 82, 0, Math.PI * 2); ctx.stroke();
        // direction ticks
        ctx.fillStyle = 'rgba(232,224,204,0.45)';
        for (let i = 0; i < 4; i++) {
            ctx.save(); ctx.translate(100, 100); ctx.rotate(i * Math.PI / 2);
            ctx.beginPath(); ctx.moveTo(74, 0); ctx.lineTo(64, -7); ctx.lineTo(64, 7); ctx.closePath(); ctx.fill(); ctx.restore();
        }
    });
}

export function drawJoystickKnob() {
    return draw(96, 96, (ctx) => {
        circle(ctx, 49, 51, 42, 'rgba(0,0,0,0.35)');
        const g = ctx.createRadialGradient(38, 36, 4, 48, 48, 42);
        g.addColorStop(0, 'rgba(150,152,164,0.85)'); g.addColorStop(0.6, 'rgba(70,72,82,0.85)'); g.addColorStop(1, 'rgba(30,30,36,0.9)');
        circle(ctx, 48, 48, 41, g);
        ctx.strokeStyle = 'rgba(240,160,64,0.75)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(48, 48, 39, 0, Math.PI * 2); ctx.stroke();
        circle(ctx, 48, 48, 14, 'rgba(232,224,204,0.25)');
    });
}

// Round iron button (HUD draws the weapon icon on top).
function roundButton(size, fn) {
    return draw(size, size, (ctx) => {
        const m = size / 2, R = m - 3;
        circle(ctx, m + 1, m + 2, R, 'rgba(0,0,0,0.5)');
        circle(ctx, m, m, R, IRON_D);
        const g = ctx.createRadialGradient(m - R * 0.4, m - R * 0.4, 2, m, m, R);
        g.addColorStop(0, 'rgba(110,112,124,0.92)'); g.addColorStop(1, 'rgba(36,36,44,0.92)');
        circle(ctx, m, m, R - 3, g);
        circle(ctx, m, m, R - 9, 'rgba(26,18,12,0.85)');
        ctx.strokeStyle = 'rgba(107,90,58,0.95)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(m, m, R - 9, 0, Math.PI * 2); ctx.stroke();
        for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3 + 0.3; rivet(ctx, m + Math.cos(a) * (R - 5), m + Math.sin(a) * (R - 5), 2); }
        if (fn) fn(ctx, m);
    });
}
export const drawBtnWeapon = () => roundButton(110);
export const drawBtnPause = () => roundButton(72, (ctx, m) => {
    ctx.fillStyle = '#e8e0cc'; roundRect(ctx, m - 10, m - 12, 7, 24, 2); ctx.fill(); roundRect(ctx, m + 3, m - 12, 7, 24, 2); ctx.fill();
});

// ---------------- icons ----------------
export function drawIcons() {
    const o = {};
    o.icon_heart = draw(32, 32, (ctx) => {
        const p = () => { ctx.beginPath(); ctx.moveTo(16, 28); ctx.bezierCurveTo(2, 19, 2, 6, 10, 6); ctx.bezierCurveTo(13, 6, 15, 8, 16, 11); ctx.bezierCurveTo(17, 8, 19, 6, 22, 6); ctx.bezierCurveTo(30, 6, 30, 19, 16, 28); ctx.closePath(); };
        ctx.save(); ctx.translate(0.8, 1); p(); ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fill(); ctx.restore();
        p(); ctx.fillStyle = '#c8302a'; ctx.fill();
        ctx.strokeStyle = '#4a0e0c'; ctx.lineWidth = 1.5; ctx.stroke();
        ellipse(ctx, 10.5, 11, 3, 2, 'rgba(255,200,190,0.7)', -0.5);
    });
    o.icon_skull = draw(32, 32, (ctx) => {
        ellipse(ctx, 16.6, 14.8, 11, 10, 'rgba(0,0,0,0.55)');
        ellipse(ctx, 16, 14, 11, 10, '#e8e0cc');
        ctx.fillStyle = '#e8e0cc'; roundRect(ctx, 10, 18, 12, 9, 2); ctx.fill();
        ellipse(ctx, 12, 14, 3, 3.4, '#1a1612'); ellipse(ctx, 20, 14, 3, 3.4, '#1a1612');
        ctx.fillStyle = '#1a1612'; ctx.beginPath(); ctx.moveTo(16, 17); ctx.lineTo(14.5, 20.5); ctx.lineTo(17.5, 20.5); ctx.closePath(); ctx.fill();
        for (let i = 0; i < 3; i++) ctx.fillRect(12.5 + i * 3, 23, 1, 4);
        ctx.strokeStyle = '#5a5244'; ctx.lineWidth = 1; roundRect(ctx, 10, 18, 12, 9, 2); ctx.stroke();
    });
    o.icon_sun = draw(48, 48, (ctx) => {
        const g = ctx.createRadialGradient(24, 24, 2, 24, 24, 23);
        g.addColorStop(0, 'rgba(255,220,130,0.5)'); g.addColorStop(1, 'rgba(255,180,80,0)');
        circle(ctx, 24, 24, 23, g);
        ctx.fillStyle = '#f6b84a';
        for (let i = 0; i < 12; i++) { ctx.save(); ctx.translate(24, 24); ctx.rotate(i * Math.PI / 6); ctx.beginPath(); ctx.moveTo(13, -2.5); ctx.lineTo(20, 0); ctx.lineTo(13, 2.5); ctx.closePath(); ctx.fill(); ctx.restore(); }
        const s = ctx.createRadialGradient(21, 21, 1, 24, 24, 11);
        s.addColorStop(0, '#fff2b8'); s.addColorStop(1, '#f0a040');
        circle(ctx, 24, 24, 10.5, s);
    });
    o.icon_moon = draw(48, 48, (ctx) => {
        const g = ctx.createRadialGradient(24, 24, 6, 24, 24, 23);
        g.addColorStop(0, 'rgba(180,200,255,0.35)'); g.addColorStop(1, 'rgba(180,200,255,0)');
        circle(ctx, 24, 24, 23, g);
        const m = draw(48, 48, (mc) => {
            circle(mc, 24, 24, 14, '#dfe4ee');
            circle(mc, 19, 20, 3, 'rgba(150,160,180,0.6)'); circle(mc, 27, 29, 2.2, 'rgba(150,160,180,0.6)'); circle(mc, 28, 17, 1.6, 'rgba(150,160,180,0.6)');
            mc.globalCompositeOperation = 'destination-out';
            circle(mc, 32, 19, 12, '#000');
        });
        ctx.drawImage(m, 0, 0);
    });
    o.crosshair = draw(48, 48, (ctx) => {
        const ring = (col, w) => {
            ctx.strokeStyle = col; ctx.lineWidth = w;
            ctx.beginPath(); ctx.arc(24, 24, 13, 0, Math.PI * 2); ctx.stroke();
            for (let i = 0; i < 4; i++) {
                ctx.save(); ctx.translate(24, 24); ctx.rotate(i * Math.PI / 2);
                ctx.beginPath(); ctx.moveTo(8, 0); ctx.lineTo(21, 0); ctx.stroke(); ctx.restore();
            }
        };
        ring('rgba(0,0,0,0.75)', 4.5); ring('#f2e6c8', 2);
        circle(ctx, 24, 24, 2.2, 'rgba(0,0,0,0.8)'); circle(ctx, 24, 24, 1.4, AMBER);
    });
    return o;
}

// HUD shovel icon 48×48 (diagonal). icon_handgun / icon_shotgun / icon_flashlight come from props.drawPickups.
export function drawShovelIcon(shovel) {
    return draw(48, 48, (ctx) => {
        ctx.translate(24, 24); ctx.rotate(-Math.PI / 4); ctx.scale(0.85, 1.3);
        ctx.drawImage(shovel, -shovel.width / 2, -shovel.height / 2);
    });
}
