// Characters, viewed from directly above, facing +X at rotation 0. Sprite centre = body centre.
import { makeCanvas, makeRng, draw, dome, ellipse, circle, limb, blobPath, shade, outlined, grain } from './util.js';

const OUTLINE = '#120f0c';

// ---------------- player ----------------
// Hands meet at (+16, 0) from centre (texture x≈48, y≈32): attach held weapons there.
export function drawPlayer() {
    const c = draw(64, 64, (ctx) => {
        const cx = 30, cy = 32;
        const coat = '#a9532e', coatDark = '#7a3a20', skin = '#e0b48c';
        // backpack / bedroll behind
        ctx.save(); ctx.translate(cx - 12, cy); ctx.rotate(0);
        dome(ctx, 0, 0, 5, 9, '#6b5a3c', { light: 0.2, dark: -0.4 });
        ctx.fillStyle = '#4a3c28'; ctx.fillRect(-1, -9, 2, 18);
        ctx.restore();
        // arms (sleeves) reaching forward to hands
        limb(ctx, cx + 1, cy - 13, cx + 14, cy - 5, 7, coatDark);
        limb(ctx, cx + 1, cy + 13, cx + 14, cy + 5, 7, coatDark);
        limb(ctx, cx + 1, cy - 13, cx + 13, cy - 5.5, 5, coat);
        limb(ctx, cx + 1, cy + 13, cx + 13, cy + 5.5, 5, coat);
        // body / coat
        dome(ctx, cx, cy, 11, 16, coat, { light: 0.22, dark: -0.38, lx: 0.1, ly: -0.2 });
        // coat seam + belt across shoulders
        ctx.strokeStyle = shade(coat, -0.35); ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(cx - 9, cy); ctx.lineTo(cx - 3, cy); ctx.stroke();
        // scarf
        ctx.save(); ctx.beginPath(); ctx.ellipse(cx + 1, cy, 7.5, 10, 0, 0, Math.PI * 2);
        ctx.fillStyle = '#d9a63a'; ctx.fill(); ctx.restore();
        ellipse(ctx, cx - 2, cy + 7, 4, 2.2, '#c08f2c', 0.5); // scarf tail
        // hands
        dome(ctx, cx + 16, cy - 4, 3.4, 3.4, skin, { light: 0.25, dark: -0.3 });
        dome(ctx, cx + 16, cy + 4, 3.4, 3.4, skin, { light: 0.25, dark: -0.3 });
        // hat: brim + crown + red band (seen from above)
        dome(ctx, cx, cy, 10, 10, '#5c4330', { light: 0.2, dark: -0.35 });
        ctx.strokeStyle = 'rgba(30,20,12,0.55)'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(cx, cy, 9.5, 0, Math.PI * 2); ctx.stroke();
        circle(ctx, cx, cy, 6.4, '#2e2018'); // hat band
        dome(ctx, cx, cy, 5.4, 5.4, '#6e523b', { light: 0.3, dark: -0.25, lx: -0.2, ly: -0.3 });
        ctx.strokeStyle = 'rgba(40,28,18,0.55)'; ctx.beginPath(); ctx.moveTo(cx - 3, cy); ctx.lineTo(cx + 3.5, cy); ctx.stroke(); // crown pinch
        // small feather tucked in the band, pointing back
        ctx.save(); ctx.translate(cx - 5, cy - 5); ctx.rotate(-2.5);
        ellipse(ctx, 2.5, 0, 4.5, 1.5, '#c0392b'); ellipse(ctx, 1.5, -0.3, 2.5, 0.6, '#e8705a'); ctx.restore();
    });
    grain(c.getContext('2d'), 0, 0, 64, 64, makeRng(5), 8);
    return outlined(c, OUTLINE, 1.6);
}

// ---------------- zombie ----------------
function zombieFrame(f, opts = {}) {
    const S = opts.size || 64;
    const sc = S / 64;
    const rng = makeRng(311 + f);
    const c = draw(S, S, (ctx) => {
        ctx.scale(sc, sc);
        const cx = 29, cy = 32;
        const skin = opts.skin || '#8c9c6a', shirt = opts.shirt || '#56606a', rag = shade(shirt, -0.3);
        const sway = f ? 0.09 : -0.09;
        ctx.translate(cx, cy); ctx.rotate(sway); ctx.translate(-cx, -cy);
        // arms outstretched forward (one further than the other, alternates)
        const reachA = f ? 24 : 27, reachB = f ? 27 : 23;
        const arm = (side, reach) => {
            const sy = cy + side * 12;
            const hx = cx + reach, hy = cy + side * (8 + (f ? 1 : -1) * side);
            limb(ctx, cx + 1, sy, hx, hy, 6.5, shade(skin, -0.35));
            limb(ctx, cx + 1, sy, hx, hy, 4.6, skin);
            // torn sleeve on upper arm
            limb(ctx, cx + 1, sy, cx + 8, sy - side * 1.5, 7, rag);
            limb(ctx, cx + 1, sy, cx + 7, sy - side * 1.5, 5.5, shirt);
            // hand + clawed fingers
            dome(ctx, hx, hy, 3.6, 3.2, skin, { light: 0.15, dark: -0.3 });
            ctx.strokeStyle = shade(skin, -0.45); ctx.lineWidth = 1.2; ctx.lineCap = 'round';
            for (let k = -1; k <= 1; k++) { ctx.beginPath(); ctx.moveTo(hx + 2, hy + k * 1.6); ctx.lineTo(hx + 5.5, hy + k * 2); ctx.stroke(); }
        };
        arm(-1, reachA); arm(1, reachB);
        // ragged torso
        blobPath(ctx, cx, cy, 10.5, 15.5, rng, 0.12, 18);
        ctx.fillStyle = rag; ctx.fill();
        ctx.save(); ctx.clip();
        dome(ctx, cx, cy, 10, 15, shirt, { light: 0.15, dark: -0.35 });
        // tears showing skin
        for (let i = 0; i < 3; i++) {
            blobPath(ctx, cx - 6 + rng.float(0, 6), cy + rng.float(-11, 11), 2.6, 1.6, rng, 0.4, 8, rng.float(0, 3));
            ctx.fillStyle = shade(skin, -0.25); ctx.fill();
        }
        // dried blood stain
        blobPath(ctx, cx + 3, cy + 5, 4, 3, rng, 0.4, 9);
        ctx.fillStyle = 'rgba(90,25,20,0.65)'; ctx.fill();
        ctx.restore();
        // shoulders hunched
        ellipse(ctx, cx + 1, cy - 11, 4, 4, shade(shirt, -0.1));
        ellipse(ctx, cx + 1, cy + 11, 4, 4, shade(shirt, -0.1));
        // head, tilted slightly
        const hy = cy + (f ? 1.2 : -1.2);
        dome(ctx, cx + 4, hy, 7.6, 7.2, skin, { light: 0.18, dark: -0.35 });
        // patchy hair
        ctx.fillStyle = '#2e3224';
        for (let i = 0; i < 6; i++) { const a = rng.float(1.8, 4.4); ctx.fillRect(cx + 4 + Math.cos(a) * 5 - 1, hy + Math.sin(a) * 5 - 1, 2, 2); }
        // brow / wound
        ellipse(ctx, cx + 7, hy - 2.5, 1.8, 1.3, 'rgba(80,20,18,0.8)');
        ctx.fillStyle = '#d8e070'; ctx.fillRect(cx + 9.5, hy - 2.4, 1.5, 1.4); ctx.fillRect(cx + 9.5, hy + 1.2, 1.5, 1.4); // glinting eyes
    });
    grain(c.getContext('2d'), 0, 0, S, S, makeRng(17 + f), 10);
    return outlined(c, OUTLINE, 1.6 * Math.max(1, sc * 0.9));
}
export const drawZombieFrames = () => [zombieFrame(0), zombieFrame(1)];

// ---------------- skeleton ----------------
function skeletonFrame(f) {
    const rng = makeRng(421 + f);
    const c = draw(64, 64, (ctx) => {
        const cx = 28, cy = 32;
        const bone = '#e6dfc8', boneDark = '#a59d86', gap = '#2a2620';
        const sway = f ? 0.07 : -0.07;
        ctx.translate(cx, cy); ctx.rotate(sway); ctx.translate(-cx, -cy);
        // tattered dark cloth remnants (gives a readable mass)
        blobPath(ctx, cx - 4, cy, 7, 13, rng, 0.3, 12);
        ctx.fillStyle = 'rgba(58,52,62,0.85)'; ctx.fill();
        // arms: humerus + forearm with joints
        const arm = (side, reach) => {
            const sx = cx + 3, sy = cy + side * 12.5;
            const ex = cx + 11, ey = cy + side * 13;
            const hx = cx + reach, hy = cy + side * 8;
            limb(ctx, sx, sy, ex, ey, 3.6, boneDark); limb(ctx, sx, sy, ex, ey, 2.2, bone);
            limb(ctx, ex, ey, hx, hy, 3.4, boneDark); limb(ctx, ex, ey, hx, hy, 2, bone);
            circle(ctx, ex, ey, 2.1, bone);
            ctx.strokeStyle = bone; ctx.lineWidth = 1.1; ctx.lineCap = 'round';
            for (let k = -1; k <= 1; k++) { ctx.beginPath(); ctx.moveTo(hx, hy); ctx.lineTo(hx + 4.5, hy + k * 2.2); ctx.stroke(); }
            circle(ctx, hx, hy, 1.9, bone);
        };
        arm(-1, f ? 23 : 26); arm(1, f ? 26 : 23);
        // ribcage: dark interior + rib arcs
        ellipse(ctx, cx - 3, cy, 8.5, 11.5, gap);
        ctx.lineCap = 'round';
        for (let i = 0; i < 5; i++) {
            const x = cx - 10 + i * 3.6;
            const span = 10.5 - Math.abs(i - 2.2) * 1.3;
            ctx.strokeStyle = boneDark; ctx.lineWidth = 2.6;
            ctx.beginPath(); ctx.moveTo(x, cy - span); ctx.quadraticCurveTo(x + 3.5, cy, x, cy + span); ctx.stroke();
            ctx.strokeStyle = bone; ctx.lineWidth = 1.5;
            ctx.beginPath(); ctx.moveTo(x, cy - span); ctx.quadraticCurveTo(x + 3.5, cy, x, cy + span); ctx.stroke();
        }
        // spine
        ctx.strokeStyle = boneDark; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(cx - 14, cy); ctx.lineTo(cx + 4, cy); ctx.stroke();
        for (let i = 0; i < 7; i++) circle(ctx, cx - 14 + i * 3, cy, 1.4, bone);
        // pelvis hint at back
        ellipse(ctx, cx - 15, cy, 3, 6, boneDark); ellipse(ctx, cx - 15, cy, 2, 5, bone);
        // collarbone across shoulders
        ctx.strokeStyle = boneDark; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(cx + 3, cy - 13); ctx.quadraticCurveTo(cx + 6, cy, cx + 3, cy + 13); ctx.stroke();
        ctx.strokeStyle = bone; ctx.lineWidth = 1.8;
        ctx.beginPath(); ctx.moveTo(cx + 3, cy - 13); ctx.quadraticCurveTo(cx + 6, cy, cx + 3, cy + 13); ctx.stroke();
        // skull
        const sx = cx + 9, sy = cy + (f ? 0.8 : -0.8);
        dome(ctx, sx, sy, 7.6, 7, bone, { light: 0.35, dark: -0.3, lx: -0.3, ly: -0.2 });
        // eye sockets + nasal at the front edge
        ellipse(ctx, sx + 4, sy - 2.8, 1.9, 1.6, gap);
        ellipse(ctx, sx + 4, sy + 2.8, 1.9, 1.6, gap);
        ctx.fillStyle = '#ff6a3a'; ctx.fillRect(sx + 4, sy - 3.2, 1, 1); ctx.fillRect(sx + 4, sy + 2.4, 1, 1); // ember eyes
        ctx.fillStyle = gap; ctx.fillRect(sx + 6, sy - 0.6, 1.4, 1.2);
        // cranial crack
        ctx.strokeStyle = 'rgba(90,80,62,0.8)'; ctx.lineWidth = 0.8;
        ctx.beginPath(); ctx.moveTo(sx - 5, sy - 2); ctx.lineTo(sx - 2, sy - 1); ctx.lineTo(sx - 1, sy + 1.5); ctx.stroke();
    });
    grain(c.getContext('2d'), 0, 0, 64, 64, makeRng(23 + f), 8);
    return outlined(c, OUTLINE, 1.6);
}
export const drawSkeletonFrames = () => [skeletonFrame(0), skeletonFrame(1)];

// ---------------- brute ----------------
function bruteFrame(f) {
    const rng = makeRng(531 + f);
    const c = draw(80, 80, (ctx) => {
        const cx = 34, cy = 40;
        const skin = '#6f8250', skinD = '#4d5c36', cloth = '#5a4632';
        const sway = f ? 0.06 : -0.06;
        ctx.translate(cx, cy); ctx.rotate(sway); ctx.translate(-cx, -cy);
        // massive arms
        const arm = (side, reach) => {
            const sy = cy + side * 19;
            const hx = cx + reach, hy = cy + side * 15;
            limb(ctx, cx + 2, sy, hx, hy, 13, skinD);
            limb(ctx, cx + 2, sy, hx, hy, 10, skin);
            // stitched scar
            ctx.strokeStyle = '#2d2a20'; ctx.lineWidth = 1;
            const mx = (cx + 2 + hx) / 2, my = (sy + hy) / 2;
            ctx.beginPath(); ctx.moveTo(mx - 4, my); ctx.lineTo(mx + 4, my); ctx.stroke();
            for (let k = -3; k <= 3; k += 2) { ctx.beginPath(); ctx.moveTo(mx + k, my - 2); ctx.lineTo(mx + k, my + 2); ctx.stroke(); }
            dome(ctx, hx + 2, hy, 7, 6.5, skin, { light: 0.15, dark: -0.4 });
            ctx.strokeStyle = skinD; ctx.lineWidth = 1.2;
            for (let k = -1; k <= 1; k++) { ctx.beginPath(); ctx.moveTo(hx + 4, hy + k * 2.6); ctx.lineTo(hx + 8, hy + k * 2.8); ctx.stroke(); }
        };
        arm(-1, f ? 28 : 31); arm(1, f ? 31 : 28);
        // hulking torso (overalls)
        blobPath(ctx, cx - 2, cy, 15, 23, rng, 0.08, 20);
        ctx.fillStyle = shade(cloth, -0.3); ctx.fill();
        ctx.save(); ctx.clip();
        dome(ctx, cx - 2, cy, 15, 23, cloth, { light: 0.15, dark: -0.35 });
        // bare skin shoulders
        dome(ctx, cx + 4, cy - 15, 8, 8, skin, { light: 0.15, dark: -0.35 });
        dome(ctx, cx + 4, cy + 15, 8, 8, skin, { light: 0.15, dark: -0.35 });
        // overall straps
        ctx.strokeStyle = '#3c2e20'; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(cx - 14, cy - 8); ctx.lineTo(cx + 8, cy - 8); ctx.moveTo(cx - 14, cy + 8); ctx.lineTo(cx + 8, cy + 8); ctx.stroke();
        // bone spikes protruding from back
        for (let i = 0; i < 3; i++) {
            const x = cx - 10 + i * 5, y = cy + (i - 1) * 6;
            ctx.fillStyle = '#d8d0b4'; ctx.beginPath(); ctx.moveTo(x - 2, y - 1.5); ctx.lineTo(x - 7, y); ctx.lineTo(x - 2, y + 1.5); ctx.fill();
        }
        blobPath(ctx, cx - 5, cy - 4, 5, 3.5, rng, 0.4, 9);
        ctx.fillStyle = 'rgba(85,22,18,0.7)'; ctx.fill();
        ctx.restore();
        // small head sunk between shoulders
        const hy = cy + (f ? 1.5 : -1.5);
        dome(ctx, cx + 8, hy, 8, 7.5, skin, { light: 0.2, dark: -0.35 });
        ctx.fillStyle = '#e8d060'; ctx.fillRect(cx + 13, hy - 3, 2, 1.6); ctx.fillRect(cx + 13, hy + 1.6, 2, 1.6);
        ctx.fillStyle = '#2a2a1c'; ctx.fillRect(cx + 2, hy - 1, 6, 1.4); // scalp scar
    });
    grain(c.getContext('2d'), 0, 0, 80, 80, makeRng(29 + f), 10);
    return outlined(c, OUTLINE, 2);
}
export const drawBruteFrames = () => [bruteFrame(0), bruteFrame(1)];

// ---------------- corpses (flat remains, 64×64, centre origin) ----------------
export function drawCorpseZombie() {
    const rng = makeRng(611);
    const c = draw(64, 64, (ctx) => {
        blobPath(ctx, 32, 33, 21, 15, rng, 0.3, 16, 0.4);
        ctx.fillStyle = 'rgba(70,16,14,0.75)'; ctx.fill();
        ctx.translate(32, 32); ctx.rotate(0.35); ctx.translate(-32, -32);
        const skin = '#7d8b5e', skinD = '#5c6844', shirt = '#4e5860', pants = '#3c3a36';
        // legs (towards -x), slightly splayed
        limb(ctx, 24, 28, 9, 24, 7, shade(pants, -0.3)); limb(ctx, 24, 28, 9, 24, 5.5, pants);
        limb(ctx, 24, 36, 10, 43, 7, shade(pants, -0.3)); limb(ctx, 24, 36, 10, 43, 5.5, pants);
        // one arm flung above the head, one along the side
        limb(ctx, 34, 23, 50, 16, 5.5, skinD); limb(ctx, 34, 23, 50, 16, 4, skin);
        limb(ctx, 32, 42, 26, 50, 5.5, skinD); limb(ctx, 32, 42, 26, 50, 4, skin);
        circle(ctx, 51, 15.5, 2.8, skin); circle(ctx, 25.5, 50.5, 2.8, skin);
        blobPath(ctx, 30, 32, 9, 12, rng, 0.14, 14); ctx.fillStyle = shade(shirt, -0.3); ctx.fill();
        dome(ctx, 30, 32, 8, 11, shirt, { light: 0.1, dark: -0.3 });
        dome(ctx, 42, 33, 6.2, 5.8, skin, { light: 0.1, dark: -0.35 });
        blobPath(ctx, 28, 30, 4, 3, rng, 0.4, 8); ctx.fillStyle = 'rgba(100,25,20,0.85)'; ctx.fill();
    });
    return outlined(c, 'rgba(18,14,12,0.6)', 1);
}
export function drawCorpseSkeleton() {
    const rng = makeRng(622);
    const c = draw(64, 64, (ctx) => {
        const bone = '#ddd5bd', dark = '#9a927c';
        ellipse(ctx, 32, 34, 18, 12, 'rgba(40,34,28,0.35)');
        for (let i = 0; i < 9; i++) {
            const x = rng.float(14, 50), y = rng.float(18, 48), a = rng.float(0, Math.PI), l = rng.float(4, 9);
            const dx = Math.cos(a) * l / 2, dy = Math.sin(a) * l / 2;
            limb(ctx, x - dx, y - dy, x + dx, y + dy, 2.8, dark); limb(ctx, x - dx, y - dy, x + dx, y + dy, 1.7, bone);
            circle(ctx, x - dx, y - dy, 1.6, bone); circle(ctx, x + dx, y + dy, 1.6, bone);
        }
        // ribs fragment
        for (let i = 0; i < 3; i++) { ctx.strokeStyle = bone; ctx.lineWidth = 1.4; ctx.beginPath(); ctx.arc(28 + i * 3, 34, 6, -1.2, 1.2); ctx.stroke(); }
        dome(ctx, 42, 28, 6, 5.5, bone, { light: 0.3, dark: -0.3 });
        ellipse(ctx, 45, 26, 1.5, 1.3, '#2a2620'); ellipse(ctx, 45, 30.5, 1.5, 1.3, '#2a2620');
    });
    return outlined(c, 'rgba(18,14,12,0.7)', 1);
}

export function makeHurt(src) {
    const [c, ctx] = makeCanvas(src.width, src.height);
    ctx.drawImage(src, 0, 0);
    ctx.globalCompositeOperation = 'source-in';
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, c.width, c.height);
    return c;
}
