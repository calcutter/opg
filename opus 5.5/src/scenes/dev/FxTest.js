// FX test bench: ?scene=FxTest  [&t=0..1] [&cycle=1 (20 s night→dawn loop)] [&lights=40] [&follow=1] [&zoom=1]
// [&nofx=1 (disable lighting)] [&fire=0 (no automatic effects)]
import Phaser from 'phaser';
import { DEPTH, TILE, PLAYER, TORCH, FLASHLIGHT, FONT } from '../../game/constants.js';
import { generateTextures } from '../../gfx/textures.js';
import { Lighting } from '../../fx/Lighting.js';
import { Fog } from '../../fx/Fog.js';
import { Particles } from '../../fx/Particles.js';

const CX = 1500, CY = 1000;
const TORCH_OFFS = [[-560, -300], [-560, 250], [0, -380], [560, -300], [560, 250], [0, 360]];

function makeTestTextures(scene) {
    const tm = scene.textures;
    if (!tm.exists('fxt_grass')) {
        const c = tm.createCanvas('fxt_grass', 192, 192); const g = c.getContext();
        g.fillStyle = '#4f7a3a'; g.fillRect(0, 0, 192, 192);
        for (let i = 0; i < 900; i++) {
            const v = Math.random();
            g.fillStyle = v < 0.33 ? '#5f8c44' : v < 0.66 ? '#43692f' : '#6b9a4c';
            g.fillRect(Math.random() * 192, Math.random() * 192, 2, 3 + Math.random() * 3);
        }
        c.refresh();
    }
    if (!tm.exists('fxt_house')) {
        const c = tm.createCanvas('fxt_house', 160, 120); const g = c.getContext();
        g.fillStyle = '#7a3e2c'; g.fillRect(0, 0, 160, 120);
        g.fillStyle = '#8e4a34'; for (let y = 0; y < 120; y += 10) g.fillRect(0, y, 160, 5);
        g.fillStyle = '#5a2c1e'; g.fillRect(0, 56, 160, 8);
        g.fillStyle = '#6b6560'; g.fillRect(118, 14, 18, 22);
        c.refresh();
    }
    if (!tm.exists('fxt_tree')) {
        const c = tm.createCanvas('fxt_tree', 120, 120); const g = c.getContext();
        for (let i = 0; i < 6; i++) {
            g.fillStyle = ['#2f5a2a', '#376a30', '#2a4e25'][i % 3];
            g.beginPath(); g.arc(60 + Math.cos(i) * 18, 60 + Math.sin(i * 1.7) * 18, 34, 0, 7); g.fill();
        }
        c.refresh();
    }
    if (!tm.exists('fxt_zombie')) {
        const c = tm.createCanvas('fxt_zombie', 48, 48); const g = c.getContext();
        g.fillStyle = '#6f8f5a'; g.fillRect(28, 10, 16, 6); g.fillRect(28, 32, 16, 6);
        g.fillStyle = '#4c6a3c'; g.beginPath(); g.arc(22, 24, 14, 0, 7); g.fill();
        g.fillStyle = '#8fae76'; g.beginPath(); g.arc(24, 24, 8, 0, 7); g.fill();
        c.refresh();
    }
    if (!tm.exists('fxt_player')) {
        const c = tm.createCanvas('fxt_player', 48, 48); const g = c.getContext();
        g.fillStyle = '#5a4a8a'; g.beginPath(); g.arc(22, 24, 14, 0, 7); g.fill();
        g.fillStyle = '#d8b48a'; g.fillRect(30, 14, 10, 6); g.fillRect(30, 28, 10, 6);
        g.fillStyle = '#6a4a2a'; g.beginPath(); g.arc(22, 24, 9, 0, 7); g.fill();
        c.refresh();
    }
    if (!tm.exists('fxt_torch')) {
        const c = tm.createCanvas('fxt_torch', 24, 40); const g = c.getContext();
        g.fillStyle = '#4a3220'; g.fillRect(10, 14, 4, 26);
        g.fillStyle = '#ffb040'; g.beginPath(); g.ellipse(12, 10, 6, 9, 0, 0, 7); g.fill();
        g.fillStyle = '#fff0a0'; g.beginPath(); g.ellipse(12, 12, 3, 5, 0, 0, 7); g.fill();
        c.refresh();
    }
}

export class FxTest extends Phaser.Scene {
    constructor() { super('FxTest'); }

    create() {
        try { generateTextures(this); } catch (e) { console.warn('[FxTest] generateTextures failed', e); }
        makeTestTextures(this);
        const q = new URLSearchParams(location.search);
        this.q = q;
        this.cycle = q.get('cycle') === '1';
        this.t = q.has('t') ? Number(q.get('t')) : 0;
        const nLights = q.has('lights') ? Number(q.get('lights')) : 0;
        const cam = this.cameras.main;
        cam.setZoom(q.has('zoom') ? Number(q.get('zoom')) : 1);
        cam.centerOn(CX, CY);

        // ground
        if (this.textures.exists('tiles')) {
            for (let y = 0; y < 2000; y += 48) for (let x = 0; x < 3000; x += 48) {
                const f = [TILE.GRASS0, TILE.GRASS1, TILE.GRASS2, TILE.GRASS3][(Math.random() * 4) | 0];
                this.add.image(x, y, 'tiles', f).setOrigin(0).setDepth(DEPTH.GROUND);
            }
        } else {
            this.add.tileSprite(0, 0, 3000, 2000, 'fxt_grass').setOrigin(0).setDepth(DEPTH.GROUND);
        }
        // props
        const rnd = new Phaser.Math.RandomDataGenerator(['fx']);
        for (const [x, y] of [[CX - 330, CY - 120], [CX + 260, CY + 90], [CX - 120, CY + 220]]) {
            this.add.image(x, y, 'fxt_house').setDepth(DEPTH.ENTITY_BASE + y / 10);
        }
        for (let i = 0; i < 26; i++) {
            const x = CX + rnd.between(-900, 900), y = CY + rnd.between(-600, 600);
            if (TORCH_OFFS.some(([dx, dy]) => Math.hypot(CX + dx - x, CY + dy - y) < 200)) continue;
            this.add.image(x, y, 'fxt_tree').setDepth(DEPTH.CANOPY).setScale(rnd.realInRange(0.8, 1.3));
        }
        this.zombies = [];
        for (let i = 0; i < 18; i++) {
            const z = this.add.image(CX + rnd.between(-700, 700), CY + rnd.between(-450, 450), 'fxt_zombie')
                .setRotation(rnd.rotation());
            z.setDepth(DEPTH.ENTITY_BASE + z.y / 10);
            this.zombies.push(z);
        }

        this.player = this.add.image(CX, CY, 'fxt_player').setDepth(DEPTH.ENTITY_BASE + CY / 10);

        this.lighting = new Lighting(this);
        if (q.get('nofx') === '1') this.lighting.enabled = false;
        this.fog = new Fog(this, { layers: 3 });
        this.fx = new Particles(this);

        this.playerLight = this.lighting.addLight({ radius: PLAYER.lightRadius, color: 0xffe6c4, intensity: 0.9, follow: this.player });
        this.cone = this.lighting.addLight({ type: 'cone', radius: FLASHLIGHT.length, color: 0xfff2dc, intensity: 0.95, follow: this.player });

        this.torches = TORCH_OFFS.map(([dx, dy]) => {
            const x = CX + dx, y = CY + dy;
            this.add.image(x, y, 'fxt_torch').setOrigin(0.5, 0.9).setDepth(DEPTH.ENTITY_BASE + y / 10);
            this.lighting.addLight({ x, y: y - 22, radius: TORCH.radius, color: TORCH.color, intensity: 1, flicker: 0.22, glow: 0.25 });
            return { x, y };
        });
        // extra lights for the perf test
        for (let i = this.lighting.lights.length; i < nLights; i++) {
            this.lighting.addLight({
                x: CX + rnd.between(-650, 650), y: CY + rnd.between(-400, 400), radius: rnd.between(90, 220),
                color: rnd.pick([0xff9a40, 0x80a0ff, 0xffe0b0, 0x9aff9a]), intensity: 0.7, flicker: 0.15
            });
        }

        this.label = this.add.text(12, 10, '', { fontFamily: FONT, fontSize: '18px', color: '#ffffff' })
            .setScrollFactor(0).setDepth(DEPTH.WORLD_UI + 10).setShadow(1, 1, '#000', 2);
        this._makeButtons();

        this.autoFire = q.get('fire') !== '0';
        this.timers = [];
        const every = (ms, fn) => this.time.addEvent({ delay: ms, loop: true, callback: fn });
        if (this.autoFire) this._scheduleShowcase(every);
        this.applyTime();
    }

    _makeButtons() {
        const names = ['muzzle', 'shotgun', 'impact', 'blood', 'skeleton', 'brute', 'death', 'splinters', 'dirt', 'crumble', 'pickup', 'danger'];
        names.forEach((n, i) => {
            const b = this.add.text(12 + i * 104, this.scale.height - 34, n, {
                fontFamily: FONT, fontSize: '15px', color: '#e8e0cc', backgroundColor: '#14161fcc', padding: { x: 6, y: 4 }
            }).setScrollFactor(0).setDepth(DEPTH.WORLD_UI + 10).setInteractive({ useHandCursor: true });
            b.on('pointerdown', () => this.fire(n, this.player.x + 90, this.player.y));
            this.scale.on('resize', (s) => b.setY(s.height - 34));
        });
    }

    fire(name, x, y) {
        const fx = this.fx, L = this.lighting;
        const a = Math.random() * Math.PI * 2;
        switch (name) {
            case 'muzzle': fx.muzzle(x, y, a); fx.shellCasing(x, y, a); L.flash(x, y, 200, 0xffd890, 60); break;
            case 'shotgun': fx.muzzle(x, y, a, true); fx.shellCasing(x, y, a); L.flash(x, y, 300, 0xffd890, 90); this.cameras.main.shake(90, 0.004); break;
            case 'impact': fx.bulletImpact(x, y, a); break;
            case 'blood': fx.blood(x, y, a, 'zombie'); break;
            case 'skeleton': fx.blood(x, y, a, 'skeleton'); break;
            case 'brute': fx.blood(x, y, a, 'brute'); break;
            case 'death': fx.death(x, y, 'zombie'); break;
            case 'splinters': fx.splinters(x, y); break;
            case 'dirt': for (let i = 0; i < 8; i++) this.time.delayedCall(i * 90, () => fx.dirt(x, y, 0.6 + i * 0.08)); break;
            case 'crumble': for (let i = 0; i < 6; i++) this.time.delayedCall(i * 120, () => fx.crumble(x, y)); break;
            case 'pickup': fx.pickup(x, y, 0x80ff90); break;
            case 'danger': L.pulseDanger(420); break;
        }
    }

    _scheduleShowcase(every) {
        const T = this.torches;
        const near = (i, dx = 70, dy = 30) => [T[i].x + dx, T[i].y + dy];
        // station 0: handgun bursts + impacts
        every(140, () => {
            const [x, y] = near(0, 40, 20);
            const a = -0.3 + Math.sin(this.time.now * 0.002) * 0.25;
            this.fx.muzzle(x, y, a); this.fx.shellCasing(x, y, a); this.lighting.flash(x, y, 190, 0xffd890, 55);
            this.fx.bulletImpact(x + Math.cos(a) * 180, y + Math.sin(a) * 180, a);
        });
        // station 1: zombie blood hits + death
        every(380, () => { const [x, y] = near(1); this.fx.blood(x, y, Math.random() * 6.28, 'zombie'); });
        every(2200, () => { const [x, y] = near(1, -60, 10); this.fx.death(x, y, 'zombie'); });
        // station 2: skeleton hits + bones death
        every(420, () => { const [x, y] = near(2); this.fx.blood(x, y, Math.random() * 6.28, 'skeleton'); });
        every(2600, () => { const [x, y] = near(2, -70, 0); this.fx.death(x, y, 'skeleton'); });
        // station 3: crate splinters + shotgun
        every(1500, () => { const [x, y] = near(3); this.fx.splinters(x, y); });
        every(1800, () => {
            const [x, y] = near(3, -80, 40); const a = 2.6;
            this.fx.muzzle(x, y, a, true); this.fx.shellCasing(x, y, a); this.lighting.flash(x, y, 300, 0xffd890, 90);
        });
        // station 4: emerging dirt + brute blood
        every(90, () => { const [x, y] = near(4); this.fx.dirt(x, y, 0.5 + 0.5 * Math.abs(Math.sin(this.time.now * 0.001))); });
        every(700, () => { const [x, y] = near(4, -70, 0); this.fx.blood(x, y, Math.random() * 6.28, 'brute'); });
        // station 5: sunrise crumble + pickups
        every(160, () => { const [x, y] = near(5); this.fx.crumble(x, y); });
        every(1200, () => { const [x, y] = near(5, -90, -10); this.fx.pickup(x, y, [0xffe080, 0x80ff90, 0x80c0ff][(Math.random() * 3) | 0]); });
        // torch embers
        every(160, () => { const t = T[(Math.random() * T.length) | 0]; this.fx.torchEmbers(t.x, t.y - 30); });
        // footsteps + swing + danger pulse
        every(220, () => this.fx.footDust(this.player.x - 6, this.player.y + 10));
        every(60, () => {
            const a = this.player.rotation + Math.sin(this.time.now * 0.02) * 0.9;
            this.fx.swingTrail(this.player.x + Math.cos(a) * 60, this.player.y + Math.sin(a) * 60, a + Math.PI / 2);
        });
        every(4000, () => this.lighting.pulseDanger(420));
    }

    applyTime() {
        this.lighting.setTime(this.t);
        this.fog.setTime(this.t);
    }

    update(time, delta) {
        if (this.cycle) { this.t = ((time / 20000) % 1); this.applyTime(); }
        // player walks a circle, aims slightly ahead of the tangent with a wobble
        const a = time * 0.0006;
        const px = CX + Math.cos(a) * 170, py = CY + Math.sin(a) * 120;
        this.player.setPosition(px, py);
        const aim = a + Math.PI / 2 + Math.sin(time * 0.0013) * 0.6;
        this.player.setRotation(aim);
        this.player.setDepth(DEPTH.ENTITY_BASE + py / 10);
        this.lighting.updateLight(this.cone, { angle: aim });
        if (this.q.get('follow') === '1') this.cameras.main.centerOn(px, py);
        else if (this.q.has('focus')) { const f = this.torches[Number(this.q.get('focus'))]; this.cameras.main.centerOn(f.x, f.y); }
        // zombies shamble slightly
        for (let i = 0; i < this.zombies.length; i++) {
            const z = this.zombies[i];
            z.x += Math.cos(z.rotation) * 0.15; z.y += Math.sin(z.rotation) * 0.15;
        }
        this.lighting.update(time, delta);
        this.fog.update(time, delta);
        this.label.setText(`t=${this.t.toFixed(2)}  fps=${this.game.loop.actualFps.toFixed(0)}  lights=${this.lighting.lights.length} drawn=${this.lighting.drawnLastFrame}  particles=${this.fx.aliveCount}`);
    }
}
