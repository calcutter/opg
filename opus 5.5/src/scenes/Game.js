import Phaser from 'phaser';
import { SCENES, EVT, RUN_SECONDS, PLAYER, TORCH, FLASHLIGHT, DEPTH } from '../game/constants.js';
import { randomSeed } from '../game/rng.js';
import { AudioManager } from '../audio/AudioManager.js';
import { optional, safe, construct, ensureTextures, FallbackWorld, sfx } from '../entities/support.js';
import { Controls } from '../input/Controls.js';
import { isTouch } from '../game/platform.js';
import { Player } from '../entities/Player.js';
import { Weapons } from '../entities/Weapons.js';
import { Enemies } from '../entities/Enemies.js';
import { Crates } from '../entities/Crates.js';

// Gameplay orchestrator. Debug URL params: ?fast=10 (run-clock multiplier), ?god=1, ?give=all, ?start=<sec>
export class Game extends Phaser.Scene {
    constructor() { super(SCENES.GAME); }

    init(data) {
        this.initData = data || {};
    }

    create() {
        const q = new URLSearchParams(location.search);
        this.debug = {
            fast: Math.max(0.1, Number(q.get('fast')) || 1),
            god: q.get('god') === '1',
            give: q.get('give') || '',
            start: Number(q.get('start')) || 0
        };
        this.seed = this.initData.seed != null && !Number.isNaN(this.initData.seed) ? this.initData.seed >>> 0 : randomSeed();
        this.registry.set('seed', this.seed);
        window.__opgGame = this;

        ensureTextures(this);
        this.ended = false;
        this.victory = false;
        this.elapsed = this.debug.start;
        this.hitstopUntil = 0;
        this.kick = { x: 0, y: 0 };
        this.camTarget = { x: 0, y: 0 };
        this._timeEmitT = 0;
        this._emberT = 0;
        this._heartT = 0;

        // ---- world
        let mapData = null;
        if (optional.generateMap) { try { mapData = optional.generateMap(this.seed); } catch (e) { console.warn('[Game] generateMap failed', e); } }
        this.mapData = mapData;
        this.world = mapData ? construct(optional.World, 'World', this, mapData) : null;
        if (!this.world) this.world = new FallbackWorld(this, this.seed);

        // ---- fx
        this.lighting = safe(construct(optional.Lighting, 'Lighting', this), 'Lighting');
        this.fog = safe(construct(optional.Fog, 'Fog', this), 'Fog');
        this.particles = safe(construct(optional.Particles, 'Particles', this), 'Particles');

        // ---- entities
        const sp = this.world.playerSpawn || { x: 2880, y: 1824 };
        this.player = new Player(this, sp.x, sp.y);
        this.player.god = this.debug.god;
        this.weapons = new Weapons(this);
        this.enemies = new Enemies(this);
        this.enemies.nextSurge = (Math.floor(this.elapsed / 60) + 1) * 60; // respects ?start=
        this.crates = new Crates(this, this.world.crates);

        this.world.collide(this.player.sprite);
        this.world.collide(this.enemies.group);
        this.physics.add.collider(this.player.sprite, this.crates.group);
        this.physics.add.collider(this.enemies.group, this.crates.group);

        // ---- lights
        this.playerLight = this.lighting.addLight({ radius: PLAYER.lightRadius, color: 0xffe6c4, intensity: 0.9, flicker: 0.03, follow: this.player.sprite });
        this.coneLight = null;
        this.hasFlashlight = false;
        for (const t of this.world.torches || []) {
            const fy = t.flame ? t.flame.y - 4 : t.y - 22;
            this.lighting.addLight({ x: t.x, y: fy, radius: TORCH.radius, color: TORCH.color, intensity: 1, flicker: 0.22, glow: 0.3 });
        }

        // ---- input
        this.controls = new Controls(this, {
            getOrigin: () => this.player,
            findNearestEnemy: (x, y, r) => this.enemies.nearest(x, y, r)
        });
        this.controls.onSwitch((v) => this.weapons.select(v));
        this.controls.onPause(() => this.requestPause());

        // ---- camera
        const cam = this.cameras.main;
        this.camTarget.x = sp.x; this.camTarget.y = sp.y;
        cam.startFollow(this.camTarget, false, 0.12, 0.12);
        cam.setRoundPixels(true);
        // Phones: EXPAND gives a very wide virtual view; zoom in a little so characters read at thumb distance.
        this.baseZoom = isTouch ? Math.min(1.35, Math.max(1, this.scale.width / 1600)) : 1;
        cam.setZoom(this.baseZoom);
        cam.centerOn(sp.x, sp.y);
        cam.fadeIn(600, 0, 0, 0);

        // ---- debug gifts
        if (this.debug.give === 'all') {
            this.weapons.giveWeapon('handgun');
            this.weapons.giveWeapon('shotgun');
            this.weapons.ammo.handgun = 120; this.weapons.ammo.shotgun = 40;
            this.enableFlashlight(true);
            this.weapons.emitState();
        }

        // ---- HUD + events
        this.scene.launch(SCENES.HUD);
        const ge = this.game.events;
        this._onHudReady = () => this.emitAll();
        this._onPauseReq = () => this.requestPause();
        this._createdAt = this.time.now;
        this._onBlur = () => { if (this.time.now - this._createdAt > 1000) this.requestPause(); };
        ge.on('opg-hud-ready', this._onHudReady);
        ge.on(EVT.PAUSE_REQUEST, this._onPauseReq);
        ge.on(Phaser.Core.Events.BLUR, this._onBlur);
        ge.on(Phaser.Core.Events.HIDDEN, this._onBlur);
        this._onResume = () => { this.physics.world.resume(); this.hitstopUntil = 0; };
        this.events.on(Phaser.Scenes.Events.RESUME, this._onResume);
        this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this._shutdown());
        this.emitAll();

        try { AudioManager.playMusic('music_night', { fadeMs: 1500 }); } catch (e) { /* ignore */ }
    }

    emitAll() {
        const ge = this.game.events;
        ge.emit(EVT.HP_CHANGED, this.player.hp, this.player.maxHp);
        this.weapons.emitState();
        ge.emit(EVT.KILLS_CHANGED, this.enemies.kills);
        ge.emit(EVT.TIME, this.t01(), Math.max(0, RUN_SECONDS - this.elapsed));
        if (this.hasFlashlight) ge.emit(EVT.FLASHLIGHT, true);
    }

    t01() { return Math.min(1, this.elapsed / RUN_SECONDS); }

    requestPause() {
        if (this.ended || !this.scene.isActive()) return;
        this.scene.launch(SCENES.PAUSE, { seed: this.seed });
        this.scene.pause();
        if (this.scene.isActive(SCENES.HUD)) this.scene.pause(SCENES.HUD);
    }

    /** Freeze the action briefly for impact feel. */
    hitstop(ms) {
        this.hitstopUntil = Math.max(this.hitstopUntil, this.time.now + ms);
        if (!this.physics.world.isPaused) this.physics.world.pause();
    }

    /** Nudge the camera (recoil). */
    cameraKick(angle, px) {
        this.kick.x -= Math.cos(angle) * px;
        this.kick.y -= Math.sin(angle) * px;
    }

    enableFlashlight(silent) {
        if (this.hasFlashlight) return;
        this.hasFlashlight = true;
        this.coneLight = this.lighting.addLight({ type: 'cone', radius: FLASHLIGHT.length, color: 0xfff2dc, intensity: 0.95, follow: this.player.sprite, angle: this.player.aim });
        this.game.events.emit(EVT.FLASHLIGHT, true);
        if (!silent) this.lighting.flash(this.player.x, this.player.y, 260, 0xe0f0ff, 120);
    }

    update(time, delta) {
        if (delta > 100) delta = 100;
        // ---- hitstop
        if (time < this.hitstopUntil) {
            this.lighting.update(time, 0);
            return;
        }
        if (this.physics.world.isPaused) this.physics.world.resume();

        const input = this.controls.update(time, delta);
        if (this.ended || this.player.dead) { input.firing = false; if (this.player.dead) { input.moveX = 0; input.moveY = 0; } }

        // ---- run clock
        if (!this.ended) this.elapsed += (delta / 1000) * this.debug.fast;
        const t = this.t01();
        this.lighting.setTime(t);
        this.fog.setTime(t);
        this._timeEmitT -= delta;
        if (this._timeEmitT <= 0) {
            this._timeEmitT = 250;
            this.game.events.emit(EVT.TIME, t, Math.max(0, RUN_SECONDS - this.elapsed));
        }

        // ---- entities
        this.player.update(time, delta, input);
        this.weapons.update(time, delta, input);
        this.enemies.update(time, delta, this.elapsed, t);
        this.crates.update(time, delta);
        if (this.coneLight != null) this.lighting.updateLight(this.coneLight, { angle: this.player.aim });

        // ---- camera look-ahead + recoil kick
        const p = this.player;
        let look = 70;
        if (input.mode === 'mouse' && this.controls.aimWorldX !== undefined) {
            const d = Math.hypot(this.controls.aimWorldX - p.x, this.controls.aimWorldY - p.y);
            look = Math.min(110, d * 0.18);
        }
        const kd = Math.exp(-14 * delta / 1000);
        this.kick.x *= kd; this.kick.y *= kd;
        this.camTarget.x = p.x + Math.cos(p.aim) * look + this.kick.x;
        this.camTarget.y = p.y + Math.sin(p.aim) * look + this.kick.y;

        // ---- ambience
        this._emberT -= delta;
        if (this._emberT <= 0 && this.world.torches && this.world.torches.length) {
            this._emberT = 180;
            const view = this.cameras.main.worldView;
            const tt = this.world.torches[(Math.random() * this.world.torches.length) | 0];
            if (view.contains(tt.x, tt.y)) this.particles.torchEmbers(tt.x, tt.flame ? tt.flame.y - 8 : tt.y - 30);
        }

        this.world.update(time, delta, p.x, p.y);
        this.lighting.update(time, delta);
        this.fog.update(time, delta);

        // ---- end conditions
        if (!this.ended) {
            if (p.dead) this._end(false);
            else if (this.elapsed >= RUN_SECONDS) this._end(true);
        }
    }

    _end(victory) {
        this.ended = true;
        this.victory = victory;
        const result = { victory, time: Math.min(RUN_SECONDS, this.elapsed), kills: this.enemies.kills, seed: this.seed };
        this.game.events.emit(EVT.GAME_END, result);
        try { AudioManager.stopMusic(victory ? 2500 : 1200); } catch (e) { /* ignore */ }
        let wait;
        if (victory) {
            this.player.god = true;
            this.lighting.setTime(1);
            this.enemies.crumbleAll();
            sfx('sfx_victory', { volume: 1 });
            this.game.events.emit(EVT.BANNER, 'SUNRISE');
            wait = 3200;
        } else {
            this.cameras.main.zoomTo(1.25 * (this.baseZoom || 1), 1600, 'Sine.easeInOut');
            wait = 1900;
        }
        this.time.delayedCall(wait, () => {
            this.cameras.main.fadeOut(500, victory ? 255 : 0, victory ? 240 : 0, victory ? 220 : 0);
            this.time.delayedCall(520, () => {
                this.scene.stop(SCENES.HUD);
                this.scene.start(SCENES.GAMEOVER, result);
            });
        });
    }

    _shutdown() {
        const ge = this.game.events;
        ge.off('opg-hud-ready', this._onHudReady);
        ge.off(EVT.PAUSE_REQUEST, this._onPauseReq);
        ge.off(Phaser.Core.Events.BLUR, this._onBlur);
        ge.off(Phaser.Core.Events.HIDDEN, this._onBlur);
        this.events.off(Phaser.Scenes.Events.RESUME, this._onResume);
        try { this.controls.destroy(); } catch (e) { /* ignore */ }
        try { this.enemies.destroy(); } catch (e) { /* ignore */ }
        try { this.world.destroy(); } catch (e) { /* ignore */ }
        if (window.__opgGame === this) window.__opgGame = null;
    }
}
