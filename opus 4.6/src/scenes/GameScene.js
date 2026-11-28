import Phaser from 'phaser';
import {
  GAME_WIDTH, GAME_HEIGHT, MAP_WIDTH, MAP_HEIGHT, TILE_SIZE,
  GAME_DURATION, ENEMY_DAMAGE, DEPTH, PLAYER_INVULN_MS
} from '../constants.js';
import { Player } from '../entities/Player.js';
import { Handgun } from '../weapons/Handgun.js';
import { Shotgun } from '../weapons/Shotgun.js';
import { MapGenerator } from '../systems/MapGenerator.js';
import { LightingSystem } from '../systems/LightingSystem.js';
import { SpawnSystem } from '../systems/SpawnSystem.js';
import { ParticleManager } from '../systems/ParticleManager.js';
import { InputManager } from '../systems/InputManager.js';
import { AudioManager } from '../systems/AudioManager.js';

export class GameScene extends Phaser.Scene {
  constructor() {
    super('Game');
  }

  create() {
    this.gameStartTime = this.time.now;
    this.kills = 0;
    this.gameOver = false;

    this.audioManager = new AudioManager(this);
    this.audioManager.init();
    const settings = this.registry.get('settings') || { sfxVolume: 0.7, musicVolume: 0.4 };
    this.audioManager.setSfxVolume(settings.sfxVolume);
    this.audioManager.setMusicVolume(settings.musicVolume);

    this.particleManager = new ParticleManager(this);
    this.inputManager = new InputManager(this);
    this.inputManager.init();

    const mapGen = new MapGenerator(this);
    const mapData = mapGen.generate();

    this.physics.world.setBounds(0, 0, MAP_WIDTH, MAP_HEIGHT);

    this.wallBodies = this.physics.add.staticGroup();
    for (let r = 0; r < mapGen.collisionGrid.length; r++) {
      for (let c = 0; c < mapGen.collisionGrid[r].length; c++) {
        if (mapGen.collisionGrid[r][c] === 1) {
          const wall = this.wallBodies.create(
            c * TILE_SIZE + TILE_SIZE / 2,
            r * TILE_SIZE + TILE_SIZE / 2,
            null
          );
          wall.setVisible(false);
          wall.body.setSize(TILE_SIZE, TILE_SIZE);
          wall.refreshBody();
        }
      }
    }

    for (const dec of mapData.decorations) {
      const sprite = this.add.image(dec.x, dec.y, dec.key);
      sprite.setDepth(DEPTH.OBJECTS);
    }

    for (const bld of mapData.buildings) {
      const sprite = this.add.image(bld.x, bld.y, bld.key);
      sprite.setDepth(DEPTH.OBJECTS);
      sprite.setDisplaySize(bld.w, bld.h);
    }

    this.torchSprites = [];
    for (const t of mapData.torches) {
      const sprite = this.add.image(t.x, t.y, 'torch');
      sprite.setDepth(DEPTH.OBJECTS);
      this.torchSprites.push(sprite);
    }

    this.crateSprites = this.physics.add.staticGroup();
    for (const c of mapData.crates) {
      const crate = this.crateSprites.create(c.x, c.y, 'crate');
      crate.setDepth(DEPTH.OBJECTS);
      crate.body.setSize(24, 24);
      crate.refreshBody();
    }

    this.pickups = this.physics.add.group();

    const startX = MAP_WIDTH / 2;
    const startY = MAP_HEIGHT / 2;
    this.player = new Player(this, startX, startY);

    this.bullets = this.physics.add.group({
      classType: Phaser.Physics.Arcade.Image,
      maxSize: 100,
      runChildUpdate: false,
    });

    this.enemies = this.physics.add.group({
      runChildUpdate: false,
    });

    this.spawnSystem = new SpawnSystem(this);
    this.spawnSystem.setSpawnPoints(mapData.spawnPoints);

    this.lightingSystem = new LightingSystem(this);
    this.lightingSystem.create();
    for (const t of mapData.torches) {
      this.lightingSystem.addTorch(t.x, t.y);
    }

    this.fogLayers = [];
    for (let i = 0; i < 3; i++) {
      const fog = this.add.tileSprite(0, 0, MAP_WIDTH, MAP_HEIGHT, 'fog');
      fog.setOrigin(0, 0);
      fog.setDepth(DEPTH.FOG + i);
      fog.setAlpha(0.3 - i * 0.08);
      fog.setScrollFactor(0.95 + i * 0.02);
      this.fogLayers.push(fog);
    }

    const cam = this.cameras.main;
    cam.setBounds(0, 0, MAP_WIDTH, MAP_HEIGHT);
    cam.startFollow(this.player.sprite, true, 0.08, 0.08);

    this.physics.add.collider(this.player.sprite, this.wallBodies);
    this.physics.add.collider(this.enemies, this.wallBodies);

    this.physics.add.overlap(this.bullets, this.enemies, this.bulletHitEnemy, null, this);
    this.physics.add.overlap(this.player.sprite, this.enemies, this.enemyHitPlayer, null, this);
    this.physics.add.overlap(this.player.sprite, this.crateSprites, this.playerHitCrate, null, this);
    this.physics.add.overlap(this.player.sprite, this.pickups, this.playerPickup, null, this);

    this.events.on('enemyKilled', () => {
      this.kills++;
    });

    this.scene.launch('HUD');
    this.hudScene = this.scene.get('HUD');

    this.audioManager.startMusic();

    this.torchFlickerTimer = 0;
  }

  update(time, delta) {
    if (this.gameOver) return;

    const elapsed = (time - this.gameStartTime) / 1000;
    const timeLeft = Math.max(0, GAME_DURATION - elapsed);

    this.inputManager.update();

    this.player.update(this.inputManager, time);

    if (this.inputManager.firing) {
      this.player.fire(time, this.enemies);
    }

    this.bullets.getChildren().forEach(bullet => {
      if (!bullet.active) return;
      if (time - bullet.born > bullet.lifespan) {
        bullet.setActive(false).setVisible(false);
        bullet.body.stop();
      }
    });

    this.enemies.getChildren().forEach(enemy => {
      if (enemy.active) {
        enemy.update(time, this.player.sprite.x, this.player.sprite.y);
      }
    });

    this.spawnSystem.update(
      time, elapsed,
      this.player.sprite.x, this.player.sprite.y,
      this.enemies
    );

    this.lightingSystem.update(
      this.player.sprite.x, this.player.sprite.y,
      this.player.aimAngle, this.player.hasFlashlight,
      elapsed
    );

    for (let i = 0; i < this.fogLayers.length; i++) {
      this.fogLayers[i].tilePositionX += (0.3 + i * 0.15) * (delta / 16);
      this.fogLayers[i].tilePositionY += (0.1 + i * 0.05) * (delta / 16);
    }

    if (time - this.torchFlickerTimer > 100) {
      this.torchFlickerTimer = time;
      for (const torch of this.torchSprites) {
        if (Math.random() < 0.5) {
          this.particleManager.torchFlicker(torch.x, torch.y);
        }
      }
    }

    if (this.hudScene && this.hudScene.scene.isActive()) {
      this.hudScene.updateHUD({
        health: this.player.health,
        maxHealth: this.player.maxHealth,
        weapon: this.player.weapon.name,
        ammo: this.player.weapon.ammo,
        maxAmmo: this.player.weapon.maxAmmo,
        timeLeft,
        kills: this.kills,
      });

      if (!this.inputManager.isMobile) {
        const pointer = this.input.activePointer;
        this.hudScene.updateCrosshair(pointer.x, pointer.y);
      }
    }

    if (!this.player.alive) {
      this.endGame(false, elapsed);
    }

    if (timeLeft <= 0) {
      this.endGame(true, elapsed);
    }
  }

  bulletHitEnemy(bulletSprite, enemySprite) {
    if (!bulletSprite.active || !enemySprite.active) return;
    const damage = bulletSprite.damage || 10;
    enemySprite.takeDamage(damage);
    this.particleManager.bloodSplat(enemySprite.x, enemySprite.y);

    bulletSprite.setActive(false).setVisible(false);
    bulletSprite.body.stop();
  }

  enemyHitPlayer(playerSprite, enemySprite) {
    if (!enemySprite.active || enemySprite.spawning) return;
    this.player.takeDamage(ENEMY_DAMAGE, this.time.now);
  }

  playerHitCrate(playerSprite, crateSprite) {
    if (!crateSprite.active) return;
    this.audioManager.play('crateBreak');
    this.particleManager.crateBreak(crateSprite.x, crateSprite.y);

    const roll = Math.random();
    let pickupKey, pickupType;
    if (roll < 0.25) {
      pickupKey = 'pickup_handgun';
      pickupType = 'handgun';
    } else if (roll < 0.4) {
      pickupKey = 'pickup_shotgun';
      pickupType = 'shotgun';
    } else if (roll < 0.5) {
      pickupKey = 'pickup_flashlight';
      pickupType = 'flashlight';
    } else if (roll < 0.7) {
      pickupKey = 'pickup_health';
      pickupType = 'health';
    } else {
      crateSprite.destroy();
      return;
    }

    const pickup = this.pickups.create(crateSprite.x, crateSprite.y, pickupKey);
    pickup.setDepth(DEPTH.OBJECTS);
    pickup.pickupType = pickupType;
    pickup.body.setSize(16, 16);

    this.tweens.add({
      targets: pickup,
      y: pickup.y - 5,
      duration: 500,
      yoyo: true,
      repeat: -1,
    });

    crateSprite.destroy();
  }

  playerPickup(playerSprite, pickupSprite) {
    if (!pickupSprite.active) return;

    this.audioManager.play('pickup');
    this.particleManager.pickupEffect(pickupSprite.x, pickupSprite.y);

    switch (pickupSprite.pickupType) {
      case 'handgun':
        this.player.addWeapon(Handgun);
        break;
      case 'shotgun':
        this.player.addWeapon(Shotgun);
        break;
      case 'flashlight':
        this.player.hasFlashlight = true;
        break;
      case 'health':
        this.player.heal(30);
        break;
    }

    pickupSprite.destroy();
  }

  endGame(won, elapsed) {
    if (this.gameOver) return;
    this.gameOver = true;

    this.audioManager.stopMusic();
    this.scene.stop('HUD');

    this.time.delayedCall(500, () => {
      if (won) {
        this.scene.start('Victory', { kills: this.kills });
      } else {
        this.scene.start('GameOver', { kills: this.kills, survived: elapsed });
      }
    });
  }

  shutdown() {
    this.audioManager.stopMusic();
    this.inputManager.destroy();
    this.lightingSystem.destroy();
  }
}
