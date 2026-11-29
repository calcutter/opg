import Phaser from 'phaser';
import {
  ASSET_KEYS,
  DEPTH,
  PLAYER_INVULN_MS,
  PLAYER_MAX_HP,
  PLAYER_RADIUS,
  PLAYER_SPEED,
  WEAPONS,
} from '../config/constants';
import { PickupType, WeaponId } from '../types/game';

export interface PickupApplyResult {
  label: string;
  color: string;
  isNewWeapon?: boolean;
  isMedkit?: boolean;
  isFlashlight?: boolean;
}

const WEAPON_ORDER: readonly WeaponId[] = ['shovel', 'handgun', 'shotgun'];

const WEAPON_TEXTURES: Record<WeaponId, string> = {
  shovel: ASSET_KEYS.PLAYER_SHOVEL,
  handgun: ASSET_KEYS.PLAYER_HANDGUN,
  shotgun: ASSET_KEYS.PLAYER_SHOTGUN,
};

export class Player extends Phaser.Physics.Arcade.Sprite {
  public hp: number = PLAYER_MAX_HP;
  public maxHp: number = PLAYER_MAX_HP;
  public activeWeapon: WeaponId = 'shovel';
  public unlockedWeapons: Record<WeaponId, boolean> = {
    shovel: true,
    handgun: false,
    shotgun: false,
  };
  public ammo: Record<WeaponId, number> = {
    shovel: 0,
    handgun: 0,
    shotgun: 0,
  };
  public hasFlashlight = false;
  public flashlightOn = false;
  public aimAngle = 0;
  public invulnUntil = 0;

  private knockVx = 0;
  private knockVy = 0;
  private walkTime = 0;
  private hurtFlashTimer?: Phaser.Time.TimerEvent;

  constructor(scene: Phaser.Scene, x: number, y: number) {
    super(scene, x, y, ASSET_KEYS.PLAYER_SHOVEL);

    scene.add.existing(this);
    scene.physics.add.existing(this);

    this.setDepth(DEPTH.PLAYER);
    this.setCollideWorldBounds(true);

    const body = this.body as Phaser.Physics.Arcade.Body;
    const offsetX = Math.max(0, (this.width - PLAYER_RADIUS * 2) * 0.5);
    const offsetY = Math.max(0, (this.height - PLAYER_RADIUS * 2) * 0.5);
    body.setCircle(PLAYER_RADIUS, offsetX, offsetY);
  }

  public setWeapon(id: WeaponId): boolean {
    if (!this.unlockedWeapons[id]) {
      return false;
    }
    this.activeWeapon = id;
    this.setTexture(WEAPON_TEXTURES[id]);
    return true;
  }

  public cycleWeapon(dir: number): WeaponId {
    const step = dir >= 0 ? 1 : -1;
    const currentIdx = WEAPON_ORDER.indexOf(this.activeWeapon);

    for (let i = 1; i <= WEAPON_ORDER.length; i++) {
      const idx = (currentIdx + step * i + WEAPON_ORDER.length * 4) % WEAPON_ORDER.length;
      const candidate = WEAPON_ORDER[idx];
      if (!this.unlockedWeapons[candidate]) {
        continue;
      }
      const cfg = WEAPONS[candidate];
      if (cfg.infiniteAmmo || this.ammo[candidate] > 0) {
        this.setWeapon(candidate);
        return candidate;
      }
    }

    return this.activeWeapon;
  }

  public addWeaponOrAmmo(type: PickupType): PickupApplyResult {
    switch (type) {
      case 'handgun': {
        const cfg = WEAPONS.handgun;
        if (!this.unlockedWeapons.handgun) {
          this.unlockedWeapons.handgun = true;
          this.ammo.handgun = Math.min(cfg.maxAmmo, this.ammo.handgun + cfg.startAmmo);
          this.setWeapon('handgun');
          return { label: 'HANDGUN!', color: '#ffd166', isNewWeapon: true };
        }
        const before = this.ammo.handgun;
        this.ammo.handgun = Math.min(cfg.maxAmmo, this.ammo.handgun + cfg.pickupAmmo);
        const added = this.ammo.handgun - before;
        return {
          label: added > 0 ? `+${added} AMMO` : 'AMMO FULL',
          color: '#ffd166',
        };
      }

      case 'shotgun': {
        const cfg = WEAPONS.shotgun;
        if (!this.unlockedWeapons.shotgun) {
          this.unlockedWeapons.shotgun = true;
          this.ammo.shotgun = Math.min(cfg.maxAmmo, this.ammo.shotgun + cfg.startAmmo);
          this.setWeapon('shotgun');
          return { label: 'SHOTGUN!', color: '#ff9f43', isNewWeapon: true };
        }
        const before = this.ammo.shotgun;
        this.ammo.shotgun = Math.min(cfg.maxAmmo, this.ammo.shotgun + cfg.pickupAmmo);
        const added = this.ammo.shotgun - before;
        return {
          label: added > 0 ? `+${added} SHELLS` : 'SHELLS FULL',
          color: '#ff9f43',
        };
      }

      case 'ammo_handgun': {
        const cfg = WEAPONS.handgun;
        const before = this.ammo.handgun;
        this.ammo.handgun = Math.min(cfg.maxAmmo, this.ammo.handgun + cfg.pickupAmmo);
        const added = this.ammo.handgun - before;
        return {
          label: added > 0 ? `+${added} AMMO` : 'AMMO FULL',
          color: '#ffd166',
        };
      }

      case 'ammo_shotgun': {
        const cfg = WEAPONS.shotgun;
        const before = this.ammo.shotgun;
        this.ammo.shotgun = Math.min(cfg.maxAmmo, this.ammo.shotgun + cfg.pickupAmmo);
        const added = this.ammo.shotgun - before;
        return {
          label: added > 0 ? `+${added} SHELLS` : 'SHELLS FULL',
          color: '#ff9f43',
        };
      }

      case 'medkit': {
        const before = this.hp;
        this.hp = Math.min(this.maxHp, this.hp + 35);
        const healed = Math.round(this.hp - before);
        return {
          label: healed > 0 ? `+${healed} HP` : 'FULL HP',
          color: '#6ef2a5',
          isMedkit: true,
        };
      }

      case 'flashlight': {
        this.hasFlashlight = true;
        this.flashlightOn = true;
        return {
          label: 'FLASHLIGHT FOUND!',
          color: '#7ce8ff',
          isFlashlight: true,
        };
      }
    }
  }

  public toggleFlashlight(): boolean {
    if (!this.hasFlashlight) {
      return false;
    }
    this.flashlightOn = !this.flashlightOn;
    return this.flashlightOn;
  }

  public takeDamage(amount: number, knockX: number, knockY: number, now: number): boolean {
    if (this.hp <= 0 || now < this.invulnUntil) {
      return false;
    }

    this.hp = Math.max(0, this.hp - amount);
    this.invulnUntil = now + PLAYER_INVULN_MS;
    this.knockVx = knockX;
    this.knockVy = knockY;

    this.hurtFlashTimer?.remove(false);
    this.setTintFill(0xffffff);
    this.hurtFlashTimer = this.scene.time.delayedCall(75, () => {
      if (!this.active) return;
      this.setTint(0xff595e);
      this.hurtFlashTimer = this.scene.time.delayedCall(140, () => {
        if (!this.active) return;
        this.clearTint();
      });
    });

    return true;
  }

  public isDead(): boolean {
    return this.hp <= 0;
  }

  public updateMovement(moveX: number, moveY: number, aimAngle: number, dtSec = 1 / 60): void {
    if (!this.active || !this.body) {
      return;
    }

    let nx = moveX;
    let ny = moveY;
    const len = Math.hypot(nx, ny);
    if (len > 1) {
      nx /= len;
      ny /= len;
    }

    // Decay knockback smoothly
    const decay = Math.exp(-dtSec * 12);
    this.knockVx *= decay;
    this.knockVy *= decay;
    if (Math.hypot(this.knockVx, this.knockVy) < 4) {
      this.knockVx = 0;
      this.knockVy = 0;
    }

    const vx = nx * PLAYER_SPEED + this.knockVx;
    const vy = ny * PLAYER_SPEED + this.knockVy;
    this.setVelocity(vx, vy);

    this.aimAngle = aimAngle;
    this.setRotation(aimAngle);

    // Subtle walk bob scale pulse when moving
    if (len > 0.08) {
      this.walkTime += dtSec * 13;
      const bob = Math.sin(this.walkTime) * 0.045;
      this.setScale(1 + bob, 1 - bob * 0.65);
    } else {
      const nextX = Phaser.Math.Linear(this.scaleX, 1, Math.min(1, dtSec * 14));
      const nextY = Phaser.Math.Linear(this.scaleY, 1, Math.min(1, dtSec * 14));
      this.setScale(nextX, nextY);
    }
  }

  public getMuzzlePosition(forwardOffset = 24, rightOffset = 5): { x: number; y: number } {
    const cos = Math.cos(this.aimAngle);
    const sin = Math.sin(this.aimAngle);
    return {
      x: this.x + cos * forwardOffset - sin * rightOffset,
      y: this.y + sin * forwardOffset + cos * rightOffset,
    };
  }

  public override destroy(fromScene?: boolean): void {
    this.hurtFlashTimer?.remove(false);
    super.destroy(fromScene);
  }
}
