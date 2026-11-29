import Phaser from 'phaser';
import { ASSET_KEYS, AUDIO_KEYS, DEPTH, WEAPONS } from '../config/constants';
import { Crate } from '../entities/Crate';
import { Enemy } from '../entities/Enemy';
import { Player } from '../entities/Player';
import { ParticleEffects } from '../fx/ParticleEffects';
import { WeaponId } from '../types/game';

export interface ProjectileData {
  damage: number;
  knockback: number;
  maxRange: number;
  distanceTraveled: number;
  isPellet: boolean;
  dirAngle: number;
  prevX: number;
  prevY: number;
}

export interface ProjectileSprite extends Phaser.Physics.Arcade.Image {
  projData: ProjectileData;
}

export interface WeaponSystemCallbacks {
  onMuzzleFlash?: (x: number, y: number, radius: number, intensity: number) => void;
  onScreenShake?: (intensity: number) => void;
  onPlaySfx?: (key: string, opts?: Phaser.Types.Sound.SoundConfig) => void;
  onEnemyDamaged?: (
    enemy: Enemy,
    damage: number,
    knockX: number,
    knockY: number,
    angle: number
  ) => void;
  onCrateDamaged?: (crate: Crate, damage: number) => void;
  onWeaponAutoSwitched?: (weapon: WeaponId) => void;
}

export class WeaponSystem {
  public readonly projectiles: Phaser.Physics.Arcade.Group;

  private readonly scene: Phaser.Scene;
  private readonly player: Player;
  private readonly particles: ParticleEffects;
  private readonly callbacks: WeaponSystemCallbacks;

  private nextFireTime = 0;
  private lastEmptyClickTime = 0;

  constructor(
    scene: Phaser.Scene,
    player: Player,
    particles: ParticleEffects,
    callbacks: WeaponSystemCallbacks = {}
  ) {
    this.scene = scene;
    this.player = player;
    this.particles = particles;
    this.callbacks = callbacks;

    this.projectiles = scene.physics.add.group({
      classType: Phaser.Physics.Arcade.Image,
      maxSize: 96,
      runChildUpdate: false,
    });
  }

  public tryFire(now: number, enemies: readonly Enemy[], crates: readonly Crate[]): boolean {
    if (!this.player.active || this.player.isDead() || now < this.nextFireTime) {
      return false;
    }

    const weaponId = this.player.activeWeapon;
    const config = WEAPONS[weaponId];

    // Check ammo for non-infinite weapons
    if (!config.infiniteAmmo && this.player.ammo[weaponId] <= 0) {
      if (now - this.lastEmptyClickTime > 260) {
        this.lastEmptyClickTime = now;
        this.callbacks.onPlaySfx?.(AUDIO_KEYS.SFX_EMPTY);
      }
      this.player.setWeapon('shovel');
      this.callbacks.onWeaponAutoSwitched?.('shovel');
      this.nextFireTime = now + 180;
      return false;
    }

    if (!config.infiniteAmmo) {
      this.player.ammo[weaponId] = Math.max(0, this.player.ammo[weaponId] - 1);
    }

    this.nextFireTime = now + config.fireRateMs;

    if (weaponId === 'shovel') {
      this.fireShovel(enemies, crates);
    } else {
      this.fireGun(weaponId);
    }

    return true;
  }

  public update(worldWidth: number, worldHeight: number): void {
    const children = this.projectiles.getChildren() as ProjectileSprite[];
    for (let i = children.length - 1; i >= 0; i--) {
      const proj = children[i];
      if (!proj.active) {
        continue;
      }

      const data = proj.projData;
      if (!data) {
        proj.destroy();
        continue;
      }

      const step = Math.hypot(proj.x - data.prevX, proj.y - data.prevY);
      data.distanceTraveled += step;
      data.prevX = proj.x;
      data.prevY = proj.y;

      if (
        data.distanceTraveled >= data.maxRange ||
        proj.x < 0 ||
        proj.y < 0 ||
        proj.x > worldWidth ||
        proj.y > worldHeight
      ) {
        proj.destroy();
      }
    }
  }

  public handleProjectileHitEnemy(proj: ProjectileSprite, enemy: Enemy): void {
    if (!proj.active || !enemy.active || enemy.state !== 'chasing') {
      return;
    }

    const data = proj.projData;
    const knockX = Math.cos(data.dirAngle) * data.knockback;
    const knockY = Math.sin(data.dirAngle) * data.knockback;

    proj.destroy();
    this.callbacks.onEnemyDamaged?.(enemy, data.damage, knockX, knockY, data.dirAngle);
  }

  public handleProjectileHitCrate(proj: ProjectileSprite, crate: Crate): void {
    if (!proj.active || !crate.active || crate.isBroken) {
      return;
    }

    const damage = proj.projData.damage;
    proj.destroy();
    this.callbacks.onCrateDamaged?.(crate, damage);
  }

  public handleProjectileHitObstacle(proj: ProjectileSprite): void {
    if (!proj.active) {
      return;
    }
    proj.destroy();
  }

  private fireShovel(enemies: readonly Enemy[], crates: readonly Crate[]): void {
    const config = WEAPONS.shovel;
    const angle = this.player.aimAngle;
    const halfArc = config.spreadRad * 0.5;

    this.callbacks.onPlaySfx?.(AUDIO_KEYS.SFX_SHOVEL_SWING);
    this.particles.emitShovelSwing(this.player.x, this.player.y, angle);

    let hitEnemy = false;

    for (let i = 0; i < enemies.length; i++) {
      const enemy = enemies[i];
      if (!enemy.active || enemy.state !== 'chasing') {
        continue;
      }

      const dx = enemy.x - this.player.x;
      const dy = enemy.y - this.player.y;
      const dist = Math.hypot(dx, dy);
      if (dist > config.range + enemy.bodyRadius) {
        continue;
      }

      const targetAngle = Math.atan2(dy, dx);
      const diff = Math.abs(Phaser.Math.Angle.Wrap(targetAngle - angle));
      if (diff <= halfArc || dist < enemy.bodyRadius + 16) {
        const knockX = Math.cos(targetAngle) * config.knockback;
        const knockY = Math.sin(targetAngle) * config.knockback;
        this.callbacks.onEnemyDamaged?.(enemy, config.damage, knockX, knockY, targetAngle);
        hitEnemy = true;
      }
    }

    for (let i = 0; i < crates.length; i++) {
      const crate = crates[i];
      if (!crate.active || crate.isBroken) {
        continue;
      }

      const dx = crate.x - this.player.x;
      const dy = crate.y - this.player.y;
      const dist = Math.hypot(dx, dy);
      if (dist > config.range + 22) {
        continue;
      }

      const targetAngle = Math.atan2(dy, dx);
      const diff = Math.abs(Phaser.Math.Angle.Wrap(targetAngle - angle));
      if (diff <= halfArc || dist < 34) {
        this.callbacks.onCrateDamaged?.(crate, config.damage);
      }
    }

    if (hitEnemy) {
      this.callbacks.onPlaySfx?.(AUDIO_KEYS.SFX_SHOVEL_HIT);
      this.callbacks.onScreenShake?.(config.screenShake);
    }
  }

  private fireGun(weaponId: 'handgun' | 'shotgun'): void {
    const config = WEAPONS[weaponId];
    const isShotgun = weaponId === 'shotgun';
    const baseAngle = this.player.aimAngle;
    const muzzle = this.player.getMuzzlePosition(isShotgun ? 28 : 24, 5);

    this.callbacks.onPlaySfx?.(isShotgun ? AUDIO_KEYS.SFX_SHOTGUN : AUDIO_KEYS.SFX_HANDGUN);
    this.particles.emitMuzzleFlash(muzzle.x, muzzle.y, baseAngle, isShotgun);
    this.callbacks.onMuzzleFlash?.(
      muzzle.x,
      muzzle.y,
      config.muzzleLightRadius,
      config.muzzleLightIntensity
    );
    this.callbacks.onScreenShake?.(config.screenShake);

    const texture = isShotgun ? ASSET_KEYS.PELLET : ASSET_KEYS.BULLET;
    const pelletCount = config.pellets;

    for (let i = 0; i < pelletCount; i++) {
      let spreadOffset: number;
      if (pelletCount === 1) {
        spreadOffset = Phaser.Math.FloatBetween(-config.spreadRad * 0.5, config.spreadRad * 0.5);
      } else {
        const frac = i / (pelletCount - 1) - 0.5; // -0.5 .. +0.5
        const jitter = Phaser.Math.FloatBetween(-0.04, 0.04);
        spreadOffset = frac * config.spreadRad + jitter;
      }

      const shotAngle = baseAngle + spreadOffset;
      const speedJitter = isShotgun ? Phaser.Math.FloatBetween(0.92, 1.08) : 1.0;
      const speed = config.projectileSpeed * speedJitter;

      const proj = this.scene.physics.add.image(muzzle.x, muzzle.y, texture) as ProjectileSprite;
      proj.setDepth(DEPTH.PROJECTILE);
      proj.setRotation(shotAngle);
      proj.setBlendMode(Phaser.BlendModes.ADD);

      const body = proj.body as Phaser.Physics.Arcade.Body;
      const radius = isShotgun ? 4 : 5;
      body.setCircle(
        radius,
        Math.max(0, (proj.width - radius * 2) * 0.5),
        Math.max(0, (proj.height - radius * 2) * 0.5)
      );

      proj.projData = {
        damage: config.damage,
        knockback: isShotgun ? config.knockback / 2.6 : config.knockback,
        maxRange: config.range,
        distanceTraveled: 0,
        isPellet: isShotgun,
        dirAngle: shotAngle,
        prevX: muzzle.x,
        prevY: muzzle.y,
      };

      this.projectiles.add(proj);
      proj.setVelocity(Math.cos(shotAngle) * speed, Math.sin(shotAngle) * speed);
    }
  }
}
