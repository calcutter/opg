import { CONFIG } from '../config';
import { AudioManager } from '../audio/AudioManager';
import { ParticleSystem } from '../systems/ParticleSystem';
import { LightingSystem } from '../systems/LightingSystem';
import { MapGenerator, MapData } from '../world/MapGenerator';
import { Player } from '../entities/Player';
import { HordeManager } from '../entities/HordeManager';
import { Crate, DropType } from '../entities/Crate';
import { Enemy } from '../entities/Enemy';
import { HUD } from '../ui/HUD';
import { VirtualJoystick } from '../ui/VirtualJoystick';

export class GameScene extends Phaser.Scene {
  public player!: Player;
  private mapData!: MapData;
  private lighting!: LightingSystem;
  private particles!: ParticleSystem;
  private horde!: HordeManager;
  private hud!: HUD;
  private joystick!: VirtualJoystick;

  public pickupsGroup!: Phaser.Physics.Arcade.Group;
  private crosshair!: Phaser.GameObjects.Image;

  private survivalTimer: number = CONFIG.SURVIVAL_TIME_SECONDS;
  private gameEnded: boolean = false;
  private cursors!: Phaser.Types.Input.Keyboard.CursorKeys;
  private wasd!: {
    W: Phaser.Input.Keyboard.Key;
    A: Phaser.Input.Keyboard.Key;
    S: Phaser.Input.Keyboard.Key;
    D: Phaser.Input.Keyboard.Key;
    ONE: Phaser.Input.Keyboard.Key;
    TWO: Phaser.Input.Keyboard.Key;
    THREE: Phaser.Input.Keyboard.Key;
    Q: Phaser.Input.Keyboard.Key;
    E: Phaser.Input.Keyboard.Key;
    SPACE: Phaser.Input.Keyboard.Key;
    ESC: Phaser.Input.Keyboard.Key;
  };

  constructor() {
    super('GameScene');
  }

  create() {
    this.gameEnded = false;
    this.survivalTimer = CONFIG.SURVIVAL_TIME_SECONDS;

    const audio = AudioManager.getInstance();
    audio.init(this);
    audio.playMusic('music_survivor');

    // 1. Systems
    this.particles = new ParticleSystem(this);
    this.lighting = new LightingSystem(this);

    // 2. Map Generation
    const mapGen = new MapGenerator(this, this.lighting);
    this.mapData = mapGen.generate();

    // 3. World bounds and Camera
    this.physics.world.setBounds(0, 0, CONFIG.MAP_WIDTH, CONFIG.MAP_HEIGHT);
    this.cameras.main.setBounds(0, 0, CONFIG.MAP_WIDTH, CONFIG.MAP_HEIGHT);

    // 4. Player
    this.player = new Player(this, this.mapData.spawnX, this.mapData.spawnY, this.particles);
    this.cameras.main.startFollow(this.player.sprite, true, 0.08, 0.08);

    // Obstacle Collisions
    this.physics.add.collider(this.player.sprite, this.mapData.obstacles);

    // Crate Collisions
    const crateSprites = this.mapData.crates.map(c => c.sprite);
    this.physics.add.collider(this.player.sprite, crateSprites);

    // 5. Pickups Group
    this.pickupsGroup = this.physics.add.group();
    this.physics.add.overlap(this.player.sprite, this.pickupsGroup, this.handlePickupOverlap, undefined, this);

    // 6. Horde Manager
    this.horde = new HordeManager(this, this.particles);

    // 7. Bullet Collisions
    // Bullet with Obstacles
    this.physics.add.collider(this.player.weapons.bulletsGroup, this.mapData.obstacles, (bulletObj) => {
      const b = bulletObj as Phaser.Physics.Arcade.Sprite;
      this.particles.emitSparks(b.x, b.y, 4);
      b.destroy();
    });

    // Bullet with Crates
    this.physics.add.overlap(this.player.weapons.bulletsGroup, crateSprites, (bulletObj, crateObj) => {
      const b = bulletObj as Phaser.Physics.Arcade.Sprite;
      const cSprite = crateObj as Phaser.Physics.Arcade.Sprite;
      const crateInstance = cSprite.getData('crateInstance') as Crate;
      if (crateInstance && !crateInstance.isBroken) {
        crateInstance.takeDamage(b.getData('damage') || 25, this.particles);
      }
      b.destroy();
    });

    // 8. HUD & UI
    this.hud = new HUD(this);
    this.joystick = new VirtualJoystick(this);

    // Check joystick preference from settings
    const joyPref = localStorage.getItem('opg_joystick_mode');
    if (joyPref === 'ALWAYS ON') {
      this.joystick.setVisible(true);
    } else if (joyPref === 'OFF') {
      this.joystick.setVisible(false);
    }

    this.joystick.onWeaponSwitch = () => {
      this.player.weapons.nextWeapon();
    };

    // 9. Input & Controls
    this.setupDesktopInputs();

    // Custom crosshair
    this.crosshair = this.add.image(0, 0, 'crosshair').setDepth(60).setAlpha(0.85);

    // Camera fade in
    this.cameras.main.fadeIn(400, 0, 0, 0);
  }

  private setupDesktopInputs() {
    this.cursors = this.input.keyboard!.createCursorKeys();
    this.wasd = {
      W: this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.W),
      A: this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.A),
      S: this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.S),
      D: this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.D),
      ONE: this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.ONE),
      TWO: this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.TWO),
      THREE: this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.THREE),
      Q: this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.Q),
      E: this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.E),
      SPACE: this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.SPACE),
      ESC: this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.ESC),
    };

    // Number keys / Q / E for weapon swap
    this.wasd.ONE.on('down', () => this.player.weapons.selectWeapon('shovel'));
    this.wasd.TWO.on('down', () => this.player.weapons.selectWeapon('handgun'));
    this.wasd.THREE.on('down', () => this.player.weapons.selectWeapon('shotgun'));
    this.wasd.Q.on('down', () => this.player.weapons.prevWeapon());
    this.wasd.E.on('down', () => this.player.weapons.nextWeapon());

    // Mouse wheel weapon swap
    this.input.on('wheel', (_pointer: any, _dx: number, dy: number) => {
      if (dy > 0) this.player.weapons.nextWeapon();
      else if (dy < 0) this.player.weapons.prevWeapon();
    });

    // Pause Key
    this.wasd.ESC.on('down', () => {
      AudioManager.getInstance().playSfx('ui_click', 0.8);
      this.scene.pause();
      this.scene.launch('PauseScene');
    });
  }

  update(time: number, delta: number) {
    if (this.gameEnded) return;

    // 1. Update Survival Countdown
    const dtSeconds = delta / 1000;
    this.survivalTimer = Math.max(0, this.survivalTimer - dtSeconds);
    const gameProgress = 1.0 - (this.survivalTimer / CONFIG.SURVIVAL_TIME_SECONDS);

    // Check Victory Condition: survived 5 minutes!
    if (this.survivalTimer <= 0) {
      this.triggerVictory();
      return;
    }

    // 2. Input Handling
    let moveX = 0;
    let moveY = 0;

    // Keyboard movement
    if (this.wasd.A.isDown || this.cursors.left.isDown) moveX -= 1;
    if (this.wasd.D.isDown || this.cursors.right.isDown) moveX += 1;
    if (this.wasd.W.isDown || this.cursors.up.isDown) moveY -= 1;
    if (this.wasd.S.isDown || this.cursors.down.isDown) moveY += 1;

    // Merge virtual joystick movement if active
    if (this.joystick.enabled && (this.joystick.moveVector.x !== 0 || this.joystick.moveVector.y !== 0)) {
      moveX = this.joystick.moveVector.x;
      moveY = this.joystick.moveVector.y;
    }

    // Aiming calculation
    let aimAngle = this.player.aimAngle;
    const pointer = this.input.activePointer;

    if (this.joystick.enabled && this.joystick.isAiming) {
      aimAngle = Math.atan2(this.joystick.aimVector.y, this.joystick.aimVector.x);
      this.crosshair.setVisible(false);
    } else {
      // Desktop mouse aiming
      const worldMouseX = pointer.worldX;
      const worldMouseY = pointer.worldY;
      aimAngle = Phaser.Math.Angle.Between(this.player.sprite.x, this.player.sprite.y, worldMouseX, worldMouseY);
      
      this.crosshair.setVisible(true);
      this.crosshair.setPosition(worldMouseX, worldMouseY);
    }

    // Update Player
    this.player.update(moveX, moveY, aimAngle);

    // Attack Trigger (Mouse down, Space down, or right joystick aiming)
    const isAttacking = (pointer.isDown && pointer.button === 0 && !this.joystick.enabled) ||
                        this.wasd.SPACE.isDown ||
                        (this.joystick.enabled && this.joystick.isAiming);

    if (isAttacking) {
      this.player.weapons.attack(
        this.player.sprite.x,
        this.player.sprite.y,
        aimAngle,
        this.horde.enemies,
        this.mapData.crates
      );
    }

    // 3. Bullet vs Enemy Collisions
    for (const enemy of this.horde.enemies) {
      if (!enemy.isAlive || enemy.isEmerging) continue;

      this.physics.overlap(this.player.weapons.bulletsGroup, enemy.sprite, (bulletObj) => {
        const b = bulletObj as Phaser.Physics.Arcade.Sprite;
        const dmg = b.getData('damage') || 25;
        const kb = b.getData('knockback') || 100;
        enemy.takeDamage(dmg, this.particles, b.rotation, kb);
        b.destroy();
      });
    }

    // 4. Update Horde
    this.horde.update(time, this.player, gameProgress);

    // 5. Update Dynamic Lighting & Parallax Fog
    this.lighting.update(
      time,
      delta,
      this.player.sprite.x,
      this.player.sprite.y,
      aimAngle,
      gameProgress
    );

    // 6. Update HUD
    this.hud.update(
      this.player,
      this.survivalTimer,
      this.horde.totalKills,
      this.lighting.hasFlashlight
    );
  }

  public onEnemyKilled(enemy: Enemy) {
    this.horde.totalKills++;
  }

  public spawnPickup(x: number, y: number, dropType: DropType) {
    let textureKey = 'pickup_ammo';
    if (dropType === 'flashlight') textureKey = 'pickup_flashlight';
    else if (dropType === 'handgun') textureKey = 'pickup_handgun';
    else if (dropType === 'shotgun') textureKey = 'pickup_shotgun';
    else if (dropType === 'health') textureKey = 'pickup_health';

    const pickup = this.physics.add.sprite(x, y, textureKey);
    pickup.setDepth(12);
    pickup.setData('dropType', dropType);

    this.tweens.add({
      targets: pickup,
      y: y - 6,
      duration: 800,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });

    this.pickupsGroup.add(pickup);
  }

  private handlePickupOverlap(_playerObj: any, pickupObj: any) {
    const pickup = pickupObj as Phaser.Physics.Arcade.Sprite;
    const dropType = pickup.getData('dropType') as DropType;
    AudioManager.getInstance().playSfx('pickup', 0.9);

    if (dropType === 'flashlight') {
      this.lighting.hasFlashlight = true;
      this.particles.showDamageText(pickup.x, pickup.y, 0); // Visual indicator
      this.showPickupBanner('FOUND FLASHLIGHT! CUTS THROUGH DARKNESS');
    } else if (dropType === 'handgun') {
      this.player.weapons.unlockWeapon('handgun', CONFIG.WEAPONS.HANDGUN.START_AMMO);
      this.showPickupBanner('FOUND HANDGUN (FAST FIRE)');
    } else if (dropType === 'shotgun') {
      this.player.weapons.unlockWeapon('shotgun', CONFIG.WEAPONS.SHOTGUN.START_AMMO);
      this.showPickupBanner('FOUND SHOTGUN (HIGH DAMAGE SPREAD)');
    } else if (dropType === 'ammo') {
      this.player.weapons.addAmmo('handgun', 25);
      this.player.weapons.addAmmo('shotgun', 10);
      this.showPickupBanner('+AMMO ACQUIRED');
    } else if (dropType === 'health') {
      this.player.heal(35);
      this.showPickupBanner('+35 HEALTH RESTORED');
    }

    pickup.destroy();
  }

  private showPickupBanner(message: string) {
    const { width } = this.scale;
    const banner = this.add.text(width / 2, 120, message, {
      fontFamily: 'sans-serif',
      fontSize: '18px',
      fontStyle: 'bold',
      color: '#ffea66',
      stroke: '#000000',
      strokeThickness: 4,
    }).setOrigin(0.5).setScrollFactor(0).setDepth(48);

    this.tweens.add({
      targets: banner,
      y: 95,
      alpha: 0,
      duration: 1600,
      ease: 'Power2',
      onComplete: () => banner.destroy(),
    });
  }

  public onPlayerDeath() {
    if (this.gameEnded) return;
    this.gameEnded = true;

    // Save record
    const survivedSeconds = Math.floor(CONFIG.SURVIVAL_TIME_SECONDS - this.survivalTimer);
    try {
      const best = parseInt(localStorage.getItem('opg_best_time') || '0', 10);
      if (survivedSeconds > best) {
        localStorage.setItem('opg_best_time', survivedSeconds.toString());
      }
    } catch (e) {}

    this.time.delayedCall(1200, () => {
      this.cameras.main.fade(600, 40, 0, 0);
      this.time.delayedCall(600, () => {
        this.scene.start('GameOverScene', {
          survivedSeconds,
          kills: this.horde.totalKills,
        });
      });
    });
  }

  private triggerVictory() {
    if (this.gameEnded) return;
    this.gameEnded = true;

    // Triumphant Dawn Bells & Sunrise
    AudioManager.getInstance().stopMusic();
    AudioManager.getInstance().playSfx('dawn_chime', 1.0);

    // Save 5-minute record
    try {
      localStorage.setItem('opg_best_time', CONFIG.SURVIVAL_TIME_SECONDS.toString());
    } catch (e) {}

    // Kill all remaining undead
    this.horde.killAllEnemies();

    // Golden sunlight bloom
    this.cameras.main.flash(2000, 255, 240, 200);

    this.time.delayedCall(2500, () => {
      this.scene.start('VictoryScene', {
        kills: this.horde.totalKills,
      });
    });
  }
}
