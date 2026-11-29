// Procedural art: generateTextures(scene) registers every texture key of PLAN.md §5 (+ a few extras).
// Idempotent: keys that already exist are skipped. Deterministic (seeded RNG). See docs in the sub-modules.
import { addTex, addSheet } from './util.js';
import { buildTiles } from './tiles.js';
import { drawPlayer, drawZombieFrames, drawSkeletonFrames, drawBruteFrames, drawCorpseZombie, drawCorpseSkeleton, makeHurt } from './characters.js';
import {
    drawPine, drawOak, drawTrunk, drawShrub, drawRock, drawBoulder, drawGrave, drawTorch, drawTorchFlameFrames, drawWell,
    drawFenceH, drawFenceV, drawBridge, drawCrate, drawShovel, drawHandgun, drawShotgun, drawBullet, drawPellet, drawDirtMound, drawPickups
} from './props.js';
import { drawLightRadial, drawLightCone, drawFog, drawVignette, drawSwoosh, drawParticles } from './fx.js';
import {
    drawPanel, drawButton, drawSliderTrack, drawSliderKnob, drawJoystickBase, drawJoystickKnob, drawBtnWeapon, drawBtnPause, drawIcons, drawShovelIcon
} from './ui.js';
import { TILE_SIZE } from '../game/constants.js';

export { makeBuildingTexture } from './buildings.js';

export const GENERATED_FLAG = 'opg_textures_done';

export function generateTextures(scene) {
    const tm = scene.textures;
    if (tm.exists(GENERATED_FLAG)) return;
    const t0 = performance.now();
    const prof = {};
    const T = (key, fn) => { if (!tm.exists(key)) { const a = performance.now(); addTex(scene, key, fn()); prof[key] = performance.now() - a; } };
    const SHEET = (key, fn) => { if (!tm.exists(key)) addSheet(scene, key, fn()); };

    // tileset: 48×48 frames, 16 columns. Registered as a sprite sheet so frames 0..N are also usable by images.
    if (!tm.exists('tiles')) { const a = performance.now(); tm.addSpriteSheet('tiles', buildTiles(), { frameWidth: TILE_SIZE, frameHeight: TILE_SIZE }); prof.tiles = performance.now() - a; }

    // characters
    let playerC = null;
    T('player', () => (playerC = drawPlayer()));
    T('player_hurt', () => makeHurt(playerC || drawPlayer()));
    for (const [key, fn] of [['zombie', drawZombieFrames], ['skeleton', drawSkeletonFrames], ['brute', drawBruteFrames]]) {
        if (tm.exists(key) && tm.exists(key + '_hurt')) continue;
        const a = performance.now();
        const frames = fn();
        addSheet(scene, key, frames);
        addSheet(scene, key + '_hurt', frames.map(makeHurt));
        prof[key] = performance.now() - a;
    }
    T('corpse_zombie', drawCorpseZombie);
    T('corpse_skeleton', drawCorpseSkeleton);
    T('dirt_mound', drawDirtMound);

    // weapons & projectiles
    let shovelC = null;
    T('shovel', () => (shovelC = drawShovel()));
    T('gun_handgun', drawHandgun);
    T('gun_shotgun', drawShotgun);
    T('bullet', drawBullet);
    T('pellet', drawPellet);
    T('swoosh', drawSwoosh);

    // props
    T('crate', drawCrate);
    const pk = drawPickups();
    for (const k of Object.keys(pk)) T(k, () => pk[k]);
    T('tree_pine', () => drawPine(1));
    T('tree_pine2', () => drawPine(2));
    T('tree_oak', () => drawOak(1));
    T('tree_oak2', () => drawOak(2));
    T('tree_trunk', drawTrunk);
    T('shrub', drawShrub);
    T('rock', drawRock);
    T('boulder', drawBoulder);
    T('grave', drawGrave);
    T('torch', drawTorch);
    SHEET('torch_flame', drawTorchFlameFrames);
    T('well', drawWell);
    T('fence_h', drawFenceH);
    T('fence_v', drawFenceV);
    T('bridge', drawBridge);

    // lighting / atmosphere
    T('light_radial', () => drawLightRadial(256));
    T('light_cone', () => drawLightCone(512, 256));
    T('fog0', () => drawFog(9001, 3, 4, 0.38, 0.85, 0.55));
    T('fog1', () => drawFog(9002, 4, 4, 0.42, 0.85, 0.45));
    T('fog2', () => drawFog(9003, 5, 4, 0.45, 0.88, 0.35));
    T('vignette', () => drawVignette(512, 320));

    // particles + extras
    const pt = drawParticles();
    for (const k of Object.keys(pt)) T(k, () => pt[k]);

    // UI
    T('ui_panel', drawPanel);
    T('ui_button', () => drawButton(false));
    T('ui_button_hover', () => drawButton(true));
    T('ui_slider_track', drawSliderTrack);
    T('ui_slider_knob', drawSliderKnob);
    T('joystick_base', drawJoystickBase);
    T('joystick_knob', drawJoystickKnob);
    T('btn_weapon', drawBtnWeapon);
    T('btn_pause', drawBtnPause);
    const ic = drawIcons();
    for (const k of Object.keys(ic)) T(k, () => ic[k]);
    T('icon_shovel', () => drawShovelIcon(shovelC || drawShovel()));

    const flag = document.createElement('canvas'); flag.width = flag.height = 1;
    tm.addCanvas(GENERATED_FLAG, flag);
    const ms = performance.now() - t0;
    if (typeof window !== 'undefined') { window.__opgTexMs = ms; window.__opgTexProf = prof; }
    console.info(`[textures] generated in ${ms.toFixed(0)} ms`);
}
