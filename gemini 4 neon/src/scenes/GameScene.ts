import Phaser from 'phaser';
import {
  ASSET_KEYS,
  AUDIO_KEYS,
  DEPTH,
  EVENTS,
  GAME_HEIGHT,
  GAME_WIDTH,
  SURVIVE_DURATION_SEC,
} from '../config/constants';
import { Crate } from '../entities/Crate';
import { Enemy } from '../entities/Enemy';
import { EnemySpawner } from '../entities/EnemySpawner';
import { Pickup } from '../entities/Pickup';
import { Player } from '../entities/Player';
import { ParticleEffects } from '../fx/ParticleEffects';
import { getPhaseName, LightingController } from '../shaders/LightingPipeline';
import { audioManager } from '../systems/AudioManager';
import { InputManager } from '../systems/InputManager';
import { HUDState, LightSource, MapData, PickupType, RunStats, WeaponId } from '../types/game';
import { ProjectileSprite, WeaponSystem } from '../weapons/WeaponSystem';
import { FogLayer } from '../world/FogLayer';
import { isMapWalkable, MapGenerator } from '../world/MapGenerator';
import { VillageWorld } from '../world/VillageWorld';

const HUD_EMIT_INTERVAL_MS = 66; // ~15Hz

export class GameScene extends Phaser.Scene {
  private mapData!: MapData;
  private world!: VillageWorld;
  private lighting!: LightingController;
  private fogLayer!: FogLayer;
  private particles!: ParticleEffects;
  private inputManager!: InputManager;
  private player!: Player;
  private weaponSystem!: WeaponSystem;
  private spawner!: EnemySpawner;

  private enemiesGroup!: Phaser.Physics.Arcade.Group;
  private cratesGroup!: Phaser.Physics.Arcade.Group;
  private pickupsGroup!: Phaser.Physics.Arcade.Group;
  private crosshair?: Phaser.GameObjects.Image;

  private elapsedSec = 0;
  private hudEmitAccumMs = 0;
  private isPaused = false;
  private isEnding = false;
  private victoryRampProgress = 0;
  private isVictorySequence = false;

  private kills = 0;
  private zombiesKilled = 0;
  private skeletonsKilled = 0;
  private cratesBroken = 0;

  private readonly pickupLightBuffer: LightSource[] = [];

  // Bound event listeners for clean teardown
  private onTogglePauseEvent!: () => void;
  private onSelectWeaponEvent!: (weapon: WeaponId) => void;
  private onToggleFlashlightEvent!: () => void;
  private onQuitToMenuEvent!: () => void;

  constructor() {
    super({ key: 'GameScene' });
  }

  public create(): void {
    this.resetRunState();

    audioManager.init(this);
    audioManager.duckMusic(1.0);
    audioManager.playMusic(AUDIO_KEYS.MUSIC_NIGHT);

    // 1. Procedural village map & world
    this.mapData = MapGenerator.generate();
    this.world = new VillageWorld(this, this.mapData);

    this.physics.world.setBounds(0, 0, this.mapData.worldWidth, this.mapData.worldHeight);
    this.cameras.main.setBounds(0, 0, this.mapData.worldWidth, this.mapData.worldHeight);
    this.cameras.main.setBackgroundColor('#06080e');

    // 2. Player & smooth follow camera
    this.player = new Player(this, this.mapData.spawnX, this.mapData.spawnY);
    this.cameras.main.startFollow(this.player, true, 0.12, 0.12);

    // 3. Atmosphere: WebGL LightingPipeline + parallax FogLayer + Particles
    this.lighting = new LightingController(this, this.cameras.main);
    this.lighting.setStaticLights(this.world.getTorchLights());
    this.fogLayer = new FogLayer(this);
    this.particles = new ParticleEffects(this);

    // 4. Entity physics groups
    this.enemiesGroup = this.physics.add.group({ runChildUpdate: false });
    this.cratesGroup = this.physics.add.group({ immovable: true, runChildUpdate: false });
    this.pickupsGroup = this.physics.add.group({ runChildUpdate: false });

    // Spawn map crates
    for (const c of this.mapData.crates) {
      const crate = new Crate(this, c.x, c.y, c.guaranteedLoot);
      this.cratesGroup.add(crate);
    }

    // Spawn guaranteed flashlight landmark pickup
    const flashlightPickup = new Pickup(
      this,
      this.mapData.flashlightPos.x,
      this.mapData.flashlightPos.y,
      'flashlight'
    );
    this.pickupsGroup.add(flashlightPickup);

    // 5. Weapon System
    this.weaponSystem = new WeaponSystem(this, this.player, this.particles, {
      onMuzzleFlash: (x, y, radius, intensity) => {
        this.lighting.addMuzzleFlash(x, y, radius, intensity);
      },
      onScreenShake: (intensity) => {
        this.cameras.main.shake(105, intensity);
      },
      onPlaySfx: (key, opts) => {
        audioManager.playSfx(key, {
          volume: typeof opts?.volume === 'number' ? opts.volume : 1,
          rate: typeof opts?.rate === 'number' ? opts.rate : 1,
          detune: typeof opts?.detune === 'number' ? opts.detune : 0,
        });
      },
      onEnemyDamaged: (enemy, damage, knockX, knockY, angle) => {
        this.handleEnemyDamaged(enemy, damage, knockX, knockY, angle);
      },
      onCrateDamaged: (crate, damage) => {
        this.handleCrateDamaged(crate, damage);
      },
      onWeaponAutoSwitched: (weapon) => {
        this.particles.spawnFloatingText(
          this.player.x,
          this.player.y - 24,
          `OUT OF AMMO · ${weapon.toUpperCase()}`,
          '#ffb4a2'
        );
        this.emitHUDState();
      },
    });

    // 6. Enemy Spawner
    this.spawner = new EnemySpawner({
      scene: this,
      enemyGroup: this.enemiesGroup,
      isWalkable: (x, y) => isMapWalkable(this.mapData, x, y, 22),
      worldWidth: this.mapData.worldWidth,
      worldHeight: this.mapData.worldHeight,
      onEnemyEmerge: (x, y) => {
        this.particles.emitGroundEmerge(x, y);
        audioManager.playSfx(AUDIO_KEYS.SFX_EMERGE, { volume: 0.45, cooldownMs: 320 });
      },
    });

    // 7. Input Manager
    this.inputManager = new InputManager(this, {
      onSelectWeapon: (weapon) => this.selectWeapon(weapon),
      onCycleWeapon: (delta) => this.cycleWeapon(delta),
      onToggleFlashlight: () => this.toggleFlashlight(),
      onTogglePause: () => this.togglePause(),
      onTouchModeChange: () => {
        this.updateCrosshairVisibility();
        this.emitHUDState();
      },
    });

    // 8. Desktop Aiming Crosshair
    if (this.textures.exists(ASSET_KEYS.CROSSHAIR)) {
      this.crosshair = this.add
        .image(this.player.x + 80, this.player.y, ASSET_KEYS.CROSSHAIR)
        .setDepth(DEPTH.FLOATING_TEXT + 5)
        .setScale(0.9);
      this.updateCrosshairVisibility();
    }

    // 9. Physics Collisions & Overlaps
    this.setupPhysicsInteractions();

    // 10. Cross-scene HUD / UI events
    this.bindGameEvents();

    // Ensure HUDScene is running on top
    if (!this.scene.isActive('HUDScene')) {
      this.scene.launch('HUDScene');
    }
    this.scene.bringToTop('HUDScene');

    // Push initial HUD snapshot once HUDScene has created its listeners
    this.time.delayedCall(30, () => this.emitHUDState());
    this.emitHUDState();

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.handleShutdown, this);
  }

  public override update(time: number, delta: number): void {
    const dtMs = Math.min(50, delta);
    const dtSec = dtMs / 1000;

    if (this.isPaused) {
      this.updateCrosshairVisibility();
      return;
    }

    if (this.isEnding) {
      if (this.isVictorySequence) {
        this.victoryRampProgress = Math.min(1, this.victoryRampProgress + dtSec * 0.65);
        const progress = Phaser.Math.Linear(0.95, 1.0, this.victoryRampProgress);
        this.updateAtmosphere(dtSec, progress);
      }
      return;
    }

    // 1. Advance survival timer
    this.elapsedSec = Math.min(SURVIVE_DURATION_SEC, this.elapsedSec + dtSec);
    const timeProgress = Phaser.Math.Clamp(this.elapsedSec / SURVIVE_DURATION_SEC, 0, 1);

    if (this.elapsedSec >= SURVIVE_DURATION_SEC) {
      this.triggerVictorySequence();
      return;
    }

    // 2. Player movement & aiming
    const move = this.inputManager.getMoveVector();
    const aimAngle = this.inputManager.getAimAngle(
      this.player.x,
      this.player.y,
      this.cameras.main
    );
    this.player.updateMovement(move.x, move.y, aimAngle, dtSec);
    this.updateCrosshairPosition();

    // 3. Weapons & Projectiles
    const activeEnemies = this.enemiesGroup.getChildren() as Enemy[];
    const activeCrates = this.cratesGroup.getChildren() as Crate[];

    if (this.inputManager.isAttacking()) {
      const fired = this.weaponSystem.tryFire(time, activeEnemies, activeCrates);
      if (fired) {
        this.emitHUDState();
      }
    }
    this.weaponSystem.update(this.mapData.worldWidth, this.mapData.worldHeight);

    // 4. Enemy Spawner & AI updates
    this.spawner.update(
      dtMs,
      this.elapsedSec,
      this.player.x,
      this.player.y,
      this.cameras.main.worldView
    );

    for (let i = 0; i < activeEnemies.length; i++) {
      const enemy = activeEnemies[i];
      if (enemy.active) {
        enemy.updateEnemy(dtMs, this.player.x, this.player.y, activeEnemies);
      }
    }

    // 5. Pickup bobbing & glow updates
    const activePickups = this.pickupsGroup.getChildren() as Pickup[];
    for (let i = 0; i < activePickups.length; i++) {
      const pickup = activePickups[i];
      if (pickup.active) {
        pickup.updatePickup(time);
      }
    }

    // 6. Lighting & Fog
    this.updateAtmosphere(dtSec, timeProgress);

    // 7. Throttled HUD updates (~15Hz)
    this.hudEmitAccumMs += dtMs;
    if (this.hudEmitAccumMs >= HUD_EMIT_INTERVAL_MS) {
      this.hudEmitAccumMs = 0;
      this.emitHUDState();
    }
  }

  private resetRunState(): void {
    this.elapsedSec = 0;
    this.hudEmitAccumMs = 0;
    this.isPaused = false;
    this.isEnding = false;
    this.isVictorySequence = false;
    this.victoryRampProgress = 0;
    this.kills = 0;
    this.zombiesKilled = 0;
    this.skeletonsKilled = 0;
    this.cratesBroken = 0;
  }

  private setupPhysicsInteractions(): void {
    // Player vs world obstacles & crates
    this.physics.add.collider(this.player, this.world.obstacles);
    this.physics.add.collider(this.player, this.cratesGroup);

    // Enemies vs world obstacles, crates, and each other
    this.physics.add.collider(this.enemiesGroup, this.world.obstacles);
    this.physics.add.collider(this.enemiesGroup, this.cratesGroup);
    this.physics.add.collider(this.enemiesGroup, this.enemiesGroup);

    // Projectiles vs obstacles, crates, enemies
    this.physics.add.collider(
      this.weaponSystem.projectiles,
      this.world.obstacles,
      (projObj) => {
        this.weaponSystem.handleProjectileHitObstacle(projObj as ProjectileSprite);
      }
    );

    this.physics.add.overlap(
      this.weaponSystem.projectiles,
      this.cratesGroup,
      (projObj, crateObj) => {
        this.weaponSystem.handleProjectileHitCrate(
          projObj as ProjectileSprite,
          crateObj as Crate
        );
      }
    );

    this.physics.add.overlap(
      this.weaponSystem.projectiles,
      this.enemiesGroup,
      (projObj, enemyObj) => {
        this.weaponSystem.handleProjectileHitEnemy(
          projObj as ProjectileSprite,
          enemyObj as Enemy
        );
      }
    );

    // Player vs pickups
    this.physics.add.overlap(this.player, this.pickupsGroup, (_playerObj, pickupObj) => {
      this.handleCollectPickup(pickupObj as Pickup);
    });

    // Player vs enemies (contact damage)
    this.physics.add.overlap(this.player, this.enemiesGroup, (_playerObj, enemyObj) => {
      this.handleEnemyContactPlayer(enemyObj as Enemy);
    });
  }

  private bindGameEvents(): void {
    this.onTogglePauseEvent = () => this.togglePause();
    this.onSelectWeaponEvent = (weapon: WeaponId) => this.selectWeapon(weapon);
    this.onToggleFlashlightEvent = () => this.toggleFlashlight();
    this.onQuitToMenuEvent = () => this.quitToMainMenu();

    this.game.events.on(EVENTS.TOGGLE_PAUSE, this.onTogglePauseEvent);
    this.game.events.on(EVENTS.SELECT_WEAPON, this.onSelectWeaponEvent);
    this.game.events.on(EVENTS.TOGGLE_FLASHLIGHT, this.onToggleFlashlightEvent);
    this.game.events.on(EVENTS.QUIT_TO_MENU, this.onQuitToMenuEvent);
  }

  private handleEnemyDamaged(
    enemy: Enemy,
    damage: number,
    knockX: number,
    knockY: number,
    angle: number
  ): void {
    if (!enemy.active || enemy.state !== 'chasing') {
      return;
    }

    const died = enemy.takeDamage(damage, knockX, knockY);
    const isSkeleton = enemy.enemyType === 'skeleton';

    if (died) {
      this.kills++;
      if (isSkeleton) {
        this.skeletonsKilled++;
        this.particles.emitSkeletonDeath(enemy.x, enemy.y);
        audioManager.playSfx(AUDIO_KEYS.SFX_SKELETON_DIE, { cooldownMs: 55 });
      } else {
        this.zombiesKilled++;
        this.particles.emitZombieDeath(enemy.x, enemy.y);
        audioManager.playSfx(AUDIO_KEYS.SFX_ZOMBIE_DIE, { cooldownMs: 55 });
      }

      enemy.destroy();
      this.emitHUDState();
    } else {
      if (isSkeleton) {
        this.particles.emitSkeletonHit(enemy.x, enemy.y, angle);
        audioManager.playSfx(AUDIO_KEYS.SFX_SKELETON_HIT, { cooldownMs: 45 });
      } else {
        this.particles.emitZombieHit(enemy.x, enemy.y, angle);
        audioManager.playSfx(AUDIO_KEYS.SFX_ZOMBIE_HIT, { cooldownMs: 45 });
      }
    }
  }

  private handleCrateDamaged(crate: Crate, damage: number): void {
    if (!crate.active || crate.isBroken) {
      return;
    }

    const broke = crate.takeDamage(damage);
    if (broke) {
      const cx = crate.x;
      const cy = crate.y;
      const guaranteed = crate.guaranteedLoot;

      this.cratesBroken++;
      this.particles.emitCrateBreak(cx, cy);
      audioManager.playSfx(AUDIO_KEYS.SFX_CRATE_BREAK, { cooldownMs: 40 });
      crate.destroy();

      const loot = guaranteed ?? this.rollCrateLoot();
      if (loot) {
        const pickup = new Pickup(this, cx, cy, loot);
        this.pickupsGroup.add(pickup);
      }

      this.emitHUDState();
    } else {
      this.particles.emitCrateHit(crate.x, crate.y);
      audioManager.playSfx(AUDIO_KEYS.SFX_CRATE_HIT, { cooldownMs: 50 });
    }
  }

  private rollCrateLoot(): PickupType {
    // Backup flashlight guarantee if player hasn't found it after 90s
    if (
      !this.player.hasFlashlight &&
      this.elapsedSec >= 90 &&
      !this.hasActivePickupOfType('flashlight')
    ) {
      return 'flashlight';
    }

    const pool: Array<{ type: PickupType; weight: number }> = [];

    if (!this.player.unlockedWeapons.handgun && !this.hasActivePickupOfType('handgun')) {
      pool.push({ type: 'handgun', weight: 46 });
    }

    if (
      !this.player.unlockedWeapons.shotgun &&
      this.elapsedSec >= 20 &&
      !this.hasActivePickupOfType('shotgun')
    ) {
      pool.push({ type: 'shotgun', weight: 32 });
    }

    if (this.player.unlockedWeapons.handgun) {
      pool.push({ type: 'ammo_handgun', weight: 32 });
    }

    if (this.player.unlockedWeapons.shotgun) {
      pool.push({ type: 'ammo_shotgun', weight: 28 });
    }

    // Medkit scales dynamically with player health
    const hpRatio = this.player.hp / this.player.maxHp;
    const medWeight = hpRatio <= 0.45 ? 46 : hpRatio <= 0.75 ? 28 : 14;
    pool.push({ type: 'medkit', weight: medWeight });

    // If neither gun is unlocked yet, still allow ammo/handgun fallback
    if (pool.length <= 1) {
      pool.push({ type: 'handgun', weight: 40 });
    }

    let totalWeight = 0;
    for (const item of pool) {
      totalWeight += item.weight;
    }

    let r = Math.random() * totalWeight;
    for (const item of pool) {
      r -= item.weight;
      if (r <= 0) {
        return item.type;
      }
    }

    return pool[pool.length - 1].type;
  }

  private hasActivePickupOfType(type: PickupType): boolean {
    const pickups = this.pickupsGroup.getChildren() as Pickup[];
    for (let i = 0; i < pickups.length; i++) {
      if (pickups[i].active && pickups[i].pickupType === type) {
        return true;
      }
    }
    return false;
  }

  private handleCollectPickup(pickup: Pickup): void {
    if (!pickup.active || this.isEnding || this.isPaused) {
      return;
    }

    const result = this.player.addWeaponOrAmmo(pickup.pickupType);
    const tint = pickup.getTintColor();

    if (result.isMedkit) {
      audioManager.playSfx(AUDIO_KEYS.SFX_MEDKIT);
    } else if (result.isFlashlight) {
      audioManager.playSfx(AUDIO_KEYS.SFX_FLASHLIGHT);
    } else {
      audioManager.playSfx(AUDIO_KEYS.SFX_PICKUP);
    }

    this.particles.emitPickupSparkle(pickup.x, pickup.y, tint);
    this.particles.spawnFloatingText(pickup.x, pickup.y - 10, result.label, result.color);

    pickup.destroy();
    this.emitHUDState();
  }

  private handleEnemyContactPlayer(enemy: Enemy): void {
    if (this.isEnding || this.isPaused || !enemy.active || this.player.isDead()) {
      return;
    }

    const now = this.time.now;
    if (!enemy.canAttack(now)) {
      return;
    }

    const angle = Math.atan2(this.player.y - enemy.y, this.player.x - enemy.x);
    const knockX = Math.cos(angle) * 260;
    const knockY = Math.sin(angle) * 260;

    const damaged = this.player.takeDamage(enemy.contactDamage, knockX, knockY, now);
    if (!damaged) {
      return;
    }

    enemy.markAttacked(now);
    this.lighting.triggerDamageFlash(0.88);
    this.cameras.main.shake(150, 0.01);
    audioManager.playSfx(AUDIO_KEYS.SFX_PLAYER_HURT, { cooldownMs: 120 });
    this.emitHUDState();

    if (this.player.isDead()) {
      this.triggerGameOverSequence();
    }
  }

  private selectWeapon(weapon: WeaponId): void {
    if (this.isPaused || this.isEnding) return;
    if (this.player.setWeapon(weapon)) {
      audioManager.playSfx(AUDIO_KEYS.SFX_UI_CLICK, { volume: 0.6 });
      this.emitHUDState();
    }
  }

  private cycleWeapon(delta: 1 | -1): void {
    if (this.isPaused || this.isEnding) return;
    const prev = this.player.activeWeapon;
    const next = this.player.cycleWeapon(delta);
    if (next !== prev) {
      audioManager.playSfx(AUDIO_KEYS.SFX_UI_CLICK, { volume: 0.6 });
      this.emitHUDState();
    }
  }

  private toggleFlashlight(): void {
    if (this.isPaused || this.isEnding) return;
    if (!this.player.hasFlashlight) {
      this.particles.spawnFloatingText(
        this.player.x,
        this.player.y - 24,
        'FIND FLASHLIGHT IN VILLAGE',
        '#7ce8ff'
      );
      return;
    }
    this.player.toggleFlashlight();
    audioManager.playSfx(AUDIO_KEYS.SFX_FLASHLIGHT);
    this.emitHUDState();
  }

  private togglePause(): void {
    if (this.isEnding) return;
    // Do not unpause if SettingsScene is currently open on top
    if (this.scene.isActive('SettingsScene')) return;

    this.isPaused = !this.isPaused;
    if (this.isPaused) {
      this.physics.world.pause();
      this.inputManager.resetInputs();
      audioManager.duckMusic(0.35);
    } else {
      this.physics.world.resume();
      audioManager.duckMusic(1.0);
    }

    this.updateCrosshairVisibility();
    this.emitHUDState();
  }

  private quitToMainMenu(): void {
    this.scene.stop('SettingsScene');
    this.scene.stop('HUDScene');
    this.scene.start('MainMenuScene');
  }

  private triggerVictorySequence(): void {
    if (this.isEnding) return;
    this.isEnding = true;
    this.isVictorySequence = true;
    this.victoryRampProgress = 0;

    this.player.setVelocity(0, 0);
    this.inputManager.resetInputs();
    this.updateCrosshairVisibility();

    audioManager.duckMusic(0.45);
    audioManager.playSfx(AUDIO_KEYS.SFX_VICTORY);

    // Disintegrate all remaining enemies in golden sunrise light
    const enemies = [...(this.enemiesGroup.getChildren() as Enemy[])];
    for (const enemy of enemies) {
      if (enemy.active) {
        this.particles.emitSunriseDisintegrate(enemy.x, enemy.y);
        enemy.destroy();
      }
    }

    // Golden "DAWN BREAKS!" banner
    const banner = this.add
      .text(GAME_WIDTH * 0.5, GAME_HEIGHT * 0.42, 'DAWN BREAKS!', {
        fontFamily: '"Georgia", "Times New Roman", serif',
        fontSize: '74px',
        fontStyle: 'bold',
        color: '#fff4c4',
        stroke: '#593106',
        strokeThickness: 8,
        shadow: {
          offsetX: 0,
          offsetY: 0,
          color: '#ffb703',
          blur: 28,
          fill: true,
        },
      })
      .setOrigin(0.5)
      .setScrollFactor(0)
      .setDepth(DEPTH.FLOATING_TEXT + 20)
      .setAlpha(0)
      .setScale(0.85);

    this.tweens.add({
      targets: banner,
      alpha: 1,
      scaleX: 1.05,
      scaleY: 1.05,
      duration: 650,
      ease: 'Back.Out',
    });

    this.emitHUDState();

    this.time.delayedCall(2400, () => {
      const stats = this.buildRunStats(true);
      this.scene.stop('SettingsScene');
      this.scene.stop('HUDScene');
      this.scene.start('EndScene', stats);
    });
  }

  private triggerGameOverSequence(): void {
    if (this.isEnding) return;
    this.isEnding = true;

    this.player.setVelocity(0, 0);
    this.player.setTint(0x991b1b);
    this.inputManager.resetInputs();
    this.updateCrosshairVisibility();

    audioManager.duckMusic(0.3);
    audioManager.playSfx(AUDIO_KEYS.SFX_GAMEOVER);

    this.cameras.main.fadeOut(1250, 12, 4, 6);

    this.time.delayedCall(1350, () => {
      const stats = this.buildRunStats(false);
      this.scene.stop('SettingsScene');
      this.scene.stop('HUDScene');
      this.scene.start('EndScene', stats);
    });
  }

  private buildRunStats(victory: boolean): RunStats {
    return {
      victory,
      survivedSec: victory ? SURVIVE_DURATION_SEC : Math.floor(this.elapsedSec),
      totalDurationSec: SURVIVE_DURATION_SEC,
      kills: this.kills,
      zombiesKilled: this.zombiesKilled,
      skeletonsKilled: this.skeletonsKilled,
      cratesBroken: this.cratesBroken,
      foundFlashlight: this.player.hasFlashlight,
    };
  }

  private updateAtmosphere(dtSec: number, timeProgress: number): void {
    this.pickupLightBuffer.length = 0;
    const pickups = this.pickupsGroup.getChildren() as Pickup[];
    for (let i = 0; i < pickups.length; i++) {
      const p = pickups[i];
      if (!p.active) continue;
      const info = p.getLightInfo();
      // Normalize 0..255 RGB to 0..1 for WebGL shader
      this.pickupLightBuffer.push({
        ...info,
        r: info.r > 1 ? info.r / 255 : info.r,
        g: info.g > 1 ? info.g / 255 : info.g,
        b: info.b > 1 ? info.b / 255 : info.b,
      });
    }

    this.lighting.update(dtSec, {
      timeProgress,
      playerX: this.player.x,
      playerY: this.player.y,
      flashlightEnabled: this.player.hasFlashlight && this.player.flashlightOn,
      flashlightDirX: Math.cos(this.player.aimAngle),
      flashlightDirY: Math.sin(this.player.aimAngle),
      extraLights: this.pickupLightBuffer,
    });

    this.fogLayer.update(
      dtSec,
      this.cameras.main.scrollX,
      this.cameras.main.scrollY,
      timeProgress
    );
  }

  private updateCrosshairVisibility(): void {
    if (!this.crosshair) return;
    const show = !this.inputManager.isTouchMode() && !this.isPaused && !this.isEnding;
    this.crosshair.setVisible(show);
  }

  private updateCrosshairPosition(): void {
    if (!this.crosshair || !this.crosshair.visible) return;
    const pointer = this.input.activePointer;
    if (pointer) {
      const wp = this.cameras.main.getWorldPoint(pointer.x, pointer.y);
      this.crosshair.setPosition(wp.x, wp.y);
    }
  }

  private emitHUDState(): void {
    const progress = Phaser.Math.Clamp(this.elapsedSec / SURVIVE_DURATION_SEC, 0, 1);
    const state: HUDState = {
      hp: Math.ceil(this.player.hp),
      maxHp: this.player.maxHp,
      timeRemainingSec: Math.max(0, Math.ceil(SURVIVE_DURATION_SEC - this.elapsedSec)),
      totalDurationSec: SURVIVE_DURATION_SEC,
      phaseName: getPhaseName(progress),
      activeWeapon: this.player.activeWeapon,
      unlockedWeapons: { ...this.player.unlockedWeapons },
      ammo: { ...this.player.ammo },
      hasFlashlight: this.player.hasFlashlight,
      flashlightOn: this.player.flashlightOn,
      kills: this.kills,
      cratesBroken: this.cratesBroken,
      isPaused: this.isPaused,
      isTouchDevice: this.inputManager.isTouchMode(),
    };

    this.game.events.emit(EVENTS.HUD_UPDATE, state);
  }

  private handleShutdown(): void {
    this.game.events.off(EVENTS.TOGGLE_PAUSE, this.onTogglePauseEvent);
    this.game.events.off(EVENTS.SELECT_WEAPON, this.onSelectWeaponEvent);
    this.game.events.off(EVENTS.TOGGLE_FLASHLIGHT, this.onToggleFlashlightEvent);
    this.game.events.off(EVENTS.QUIT_TO_MENU, this.onQuitToMenuEvent);

    audioManager.duckMusic(1.0);

    this.inputManager?.destroy();
    this.fogLayer?.destroy();
    this.world?.destroy();
    this.lighting?.destroy();
    this.particles?.destroy();
  }
}
