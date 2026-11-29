import Phaser from 'phaser';
import { WORLD_W, WORLD_H, DEPTH, PLAYER, RUN, SPAWN } from '../config';
import { EV } from '../core/Events';
import type { RunStats } from '../core/Events';
import type { MapData } from '../core/types';
import { Rng } from '../core/Rng';
import { SettingsStore } from '../core/Settings';
import { audio } from '../core/AudioBus';
import { Platform } from '../core/Platform';
import { InputManager } from '../core/InputManager';
import { generateMap } from '../world/MapGen';
import { WorldRenderer } from '../world/WorldRenderer';
import { Player } from '../entities/Player';
import { EnemyManager } from '../entities/EnemyManager';
import { PickupManager } from '../entities/PickupManager';
import { WeaponManager } from '../weapons/WeaponManager';
import { Projectiles } from '../weapons/Projectiles';
import { ParticleFX } from '../fx/Particles';
import { Lighting } from '../fx/Lighting';
import { Fog } from '../fx/Fog';
import { DayCycle } from '../fx/DayCycle';
import { ColorGrade } from '../fx/ColorGrade';

/**
 * The run. Owns every system, builds them in dependency order, and drives one update
 * pass per frame. Systems never reach into each other except through the public fields
 * here and the events in core/Events.ts.
 *
 * This file is the integration point — it is owned by the lead, not by the feature agents.
 */
export class GameScene extends Phaser.Scene {
  seed = 0;
  rng!: Rng;
  map!: MapData;

  // Systems, in build order.
  fx!: ParticleFX;
  lighting!: Lighting;
  world!: WorldRenderer;
  player!: Player;
  /** Named `controls` because Phaser.Scene already owns `input`. */
  controls!: InputManager;
  projectiles!: Projectiles;
  weapons!: WeaponManager;
  enemies!: EnemyManager;
  pickups!: PickupManager;
  day!: DayCycle;
  fog!: Fog;
  grade!: ColorGrade;

  ended = false;
  private won = false;
  private shakeUntil = 0;
  private crosshair: Phaser.GameObjects.Image | null = null;
  private surgesFired = new Set<number>();
  private lowHealthLoop = false;

  stats: RunStats = {
    kills: 0, survived: 0, score: 0, cratesBroken: 0, shotsFired: 0, won: false,
  };

  constructor() { super('GameScene'); }

  create(data?: { seed?: number }): void {
    this.ended = false;
    this.won = false;
    this.surgesFired.clear();
    this.lowHealthLoop = false;
    this.stats = { kills: 0, survived: 0, score: 0, cratesBroken: 0, shotsFired: 0, won: false };

    const urlSeed = Number(new URLSearchParams(location.search).get('seed'));
    this.seed = (
      data?.seed
      ?? (Number.isFinite(urlSeed) && urlSeed !== 0 ? urlSeed : null)
      ?? (Math.random() * 0xffffffff)
    ) >>> 0;
    this.rng = new Rng(this.seed);
    this.map = generateMap(this.seed);

    this.physics.world.setBounds(0, 0, WORLD_W, WORLD_H);
    this.cameras.main.setBounds(0, 0, WORLD_W, WORLD_H);
    this.cameras.main.setBackgroundColor(0x0a1020);
    this.cameras.main.roundPixels = true;

    // Order matters: fx and lighting are needed while the world is built (torches),
    // the player before anything that chases it.
    this.fx = new ParticleFX(this); this.fx.create();
    this.lighting = new Lighting(this); this.lighting.create();
    this.world = new WorldRenderer(this); this.world.create(this.map);

    this.player = new Player(this, this.map.playerSpawn.x, this.map.playerSpawn.y);
    this.controls = new InputManager(this); this.controls.create();

    this.projectiles = new Projectiles(this); this.projectiles.create();
    this.weapons = new WeaponManager(this); this.weapons.create();
    this.enemies = new EnemyManager(this); this.enemies.create();
    this.pickups = new PickupManager(this); this.pickups.create();

    this.day = new DayCycle(this); this.day.create();
    this.fog = new Fog(this); this.fog.create();
    this.grade = new ColorGrade(this); this.grade.create();

    this.physics.add.collider(this.player, this.world.solids);
    this.physics.add.collider(this.enemies.group, this.world.solids);
    this.physics.add.collider(this.player, this.pickups.crates);
    this.physics.add.collider(this.enemies.group, this.pickups.crates);

    const cam = this.cameras.main;
    cam.startFollow(this.player, true, 0.14, 0.14);
    cam.setDeadzone(60, 40);

    if (!Platform.useTouchControls) {
      this.crosshair = this.add.image(0, 0, 'crosshair')
        .setDepth(DEPTH.UI).setScrollFactor(0).setAlpha(0.9);
      this.input.setDefaultCursor('none');
      this.input.on('pointermove', () => this.controls.markPointerMoved());
    }

    this.scene.launch('HudScene');
    this.scene.bringToTop('HudScene');

    this.wireEvents();

    cam.fadeIn(900, 0, 0, 0);
    // HudScene is launched above but its listeners are not bound until its own
    // create() runs, so defer the opening line by a tick or it is dropped.
    this.time.delayedCall(0, () =>
      this.events.emit(EV.HUD_MESSAGE, 'SURVIVE UNTIL DAWN', 3200));

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.shutdownRun, this);
  }

  private wireEvents(): void {
    this.events.on(EV.SHAKE, (intensity: number, durationMs: number) => {
      if (!SettingsStore.get().screenShake) return;
      const now = this.time.now;
      if (now < this.shakeUntil && intensity < 0.01) return;
      this.shakeUntil = now + durationMs;
      this.cameras.main.shake(durationMs, intensity, true);
    });

    this.events.on(EV.LIGHT_PULSE, (
      x: number, y: number, radius: number, color: number, durationMs: number, intensity = 1,
    ) => this.lighting.pulse(x, y, radius, color, durationMs, intensity));

    this.events.on(EV.ENEMY_KILLED, (_t: string, _x: number, _y: number, score: number) => {
      this.stats.kills++;
      this.stats.score += score;
    });

    this.events.on(EV.CRATE_BROKEN, () => { this.stats.cratesBroken++; });
    this.events.on(EV.WEAPON_FIRED, () => { this.stats.shotsFired++; });
    this.events.on(EV.PLAYER_DIED, () => this.lose());

    this.events.on(EV.DAWN_STARTED, () => { this.fx.sunriseBloom(); });
  }

  /** Pause into the pause overlay. */
  togglePause(): void {
    if (this.ended) return;
    if (this.scene.isActive('PauseScene')) return;
    this.scene.pause();
    this.scene.pause('HudScene');
    this.scene.launch('PauseScene');
    this.scene.bringToTop('PauseScene');
  }

  resumeFromPause(): void {
    this.scene.resume();
    this.scene.resume('HudScene');
  }

  win(): void {
    if (this.ended) return;
    this.ended = true;
    this.won = true;
    this.stats.won = true;
    this.stats.survived = RUN.duration;
    this.enemies.stopSpawning();
    this.enemies.wipeWithSunlight();
    audio().stopMusic(1600);
    audio().stopAllLoops();
    audio().play('victory_sting', { volume: 0.95 });
    this.fx.sunriseBloom();
    this.finish();
  }

  lose(): void {
    if (this.ended) return;
    this.ended = true;
    this.won = false;
    this.stats.won = false;
    this.stats.survived = Math.round(this.day.elapsed);
    this.enemies.stopSpawning();
    audio().stopMusic(1200);
    audio().stopAllLoops();
    audio().play('defeat_sting', { volume: 0.9 });
    this.cameras.main.shake(700, 0.012);
    this.finish();
  }

  private finish(): void {
    this.registry.set('runStats', this.stats);
    this.registry.set('lastSeed', this.seed);
    this.time.delayedCall(this.won ? 2400 : 2000, () => {
      this.cameras.main.fadeOut(900, 0, 0, 0);
      this.time.delayedCall(950, () => {
        this.scene.stop('HudScene');
        this.scene.start('ResultScene', { stats: this.stats });
      });
    });
  }

  override update(time: number, delta: number): void {
    // Clamp dt so a tab-switch or a long GC pause can't teleport the horde into you.
    const dt = Math.min(delta, 50) / 1000;

    this.controls.update();

    if (!this.ended) {
      if (this.controls.pausePressed) { this.togglePause(); return; }
      if (this.controls.flashPressed) {
        this.player.toggleFlashlight();
        this.lighting.setFlashlight(this.player.hasFlashlight && this.player.flashlightOn);
      }
      if (this.controls.swapPressed) this.weapons.cycle(this.controls.swapDir);
    }

    this.player.tick(dt);
    this.weapons.update(time, dt);
    this.projectiles.update(time, dt);
    this.enemies.update(time, dt);
    this.pickups.update(time, dt);
    this.world.update(time, dt);
    this.day.update(time, dt);

    // Lights follow the player.
    this.lighting.playerLight.x = this.player.x;
    this.lighting.playerLight.y = this.player.y;
    this.lighting.playerLight.radius =
      PLAYER.lightRadius * (this.player.flashlightOn ? 0.8 : 1);
    this.lighting.setFlashlightAngle(this.player.facing);
    this.lighting.setFlashlight(this.player.hasFlashlight && this.player.flashlightOn && this.player.alive);

    this.fog.setDensity(this.day.fogScale);
    this.fog.update(time, dt);
    this.grade.setDawn(this.day.dawnAmount);
    this.grade.update(time, dt);
    this.lighting.update(time, dt);
    this.fx.update(time, dt);

    audio().setListener(this.player.x, this.player.y);

    this.checkSurges();
    this.updateLowHealthAudio();

    if (this.crosshair) {
      const p = this.input.activePointer;
      this.crosshair.setPosition(p.x, p.y);
    }
  }

  private checkSurges(): void {
    const t = this.day.elapsed;
    SPAWN.surgeTimes.forEach((st, i) => {
      if (t >= st && !this.surgesFired.has(i)) {
        this.surgesFired.add(i);
        this.events.emit(EV.WAVE_SURGE, i);
        audio().play('wave_warn', { volume: 0.7 });
        this.events.emit(EV.HUD_MESSAGE, 'THEY ARE COMING', 2200, 0xd8434f);
      }
    });
  }

  private updateLowHealthAudio(): void {
    const low = this.player.alive && this.player.hp / this.player.maxHp < 0.3;
    if (low && !this.lowHealthLoop) {
      this.lowHealthLoop = true;
      audio().loop('heartbeat', 0.5);
    } else if (!low && this.lowHealthLoop) {
      this.lowHealthLoop = false;
      audio().stopLoop('heartbeat', 600);
    }
  }

  private shutdownRun(): void {
    this.input.setDefaultCursor('default');
    // Teardown runs while Phaser is already dismantling the scene, so a system that
    // trips over a half-destroyed object must not prevent the rest from cleaning up
    // or stop the player reaching the results screen.
    const safely = (label: string, fn?: () => void): void => {
      try { fn?.(); } catch (err) { console.warn(`[OPG] ${label} teardown failed:`, err); }
    };
    safely('controls', () => this.controls?.destroy());
    safely('enemies', () => this.enemies?.destroy());
    safely('pickups', () => this.pickups?.destroy());
    safely('weapons', () => this.weapons?.destroy());
    safely('projectiles', () => this.projectiles?.destroy());
    safely('world', () => this.world?.destroy());
    safely('fog', () => this.fog?.destroy());
    safely('lighting', () => this.lighting?.destroy());
    safely('grade', () => this.grade?.destroy());
    safely('fx', () => this.fx?.destroy());
    safely('audio', () => audio().stopAllLoops());
  }
}
