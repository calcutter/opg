// Dev scene: ?scene=WorldTest&seed=N  [&overview=1] [&free=1] [&at=x,y] [&zoom=z] [&physdebug]
// Default: a test "player" circle (WASD/arrows, Shift = fast) collides with the world; camera follows.
// free=1: camera pans without collision. overview=1: whole map fits on screen.
import Phaser from 'phaser';
import { generateTextures } from '../../gfx/textures.js';
import { ensurePlaceholderTextures } from '../../world/placeholders.js';
import { generateMap } from '../../world/MapGen.js';
import { World } from '../../world/World.js';
import { PLAYER, ySortDepth } from '../../game/constants.js';

export class WorldTest extends Phaser.Scene {
    constructor() { super('WorldTest'); }

    create(data) {
        const q = new URLSearchParams(location.search);
        if (!this.textures.exists('tiles')) generateTextures(this);
        ensurePlaceholderTextures(this);
        const seed = q.has('seed') ? Number(q.get('seed')) : (data && data.seed) || 1;
        const t0 = performance.now();
        this.mapData = generateMap(seed);
        const tGen = performance.now() - t0;
        this.world = new World(this, this.mapData);
        const tBuild = performance.now() - t0 - tGen;
        const cam = this.cameras.main;
        this.free = q.has('free') || q.has('overview');

        if (!this.textures.exists('wt_player')) {
            const g = this.make.graphics({ x: 0, y: 0 }, false);
            g.fillStyle(0xffe070).fillCircle(16, 16, 14).lineStyle(3, 0x000000).strokeCircle(16, 16, 14).fillStyle(0x000000).fillRect(16, 14, 14, 4);
            g.generateTexture('wt_player', 32, 32); g.destroy();
        }
        let sp = this.world.playerSpawn;
        if (q.has('at')) { const [x, y] = q.get('at').split(',').map(Number); sp = { x, y }; }
        this.player = this.physics.add.image(sp.x, sp.y, 'wt_player');
        this.player.body.setCircle(PLAYER.radius, 16 - PLAYER.radius, 16 - PLAYER.radius);
        this.player.setCollideWorldBounds(true);
        this.world.collide(this.player);
        // crates preview (World does not build crates; gameplay does)
        for (const c of this.mapData.crates) {
            const im = this.add.image(c.x, c.y, 'crate').setDepth(ySortDepth(c.y + 18));
            if (c.flashlight) im.setTint(0xffff60);
        }

        if (q.has('overview')) {
            const z = Math.min(this.scale.width / this.world.bounds.w, this.scale.height / this.world.bounds.h);
            cam.setZoom(z);
            cam.removeBounds();
            cam.centerOn(this.world.bounds.w / 2, this.world.bounds.h / 2);
        } else {
            if (q.has('zoom')) cam.setZoom(Number(q.get('zoom')));
            if (this.free) cam.centerOn(sp.x, sp.y); else cam.startFollow(this.player, true, 0.2, 0.2);
        }
        this.keys = this.input.keyboard.addKeys('W,A,S,D,UP,DOWN,LEFT,RIGHT,SHIFT');
        this.info = { seed, tGen, tBuild, bodies: this.world.obstacles.getLength(), objects: this.children.length };
        window.__worldTest = this;
        console.log('[WorldTest]', JSON.stringify(this.info));
        this.player.setDepth(ySortDepth(sp.y));
    }

    update(time, delta) {
        const k = this.keys;
        const mx = (k.D.isDown || k.RIGHT.isDown ? 1 : 0) - (k.A.isDown || k.LEFT.isDown ? 1 : 0);
        const my = (k.S.isDown || k.DOWN.isDown ? 1 : 0) - (k.W.isDown || k.UP.isDown ? 1 : 0);
        const len = Math.hypot(mx, my) || 1;
        if (this.free) {
            const sp = (k.SHIFT.isDown ? 2400 : 900) * delta / 1000 / this.cameras.main.zoom;
            this.cameras.main.scrollX += (mx / len) * sp; this.cameras.main.scrollY += (my / len) * sp;
        } else {
            const sp = k.SHIFT.isDown ? PLAYER.speed * 3 : PLAYER.speed;
            this.player.setVelocity((mx / len) * sp, (my / len) * sp);
            this.player.setDepth(ySortDepth(this.player.y));
        }
        this.world.update(time, delta, this.player.x, this.player.y);
    }
}
