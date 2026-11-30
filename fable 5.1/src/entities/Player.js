import Phaser from 'phaser';
import { PLAYER, WEAPONS, DEPTH, WORLD_H } from '../config.js';
import { audio } from '../systems/AudioManager.js';

const WEAPON_ORDER = ['shovel', 'handgun', 'shotgun'];
const FRAME = 72; // player textures are 72x72, facing +x

/**
 * Player. Create with `new Player(scene, x, y)` after `scene.fx` exists (fx are optional).
 * Call `player.update(dt, input)` every frame with
 *   input = { moveX, moveY, aimAngle, aimActive, firing }.
 *
 * Events (on scene.events): hud:hp(hp, max), hud:damage, hud:weapon(key, ammo|null),
 * hud:flashlight(bool), hud:message(text), hud:kills(n), player:died.
 */
export default class Player extends Phaser.Physics.Arcade.Sprite {
  constructor(scene, x, y) {
    super(scene, x, y, 'player_shovel');
    scene.add.existing(this);
    scene.physics.add.existing(this);
    this.setCircle(PLAYER.radius, FRAME / 2 - PLAYER.radius, FRAME / 2 - PLAYER.radius);
    this.setCollideWorldBounds(true);
    this.body.setMaxVelocity(900, 900);
    this.setDepth(DEPTH.ENTITY);
    this.radius = PLAYER.radius;

    this.maxHp = PLAYER.maxHp;
    this.hp = this.maxHp;
    this.alive = true;
    this.weapon = 'shovel';
    this.ammo = { handgun: 0, shotgun: 0 };
    this.owned = { shovel: true, handgun: false, shotgun: false };
    this.hasFlashlight = false;
    this.flashlightOn = false;
    this.kills = 0;

    this.invulnUntil = 0;
    this.lastDamageAt = -Infinity;
    this.regenAcc = 0;
    this.tintUntil = 0;
    this.pushX = 0;   // impulse velocity (knockback / recoil), decays every frame
    this.pushY = 0;
    this.moving = false;
    this.footAcc = 0;
    this.dryPending = false;
  }

  // ------------------------------------------------------------- per frame
  update(dt, input) {
    const now = this.scene.time.now;
    const body = this.body;
    if (!this.alive) {
      body.setVelocity(0, 0);
      return;
    }
    let mx = input?.moveX || 0, my = input?.moveY || 0;
    const len = Math.hypot(mx, my);
    if (len > 1) { mx /= len; my /= len; }
    this.moving = len > 0.05;
    body.setVelocity(mx * PLAYER.speed + this.pushX, my * PLAYER.speed + this.pushY);

    // decay impulses
    const decay = Math.exp(-dt * 0.012);
    this.pushX *= decay; this.pushY *= decay;
    if (Math.abs(this.pushX) < 1) this.pushX = 0;
    if (Math.abs(this.pushY) < 1) this.pushY = 0;

    if (input?.aimActive) this.rotation = input.aimAngle;
    else if (this.moving) this.rotation = Math.atan2(my, mx);

    this.setDepth(DEPTH.ENTITY + this.y / WORLD_H);

    if (input?.firing && this.scene.weapons) this.scene.weapons.tryFire();

    if (this.tintUntil && now >= this.tintUntil) { this.clearTint(); this.tintUntil = 0; }

    // regen
    if (this.hp < this.maxHp && now - this.lastDamageAt >= PLAYER.regenDelayMs) {
      this.regenAcc += PLAYER.regenPerSec * dt / 1000;
      if (this.regenAcc >= 1) {
        const n = Math.floor(this.regenAcc);
        this.regenAcc -= n;
        this.hp = Math.min(this.maxHp, this.hp + n);
        this.scene.events.emit('hud:hp', this.hp, this.maxHp);
      }
    }

    // footsteps dust
    if (this.moving && this.scene.fx) {
      this.footAcc += dt;
      if (this.footAcc > 240) {
        this.footAcc = 0;
        this.scene.fx.footDust(this.x - Math.cos(this.rotation) * 8, this.y - Math.sin(this.rotation) * 8 + 10);
      }
    }
  }

  /** Velocity impulse along angle (recoil, lunge, knockback). */
  lunge(angle, strength) {
    this.pushX += Math.cos(angle) * strength;
    this.pushY += Math.sin(angle) * strength;
  }

  // ------------------------------------------------------------- damage
  takeDamage(amount, fromX, fromY) {
    if (!this.alive) return false;
    const now = this.scene.time.now;
    if (now < this.invulnUntil) return false;
    this.invulnUntil = now + PLAYER.invulnMs;
    this.lastDamageAt = now;
    this.regenAcc = 0;
    this.hp = Math.max(0, this.hp - amount);

    if (fromX !== undefined && fromY !== undefined) {
      const a = Math.atan2(this.y - fromY, this.x - fromX);
      this.lunge(a, 190);
    }
    this.setTint(0xff5050);
    this.tintUntil = now + 140;

    this.scene.events.emit('hud:hp', this.hp, this.maxHp);
    this.scene.events.emit('hud:damage', amount);
    audio.play('player_hurt', { volume: 0.9, detune: Phaser.Math.Between(-150, 150) });
    this.scene.cameras.main.shake(90, 0.004);

    if (this.hp <= 0) this.die();
    return true;
  }

  die() {
    if (!this.alive) return;
    this.alive = false;
    this.body.setVelocity(0, 0);
    this.pushX = this.pushY = 0;
    this.setTint(0x806060);
    this.tintUntil = 0;
    audio.play('player_die', { volume: 1 });
    this.scene.tweens.add({ targets: this, alpha: 0.55, scaleX: 0.92, scaleY: 0.92, duration: 600, ease: 'Quad.easeOut' });
    this.scene.events.emit('player:died', this);
  }

  heal(n) {
    if (!this.alive) return false;
    const before = this.hp;
    this.hp = Math.min(this.maxHp, this.hp + n);
    const gained = this.hp - before;
    if (gained > 0) {
      this.scene.events.emit('hud:hp', this.hp, this.maxHp);
      this.scene.events.emit('hud:message', `+${gained} health`);
    }
    return gained > 0;
  }

  // ------------------------------------------------------------- weapons
  /** Gives a gun with its pickup ammo and switches to it. Returns true if newly acquired. */
  giveWeapon(key) {
    const cfg = WEAPONS[key];
    if (!cfg) return false;
    const isNew = !this.owned[key];
    this.owned[key] = true;
    if (key !== 'shovel') this.ammo[key] = (this.ammo[key] | 0) + (cfg.ammoPerPickup || 0);
    this.setWeapon(key);
    this.scene.events.emit('hud:message', isNew ? `Picked up ${cfg.name}` : `+${cfg.ammoPerPickup} ${key === 'shotgun' ? 'shells' : 'rounds'}`);
    return isNew;
  }

  addAmmo(key, n) {
    if (!WEAPONS[key] || key === 'shovel') return;
    const wasOwned = this.owned[key];
    this.owned[key] = true;
    this.ammo[key] = (this.ammo[key] | 0) + n;
    this.scene.events.emit('hud:message', `+${n} ${key === 'shotgun' ? 'shells' : 'rounds'}`);
    // picking up ammo for a gun you don't hold while on the shovel: switch to it
    if (this.weapon === 'shovel' || !wasOwned) this.setWeapon(key);
    else this.emitWeapon();
  }

  /** Called by WeaponSystem per shot. Auto-switches when the gun runs dry. */
  consumeAmmo(key, n = 1) {
    if (key === 'shovel') return;
    this.ammo[key] = Math.max(0, (this.ammo[key] | 0) - n);
    this.emitWeapon();
    if (this.ammo[key] === 0 && !this.dryPending) {
      this.dryPending = true;
      this.scene.time.delayedCall(260, () => {
        this.dryPending = false;
        if (!this.active) return;
        if (this.weapon === key && this.ammo[key] === 0) {
          audio.play('dry_fire', { volume: 0.6 });
          this.autoSwitch();
        }
      });
    }
  }

  /** True if the weapon can be selected right now (guns need ammo). */
  canUse(key) {
    if (key === 'shovel') return true;
    return !!WEAPONS[key] && this.owned[key] && (this.ammo[key] | 0) > 0;
  }

  setWeapon(key) {
    if (!WEAPONS[key]) return;
    const changed = this.weapon !== key;
    this.weapon = key;
    this.setTexture(`player_${key}`);
    this.emitWeapon();
    if (changed) this.scene.events.emit('player:weapon', key);
  }

  switchWeapon(key) {
    if (!this.alive || !this.canUse(key)) return false;
    this.setWeapon(key);
    return true;
  }

  nextWeapon() {
    if (!this.alive) return;
    const i = WEAPON_ORDER.indexOf(this.weapon);
    for (let k = 1; k <= WEAPON_ORDER.length; k++) {
      const key = WEAPON_ORDER[(i + k) % WEAPON_ORDER.length];
      if (this.canUse(key)) { if (key !== this.weapon) this.setWeapon(key); return; }
    }
  }

  /** Best available option: shotgun > handgun > shovel. */
  autoSwitch() {
    const key = this.canUse('shotgun') ? 'shotgun' : this.canUse('handgun') ? 'handgun' : 'shovel';
    if (key !== this.weapon) this.setWeapon(key);
  }

  emitWeapon() {
    this.scene.events.emit('hud:weapon', this.weapon, this.weapon === 'shovel' ? null : this.ammo[this.weapon]);
  }

  // ------------------------------------------------------------- flashlight
  giveFlashlight() {
    const isNew = !this.hasFlashlight;
    this.hasFlashlight = true;
    this.flashlightOn = true;
    this.scene.events.emit('hud:flashlight', true);
    if (isNew) this.scene.events.emit('hud:message', 'Flashlight found!');
    return isNew;
  }

  toggleFlashlight() {
    if (!this.hasFlashlight) return false;
    this.flashlightOn = !this.flashlightOn;
    audio.play('flashlight_click', { volume: 0.7 });
    this.scene.events.emit('hud:flashlight', this.flashlightOn);
    return this.flashlightOn;
  }

  addKill(n = 1) {
    this.kills += n;
    this.scene.events.emit('hud:kills', this.kills);
  }
}
