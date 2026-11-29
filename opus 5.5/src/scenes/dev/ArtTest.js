import Phaser from 'phaser';
import { TILE, TILE_SIZE, FONT, FLASHLIGHT } from '../../game/constants.js';
import { generateTextures, makeBuildingTexture } from '../../gfx/textures.js';
import { makeRng } from '../../game/rng.js';

// Art gallery / visual test.  ?scene=ArtTest&page=0|1|2|3  (&dark=1 → simulated night lightmap)
//  page 0: characters, weapons, props      page 1: composed village scene
//  page 2: fx, particles, UI               page 3: tile seam test (each family tiled 7×8)
//  &keys=a,b,c&zoom=5 → just those keys at exactly that zoom
//  page 4: props   (&zoom=N caps upscaling of small items, default 2.5)
const GROUPS = {
    0: ['player', 'player_hurt', 'zombie', 'zombie_hurt', 'skeleton', 'skeleton_hurt', 'brute', 'brute_hurt', 'corpse_zombie', 'corpse_skeleton',
        'dirt_mound', 'shovel', 'gun_handgun', 'gun_shotgun', 'bullet', 'pellet', 'crate',
        'pickup_handgun', 'pickup_shotgun', 'pickup_ammo_handgun', 'pickup_ammo_shotgun', 'pickup_health', 'pickup_flashlight', 'swoosh'],
    4: ['tree_pine', 'tree_pine2', 'tree_oak', 'tree_oak2', 'tree_trunk', 'shrub', 'rock', 'boulder', 'grave', 'torch', 'torch_flame', 'well',
        'fence_h', 'fence_v', 'bridge', 'shadow_blob', 'decal_blood', 'decal_tuft', 'glint'],
    2: ['light_radial', 'light_cone', 'fog0', 'fog1', 'fog2', 'vignette', 'swoosh', 'muzzle_flash',
        'particle_dot', 'particle_spark', 'particle_smoke', 'particle_splinter', 'particle_bone', 'particle_blood', 'particle_dirt', 'particle_ember', 'particle_dust', 'shell_casing',
        'ui_panel', 'ui_button', 'ui_button_hover', 'ui_slider_track', 'ui_slider_knob', 'joystick_base', 'joystick_knob', 'btn_weapon', 'btn_pause',
        'icon_heart', 'icon_skull', 'icon_sun', 'icon_moon', 'crosshair', 'icon_shovel', 'icon_handgun', 'icon_shotgun', 'icon_flashlight', 'tiles']
};

export class ArtTest extends Phaser.Scene {
    constructor() { super('ArtTest'); }

    create() {
        generateTextures(this);
        const q = new URLSearchParams(location.search);
        this.page = Number(q.get('page') || 0);
        this.dark = q.has('dark');
        this.zoomCap = Number(q.get('zoom') || 2.5);
        this.cameras.main.setBackgroundColor('#7a7a7a');
        if (this.page === 1) this.buildScene();
        else if (this.page === 3) this.buildSeams();
        else if (q.has('keys')) this.buildGallery(q.get('keys').split(','), 2000);
        else this.buildGallery(GROUPS[this.page] || GROUPS[0]);
        if (this.dark) this.buildNight();
        this.add.text(8, this.scale.height - 22, `ArtTest page ${this.page}${this.dark ? ' (night)' : ''}  textures ${(window.__opgTexMs || 0).toFixed(0)} ms`,
            { fontFamily: FONT, fontSize: '14px', color: '#ffffff', backgroundColor: '#000000aa' }).setDepth(20000);
    }

    buildGallery(keys, maxOverride) {
        const pad = 10, W = this.scale.width;
        let x = pad, y = pad, rowH = 0;
        const dark = new Set(['light_radial', 'light_cone', 'fog0', 'fog1', 'fog2', 'swoosh', 'particle_dot', 'particle_smoke', 'particle_dust', 'glint', 'muzzle_flash']);
        for (const key of keys) {
            if (!this.textures.exists(key)) { console.warn('[ArtTest] missing texture', key); continue; }
            const tex = this.textures.get(key);
            const src = tex.getSourceImage();
            const nFrames = Math.max(1, tex.frameTotal - 1);
            const isSheet = nFrames > 1 && key !== 'tiles';
            const maxS = key === 'tiles' ? 560 : (key.startsWith('fog') || key === 'light_cone' || key === 'vignette') ? 200 : 170;
            const s = maxOverride ? this.zoomCap : Math.min(this.zoomCap, maxS / Math.max(isSheet ? src.width / nFrames : src.width, src.height));
            const cw = Math.max(src.width * s, 70), ch = src.height * s + 18;
            if (x + cw > W - pad) { x = pad; y += rowH + pad; rowH = 0; }
            const g = this.add.graphics();
            g.fillStyle(dark.has(key) ? 0x202020 : 0x6e6e6e, 1).fillRect(x, y, src.width * s, src.height * s);
            g.lineStyle(1, 0x555555).strokeRect(x, y, src.width * s, src.height * s);
            this.add.image(x, y, key, isSheet ? undefined : undefined).setOrigin(0).setScale(s).setFrame('__BASE');
            if (key === 'vignette') g.fillStyle(0xbbbbbb, 1).fillRect(x, y, src.width * s, src.height * s);
            if (key === 'vignette') this.add.image(x, y, key).setOrigin(0).setScale(s);
            this.add.text(x, y + src.height * s + 2, `${key} ${src.width / (isSheet ? nFrames : 1)}×${src.height}${isSheet ? ' ×' + nFrames : ''}`,
                { fontFamily: FONT, fontSize: '11px', color: '#ffffff' });
            x += cw + pad; rowH = Math.max(rowH, ch);
        }
    }

    buildSeams() {
        const fams = [
            ['grass', [TILE.GRASS0, TILE.GRASS0, TILE.GRASS0, TILE.GRASS1, TILE.GRASS2, TILE.GRASS3, TILE.FLOWERS0, TILE.FLOWERS1]],
            ['grass dark', [TILE.GRASS_DARK0, TILE.GRASS_DARK0, TILE.GRASS_DARK1]],
            ['dirt', [TILE.DIRT0, TILE.DIRT1, TILE.DIRT2, TILE.DIRT0]],
            ['stone', [TILE.STONE0, TILE.STONE0, TILE.STONE1]],
            ['water', [TILE.WATER0]],
            ['cliff', [TILE.CLIFF0, TILE.CLIFF0, TILE.CLIFF1]],
            ['mud/gravel/sand', [TILE.MUD0, TILE.GRAVEL0, TILE.SAND0]],
            ['gravel', [TILE.GRAVEL0]]
        ];
        const rng = makeRng(5);
        fams.forEach(([name, set], i) => {
            const ox = 20 + (i % 4) * 352, oy = 20 + Math.floor(i / 4) * 420;
            for (let ty = 0; ty < 8; ty++) for (let tx = 0; tx < 7; tx++) {
                this.add.image(ox + tx * TILE_SIZE, oy + ty * TILE_SIZE, 'tiles', rng.pick(set)).setOrigin(0);
            }
            this.add.text(ox, oy + 8 * TILE_SIZE + 2, name, { fontFamily: FONT, fontSize: '14px', color: '#ffffff' });
        });
    }

    buildScene() {
        const cols = Math.ceil(this.scale.width / TILE_SIZE), rows = Math.ceil(this.scale.height / TILE_SIZE);
        const rng = makeRng(77);
        const grass = () => { const r = rng.next(); return r < 0.55 ? TILE.GRASS0 : r < 0.7 ? TILE.GRASS1 : r < 0.82 ? TILE.GRASS2 : r < 0.92 ? TILE.GRASS3 : r < 0.96 ? TILE.FLOWERS0 : TILE.FLOWERS1; };
        this.waterTiles = [];
        for (let ty = 0; ty < rows; ty++) for (let tx = 0; tx < cols; tx++) {
            let f = grass();
            if (ty < 2) f = rng.chance(0.4) ? TILE.CLIFF1 : TILE.CLIFF0;
            else if (tx > cols - 6 && ty < 9) f = rng.chance(0.6) ? TILE.GRASS_DARK0 : TILE.GRASS_DARK1;
            const sx = 21 + Math.round(Math.sin(ty * 0.5) * 1.2);
            if (tx === sx || tx === sx + 1) f = TILE.WATER0;
            else if (tx === sx - 1 || tx === sx + 2) f = TILE.SAND0;
            if (ty === 11 && tx !== sx && tx !== sx + 1 && tx < cols) f = rng.pick([TILE.DIRT0, TILE.DIRT1, TILE.DIRT2]);
            if (ty === 12 && tx < 20 && rng.chance(0.25)) f = TILE.MUD0;
            if (tx >= 5 && tx <= 11 && ty >= 8 && ty <= 14) f = rng.chance(0.85) ? TILE.STONE0 : TILE.STONE1;
            if (tx === 14 && ty > 11) f = TILE.GRAVEL0;
            const img = this.add.image(tx * TILE_SIZE, ty * TILE_SIZE, 'tiles', f).setOrigin(0);
            if (f === TILE.WATER0) this.waterTiles.push(img);
        }
        // bridge over the stream on the path row
        const bsx = 21 + Math.round(Math.sin(11 * 0.5) * 1.2);
        for (let k = -1; k <= 2; k++) this.add.image((bsx + k) * TILE_SIZE, 11 * TILE_SIZE, 'bridge').setOrigin(0).setDepth(1);
        this.time.addEvent({ delay: 400, loop: true, callback: () => { this.wf = !this.wf; for (const w of this.waterTiles) w.setFrame(this.wf ? TILE.WATER1 : TILE.WATER0); } });

        const D = (y) => 10 + y / 10;
        const put = (key, x, y, opts = {}) => {
            const im = this.add.image(x, y, key, opts.frame).setDepth(opts.depth ?? D(y)).setRotation(opts.rot || 0).setScale(opts.scale || 1);
            if (opts.origin) im.setOrigin(...opts.origin);
            return im;
        };
        // buildings
        const bld = [[96, 130, 192, 144, 'house', 0], [330, 140, 144, 192, 'house', 2], [1180, 560, 240, 160, 'barn', 1], [700, 620, 160, 230, 'chapel', 0], [160, 720, 168, 120, 'house', 1]];
        bld.forEach(([x, y, w, h, kind, v], i) => {
            const k = makeBuildingTexture(this, `bld_test_${i}`, w, h, kind, v);
            this.add.image(x + w / 2 + 10, y + h / 2 + 14, k + '_shadow').setDepth(3);
            this.add.image(x, y, k).setOrigin(0).setDepth(5000);
        });
        // graves near the chapel
        for (let i = 0; i < 4; i++) put('grave', 900 + i * 44, 690 + (i % 2) * 10);
        // well in plaza
        put('well', 8.5 * TILE_SIZE, 11.5 * TILE_SIZE);
        // trees
        const trees = [[1290, 160, 'tree_pine'], [1380, 300, 'tree_pine2'], [1250, 380, 'tree_pine'], [560, 160, 'tree_oak'], [640, 420, 'tree_oak2'], [1400, 120, 'tree_pine2']];
        for (const [x, y, k] of trees) { put('tree_trunk', x, y); this.add.image(x, y, k).setDepth(5000); }
        put('shrub', 480, 300); put('shrub', 860, 360, { scale: 0.8 }); put('shrub', 60, 560);
        put('rock', 520, 520); put('rock', 940, 240, { rot: 1 }); put('boulder', 820, 150);
        put('fence_h', 96, 300); put('fence_h', 144, 300); put('fence_h', 192, 300); put('fence_v', 80, 324);
        // torches
        this.torches = [[300, 520], [620, 520], [1010, 520], [1150, 520], [450, 330]];
        for (const [x, y] of this.torches) { put('torch', x, y, { origin: [0.5, 0.9] }); }
        // crates & pickups
        put('crate', 380, 420); put('crate', 1340, 820); put('glint', 1340, 810, { depth: 6000 });
        const pks = ['pickup_handgun', 'pickup_shotgun', 'pickup_ammo_handgun', 'pickup_ammo_shotgun', 'pickup_health', 'pickup_flashlight'];
        pks.forEach((k, i) => put(k, 560 + i * 52, 760));
        put('decal_blood', 760, 520, { depth: 2 }); put('corpse_zombie', 820, 470, { depth: 2 }); put('corpse_skeleton', 1080, 440, { depth: 2 });
        put('dirt_mound', 1060, 300, { depth: 2 });
        // characters
        this.px = 470; this.py = 560;
        put('shadow_blob', this.px + 3, this.py + 5, { depth: 3 });
        put('player', this.px, this.py, { rot: -0.3 });
        put('gun_shotgun', this.px + 16 * Math.cos(-0.3), this.py + 16 * Math.sin(-0.3), { rot: -0.3, origin: [0, 0.5], depth: D(this.py) + 0.01 });
        const ens = [['zombie', 0, 610, 470, Math.PI * 0.95], ['zombie', 1, 640, 600, Math.PI], ['skeleton', 0, 580, 380, Math.PI * 0.7], ['skeleton', 1, 360, 640, -0.4], ['brute', 0, 300, 420, 0.6], ['zombie', 1, 1060, 290, 2.2]];
        for (const [k, f, x, y, r] of ens) { put('shadow_blob', x + 3, y + 5, { depth: 3, scale: k === 'brute' ? 1.4 : 1 }); put(k, x, y, { frame: f, rot: r }); }
        put('swoosh', this.px, this.py, { rot: -0.3, depth: 6000, scale: 74 / 62 }).setAlpha(0.6);
        put('bullet', 700, 520, { rot: 0, depth: 6000 });
        put('torch_flame', 1300, 480, { frame: 0 }); put('torch_flame', 1330, 480, { frame: 1 });
        // fog layers (additive)
        if (this.dark) {
            ['fog0', 'fog1', 'fog2'].forEach((k, i) => this.add.tileSprite(0, 0, this.scale.width, this.scale.height, k).setOrigin(0).setDepth(8000 + i)
                .setBlendMode(Phaser.BlendModes.ADD).setAlpha(0.35).setTilePosition(i * 130, i * 70));
        }
    }

    buildNight() {
        const W = this.scale.width, H = this.scale.height;
        const rt = this.add.renderTexture(0, 0, W, H).setOrigin(0).setDepth(9000).setBlendMode(Phaser.BlendModes.MULTIPLY);
        const px = this.px ?? W / 2, py = this.py ?? H / 2;
        rt.fill(0x1c2250, 1);
        const ADD = Phaser.BlendModes.ADD;
        rt.stamp('light_radial', null, px, py, { scale: (170 * 2) / 256, tint: 0xffe2b8, blendMode: ADD });
        const L = FLASHLIGHT.length, A = (FLASHLIGHT.angleDeg * Math.PI) / 180;
        rt.stamp('light_cone', null, px, py, { originX: 0, originY: 0.5, rotation: -0.3, scaleX: L / 512, scaleY: (L * Math.tan(A / 2)) / 128, tint: 0xfff4d8, blendMode: ADD });
        for (const [x, y] of this.torches || []) rt.stamp('light_radial', null, x, y - 30, { scale: (240 * 2) / 256, tint: 0xff9a40, blendMode: ADD, alpha: 0.9 });
        rt.render();
        this.add.image(0, 0, 'vignette').setOrigin(0).setDisplaySize(W, H).setDepth(8900);
    }
}
