import Phaser from 'phaser';
import { NIGHT_MS, WORLD_W, WORLD_H, TORCHES } from '../config.js';
import { FLAGS } from '../main.js';
import { generateMap } from '../world/MapGenerator.js';
import { buildWorld } from '../world/WorldBuilder.js';
import Player from '../entities/Player.js';
import { addEnemyColliders } from '../entities/Enemy.js';
import Spawner from '../entities/Spawner.js';
import { createCrates } from '../entities/Crate.js';
import { createPickups } from '../entities/Pickup.js';
import WeaponSystem from '../weapons/WeaponSystem.js';
import FX from '../fx/Particles.js';
import LightingSystem from '../fx/Lighting.js';
import FogSystem from '../fx/Fog.js';
import DawnPipeline from '../fx/DawnPipeline.js';
import { audio } from '../systems/AudioManager.js';
import Bot from '../dev/Bot.js';

/**
 * GameScene: owns the world, entities and effects. HudScene runs on top and
 * owns input (InputManager) and all UI. See PLAN.md for the event contract.
 */
export default class GameScene extends Phaser.Scene {
  constructor() { super('Game'); }

  create() {
    this.elapsed = FLAGS.t ? Number(FLAGS.t) : 0;   // ?t=ms dev: start late in the night
    this.progress = 0;
    this.over = false;
    this.cameras.main.setBackgroundColor('#070a14');
    this.cameras.main.fadeIn(900, 7, 10, 20);

    // --- world ---
    const seed = FLAGS.seed ? Number(FLAGS.seed) : ((Date.now() % 1000000) + 1);
    this.seed = seed;
    this.mapData = generateMap(seed);
    this.world = buildWorld(this, this.mapData);
    this.cameras.main.setBounds(0, 0, WORLD_W, WORLD_H);

    // --- effects ---
    this.fx = new FX(this);
    this.fog = new FogSystem(this);
    this.lighting = new LightingSystem(this);
    for (const t of this.world.torches) {
      this.lighting.addLight({ x: t.x, y: t.y, radius: TORCHES.radius, color: TORCHES.color, intensity: 1, flicker: 1 });
    }
    this.dawn = DawnPipeline.attach(this.cameras.main);

    // --- entities ---
    const sp = this.world.spawn;
    this.player = new Player(this, sp.x, sp.y);
    this.lighting.setPlayer(this.player);
    this.enemies = this.physics.add.group();
    this.pickups = createPickups(this);
    this.crates = createCrates(this, this.world.crateSpots);
    this.weapons = new WeaponSystem(this, this.player, { enemies: this.enemies, crates: this.crates });
    this.bullets = this.weapons.bullets;
    this.spawner = new Spawner(this, this.player, this.enemies, () => this.world.openCells);

    // --- physics wiring ---
    addEnemyColliders(this, this.enemies, this.player, this.world);
    this.physics.add.collider(this.player, this.world.layer);
    this.physics.add.collider(this.player, this.world.solids);
    this.physics.add.collider(this.player, this.crates);
    this.physics.add.collider(this.enemies, this.crates);

    // --- camera ---
    this.cameras.main.startFollow(this.player, true, 0.12, 0.12);

    // --- HUD + input ---
    this.scene.launch('Hud', { gameScene: this });
    this.hud = this.scene.get('Hud');
    this.bot = FLAGS.bot ? new Bot(this) : null;

    // --- events ---
    this.events.on('player:died', this.onPlayerDied, this);
    this.events.on('game:pause', () => { if (!this.scene.isPaused()) this.scene.pause(); });
    this.events.on('game:resume', () => { if (this.scene.isPaused()) this.scene.resume(); });
    this.events.once('shutdown', this.cleanup, this);

    audio.playMusic('night');
    if (audio.playLoop) audio.playLoop('ambience_night', { volume: 0.5 });

    // initial HUD state (after the HUD scene has created its listeners)
    this.time.delayedCall(80, () => {
      if (!this.player) return;
      this.events.emit('hud:hp', this.player.hp, this.player.maxHp);
      this.player.emitWeapon && this.player.emitWeapon();
      this.events.emit('hud:kills', 0);
      this.events.emit('hud:time', 0, 0);
      this.events.emit('hud:flashlight', false);
      this.events.emit('hud:message', 'Survive until sunrise');
    });
  }

  update(time, delta) {
    const dt = Math.min(delta, 50);
    if (!this.over) {
      this.elapsed += dt;
      this.progress = Phaser.Math.Clamp(this.elapsed / NIGHT_MS, 0, 1);
    }

    const im = this.hud && this.hud.inputManager;
    let input = { moveX: 0, moveY: 0, aimAngle: this.player.rotation, aimActive: false, firing: false };
    if (im && !this.over && this.player.alive) {
      im.update(this.player.x, this.player.y);
      input = im;
      if (im.consume('nextWeapon')) this.player.nextWeapon();
      if (im.consume('weapon1')) this.player.switchWeapon('shovel');
      if (im.consume('weapon2')) this.player.switchWeapon('handgun');
      if (im.consume('weapon3')) this.player.switchWeapon('shotgun');
      if (im.consume('flashlight')) this.player.toggleFlashlight();
      if (this.bot) input = this.bot.compute(dt);
    }

    this.player.update(dt, input);
    this.weapons.update(dt);
    if (!this.over) this.spawner.update(dt, this.elapsed);
    this.crateManager.update(dt);

    this.lighting.setProgress(this.progress);
    this.lighting.setFlashlight(!!(this.player.hasFlashlight && this.player.flashlightOn));
    this.lighting.setFlashlightAngle(this.player.rotation);
    this.lighting.update(time, dt);
    this.fog.setIntensity(1 - this.progress * 0.65);
    this.fog.update(time, dt);
    if (this.dawn) this.dawn.setProgress(this.progress);

    if (!this.over) {
      this.events.emit('hud:time', this.elapsed, this.progress);
      if (this.progress >= 1) this.onVictory();
    }
  }

  onPlayerDied() {
    if (this.over) return;
    this.over = true;
    this.spawner.stop();
    this.cameras.main.shake(300, 0.01);
    this.cameras.main.zoomTo(1.25, 1600, 'Sine.easeInOut');
    this.time.delayedCall(1800, () => this.events.emit('game:over', { won: false, kills: this.player.kills, elapsedMs: this.elapsed }));
  }

  onVictory() {
    if (this.over) return;
    this.over = true;
    this.spawner.stop();
    audio.play('dawn');
    this.events.emit('hud:message', 'The sun rises. You survived.');
    // enemies crumble in the daylight
    this.enemies.getChildren().slice().forEach((e, i) => {
      this.time.delayedCall(100 + i * 40, () => { if (e.active && !e.dead && e.die) e.die(); });
    });
    this.time.delayedCall(2800, () => this.events.emit('game:over', { won: true, kills: this.player.kills, elapsedMs: this.elapsed }));
  }

  cleanup() {
    if (audio.stopLoop) audio.stopLoop('ambience_night');
    this.spawner && this.spawner.stop();
    this.weapons && this.weapons.destroy && this.weapons.destroy();
    this.crateManager && this.crateManager.destroy && this.crateManager.destroy();
    this.lighting && this.lighting.destroy();
    this.fog && this.fog.destroy();
    DawnPipeline.detach && DawnPipeline.detach(this.cameras.main);
    this.world && this.world.destroy && this.world.destroy();
    this.events.off('player:died', this.onPlayerDied, this);
    this.events.off('game:pause');
    this.events.off('game:resume');
  }
}
