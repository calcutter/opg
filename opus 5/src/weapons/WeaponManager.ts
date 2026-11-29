import Phaser from 'phaser';
import type { WeaponId } from '../config';
import { WEAPONS, DEPTH } from '../config';
import { EV } from '../core/Events';
import { MANIFEST } from '../core/Assets';
import { audio } from '../core/AudioBus';
import { clamp, wrapAngle } from '../core/MathUtil';
import type { GameScene } from '../scenes/GameScene';

export interface WeaponSlot {
  id: WeaponId;
  owned: boolean;
  ammo: number;
}

/**
 * Owns the player's arsenal: which weapons are held, ammo counts, the held-weapon sprite
 * that orbits the player, firing cadence, the shovel's arc melee, gun spread and recoil,
 * muzzle flash, muzzle light pulses and screen shake.
 *
 * OWNER: agent A4. Notes:
 *  - The shovel is always owned and has infinite ammo. Running a gun dry auto-swaps back
 *    to the shovel and plays dry_fire.
 *  - A shovel swing calls BOTH `enemies.damageArea(...)` and
 *    `pickups.damageCratesInArc(...)` with the arc from WEAPONS.shovel, plays the 'slash'
 *    animation sprite oriented along the aim angle, and shakes the screen a little.
 *  - Guns spawn `pellets` projectiles with `spreadDeg` jitter through Projectiles.fire,
 *    emit a muzzle flash sprite at the barrel (muzzleOffset rotated by the aim angle),
 *    a Lighting.pulse in the weapon's lightColor, a shell casing, and recoil (push the
 *    player back slightly + kick the held sprite).
 *  - Emit EV.WEAPON_FIRED / EV.AMMO_CHANGED / EV.WEAPON_CHANGED / EV.DRY_FIRE / EV.SHAKE.
 */

/** Weapon order for cycle(). */
const ORDER: WeaponId[] = ['shovel', 'handgun', 'shotgun'];

/** How long a buffered attack press stays live, so a click just before cooldown ends lands. */
const INPUT_BUFFER_MS = 170;
/** Dead time after a weapon swap before the new weapon can fire. */
const SWAP_DELAY_MS = 130;

/** Shovel swing timing, as fractions of the weapon cooldown. */
const WINDUP_FRAC = 0.22;
const SWEEP_FRAC = 0.30;

const MUZZLE_POOL = 6;
const SLASH_POOL = 3;

export class WeaponManager {
  private scene: GameScene;
  slots: Record<WeaponId, WeaponSlot> = {
    shovel: { id: 'shovel', owned: true, ammo: -1 },
    handgun: { id: 'handgun', owned: false, ammo: 0 },
    shotgun: { id: 'shotgun', owned: false, ammo: 0 },
  };
  currentId: WeaponId = 'shovel';
  shotsFired = 0;

  private held!: Phaser.GameObjects.Image;
  /** Held-sprite recoil offset in px along the aim axis; springs back to 0. */
  private kick = 0;
  /** Extra rotation applied to the held sprite by the melee swing, in radians. */
  private swingAngle = 0;
  /** Smoothed version of swingAngle so swaps/idle don't snap. */
  private swingRender = 0;

  private nextFireAt = 0;
  private bufferUntil = 0;
  private lastDryAt = 0;

  // Melee swing state machine.
  private swinging = false;
  private swingStart = 0;
  private swingDur = 0;
  private swingAim = 0;
  /** Alternates each swing so consecutive hits read as a left/right rhythm. */
  private swingSide = 1;
  private swingResolved = true;

  private muzzles: Phaser.GameObjects.Sprite[] = [];
  private muzzleCursor = 0;
  private slashes: Phaser.GameObjects.Sprite[] = [];
  private slashCursor = 0;

  constructor(scene: GameScene) { this.scene = scene; }

  create(): void {
    const s = this.scene;

    this.held = s.add.image(s.player.x, s.player.y, WEAPONS.shovel.heldSprite)
      .setDepth(DEPTH.ENTITY + s.player.y + 1);
    this.applyHeldOrigin('shovel');

    for (let i = 0; i < MUZZLE_POOL; i++) {
      const m = s.add.sprite(0, 0, 'muzzle_flash', 0)
        .setOrigin(0, 0.5)
        .setDepth(DEPTH.FX)
        .setBlendMode(Phaser.BlendModes.ADD)
        .setVisible(false)
        .setActive(false);
      m.on('animationcomplete', () => { m.setVisible(false).setActive(false); });
      this.muzzles.push(m);
    }

    for (let i = 0; i < SLASH_POOL; i++) {
      const sl = s.add.sprite(0, 0, 'slash', 0)
        .setOrigin(0.5, 0.5)
        .setDepth(DEPTH.FX)
        .setBlendMode(Phaser.BlendModes.ADD)
        .setVisible(false)
        .setActive(false);
      sl.on('animationcomplete', () => { sl.setVisible(false).setActive(false); });
      this.slashes.push(sl);
    }

    // Let the HUD paint itself on frame one.
    s.events.emit(EV.WEAPON_CHANGED, this.currentId);
    s.events.emit(EV.AMMO_CHANGED, this.currentId, this.ammo, -1);
  }

  get current(): WeaponSlot { return this.slots[this.currentId]; }
  get def() { return WEAPONS[this.currentId]; }
  get ammo(): number { return this.current.ammo; }

  /** Cycle to the next/previous owned weapon. */
  cycle(dir: number): void {
    const owned = ORDER.filter((id) => this.slots[id].owned);
    if (owned.length < 2) return;
    const i = owned.indexOf(this.currentId);
    const step = dir < 0 ? -1 : 1;
    const next = owned[(i + step + owned.length) % owned.length];
    if (next !== this.currentId) this.select(next);
  }

  select(id: WeaponId): void {
    if (!this.slots[id].owned || id === this.currentId) return;
    this.currentId = id;
    this.cancelSwing();
    this.kick = 0;
    this.nextFireAt = Math.max(this.nextFireAt, this.scene.time.now + SWAP_DELAY_MS);
    this.bufferUntil = 0;
    this.applyHeldOrigin(id);
    audio().play('ui_click', { volume: 0.4 });
    this.scene.events.emit(EV.WEAPON_CHANGED, id);
    this.emitAmmo(id);
  }

  /** Grant a weapon (from a crate), auto-equipping it the first time. */
  giveWeapon(id: WeaponId): void {
    const slot = this.slots[id];
    const def = WEAPONS[id];
    const first = !slot.owned;
    if (first) {
      slot.owned = true;
      if (!def.infinite) {
        slot.ammo = clamp(def.startAmmo ?? 0, 0, def.ammoMax ?? 999);
      }
      this.scene.events.emit(EV.WEAPON_ACQUIRED, id);
      this.scene.events.emit(EV.HUD_MESSAGE, `${def.name} ACQUIRED`, 2000, 0xffb13b);
      this.emitAmmo(id);
      // Auto-equip the first time you find it — finding a gun should feel immediate.
      this.select(id);
    } else {
      // Already held: a duplicate find tops it up instead of being wasted.
      const added = this.addAmmo(id, def.ammoPerPickup ?? 0);
      this.scene.events.emit(
        EV.HUD_MESSAGE,
        added > 0 ? `+${added} ${def.name} AMMO` : `${def.name} FULL`,
        1500, 0xffb13b,
      );
    }
  }

  /** Add ammo, clamped to the weapon's ammoMax. Returns the amount actually added. */
  addAmmo(id: WeaponId, amount: number): number {
    const slot = this.slots[id];
    const def = WEAPONS[id];
    if (def.infinite || amount <= 0) return 0;
    const max = def.ammoMax ?? 999;
    const before = slot.ammo;
    slot.ammo = clamp(slot.ammo + amount, 0, max);
    const added = slot.ammo - before;
    if (added !== 0) this.emitAmmo(id);
    return added;
  }

  /** True if the current weapon can fire right now. */
  get canFire(): boolean {
    if (this.scene.ended || !this.scene.player?.alive) return false;
    if (this.swinging) return false;
    if (this.scene.time.now < this.nextFireAt) return false;
    const def = this.def;
    return def.infinite || this.current.ammo > 0;
  }

  private emitAmmo(id: WeaponId): void {
    const def = WEAPONS[id];
    this.scene.events.emit(
      EV.AMMO_CHANGED, id, this.slots[id].ammo, def.infinite ? -1 : (def.ammoMax ?? 0),
    );
  }

  private applyHeldOrigin(id: WeaponId): void {
    const key = WEAPONS[id].heldSprite;
    const meta = MANIFEST.images.find((e) => e.key === key);
    this.held.setTexture(key);
    const o = (meta?.origin as [number, number] | undefined) ?? [0.2, 0.5];
    this.held.setOrigin(o[0], o[1]);
  }

  // ---------------------------------------------------------------- firing

  update(time: number, dt: number): void {
    const s = this.scene;
    const ctrl = s.controls;
    const player = s.player;

    this.updateSwing(time);

    if (!s.ended && player.alive && ctrl) {
      // The shotgun is deliberately press-only: it should feel committed, not sprayed.
      const pressOnly = this.currentId === 'shotgun';
      if (ctrl.firePressed) this.bufferUntil = time + INPUT_BUFFER_MS;
      const wants = pressOnly
        ? time < this.bufferUntil
        : (ctrl.firing || time < this.bufferUntil);

      if (wants) {
        if (this.canFire) {
          this.bufferUntil = 0;
          this.fire(ctrl.aimAngle, time);
        } else if (!this.def.infinite && this.current.ammo <= 0 &&
                   time >= this.nextFireAt && !this.swinging) {
          this.dryFire(time);
        }
      }
    }

    this.updateHeld(time, dt);
  }

  private fire(aim: number, time: number): void {
    const def = this.def;
    if (def.kind === 'melee') this.startSwing(aim, time);
    else this.shoot(aim, time);
  }

  private dryFire(time: number): void {
    if (time - this.lastDryAt < 260) return;
    this.lastDryAt = time;
    audio().play('dry_fire', { volume: 0.75 });
    this.scene.events.emit(EV.DRY_FIRE);
    this.scene.events.emit(EV.HUD_MESSAGE, 'OUT OF AMMO', 1300, 0xd8434f);
    this.bufferUntil = 0;
    if (this.currentId !== 'shovel') this.select('shovel');
  }

  /** World position of the barrel tip: muzzleOffset rotated by the aim angle. */
  private barrel(aim: number, extra = 0): { x: number; y: number } {
    const def = this.def;
    const [ox, oy] = def.muzzleOffset;
    const fx = ox + extra;
    const cos = Math.cos(aim), sin = Math.sin(aim);
    // Flip the lateral offset with the sprite so the barrel stays on the gun.
    const side = cos < 0 ? -1 : 1;
    const ly = oy * side;
    const p = this.scene.player;
    return { x: p.x + fx * cos - ly * sin, y: p.y + fx * sin + ly * cos };
  }

  private shoot(aim: number, time: number): void {
    const s = this.scene;
    const def = this.def;
    const slot = this.current;

    slot.ammo = Math.max(0, slot.ammo - 1);
    this.shotsFired++;
    this.nextFireAt = time + def.cooldown * 1000;

    const b = this.barrel(aim, -this.kick);
    const pellets = def.pellets ?? 1;
    const spread = Phaser.Math.DegToRad(def.spreadDeg ?? 0);
    const half = spread * 0.5;

    for (let i = 0; i < pellets; i++) {
      let a: number;
      if (pellets === 1) {
        a = aim + (Math.random() * 2 - 1) * half;
      } else {
        // Even fan + jitter: a readable cone that still feels random.
        const t = (i + 0.5) / pellets - 0.5;
        a = aim + t * spread + (Math.random() * 2 - 1) * half * 0.22;
      }
      s.projectiles.fire(b.x, b.y, a, def, pellets > 1);
    }

    // --- juice -------------------------------------------------------------
    this.spawnMuzzle(b.x, b.y, aim, pellets > 1 ? 1.35 : 1);
    s.fx?.muzzle(b.x, b.y, aim, pellets > 1 ? 1.3 : 1);
    s.fx?.shellCasing(b.x, b.y, aim - Math.PI * 0.5 + (Math.random() - 0.5) * 0.6);

    if (def.lightRadius) {
      s.events.emit(
        EV.LIGHT_PULSE, b.x, b.y, def.lightRadius, def.lightColor ?? 0xffd9a0, 90,
      );
    }

    this.kick = def.recoil;
    const body = s.player.body as Phaser.Physics.Arcade.Body | undefined;
    if (body) {
      const push = def.recoil * 22;
      body.velocity.x -= Math.cos(aim) * push;
      body.velocity.y -= Math.sin(aim) * push;
    }
    s.player.setAttackLock(def.recoil > 5 ? 240 : 70);
    s.events.emit(EV.SHAKE, def.shake, 70 + def.recoil * 9);

    audio().play(def.sfx, { volume: 0.9, detune: (Math.random() * 180 - 90) });
    if (this.currentId === 'shotgun') {
      s.time.delayedCall(250, () => {
        if (!s.scene.isActive() || s.ended) return;
        audio().play('shotgun_pump', { volume: 0.7 });
      });
    }

    s.events.emit(EV.WEAPON_FIRED, def.id, b.x, b.y, aim);
    this.emitAmmo(def.id);
  }

  // ---------------------------------------------------------------- melee

  private startSwing(aim: number, time: number): void {
    const def = this.def;
    this.swinging = true;
    this.swingResolved = false;
    this.swingStart = time;
    this.swingDur = def.cooldown * 1000;
    this.swingAim = aim;
    this.swingSide = -this.swingSide;
    this.shotsFired++;
    this.nextFireAt = time + this.swingDur;
    // Committed: you cannot dance out of a shovel swing.
    this.scene.player.setAttackLock(this.swingDur * 0.72);
    audio().play(def.sfx, { volume: 0.8, detune: (Math.random() * 220 - 110) });
  }

  private cancelSwing(): void {
    this.swinging = false;
    this.swingResolved = true;
    this.swingAngle = 0;
  }

  private updateSwing(time: number): void {
    if (!this.swinging) {
      this.swingAngle = 0;
      return;
    }
    const def = WEAPONS.shovel;
    const t = clamp((time - this.swingStart) / this.swingDur, 0, 1);
    const side = this.swingSide;
    const backRad = Phaser.Math.DegToRad(68);
    const throughRad = Phaser.Math.DegToRad((def.arcDeg ?? 112) * 0.5 + 12);

    if (t < WINDUP_FRAC) {
      // Windup: pull the shovel back behind the shoulder.
      const k = t / WINDUP_FRAC;
      this.swingAngle = -side * backRad * (k * k);
    } else if (t < WINDUP_FRAC + SWEEP_FRAC) {
      // Sweep: fast, eased-out arc through the target.
      const k = (t - WINDUP_FRAC) / SWEEP_FRAC;
      const e = 1 - (1 - k) * (1 - k) * (1 - k);
      this.swingAngle = -side * backRad + side * (backRad + throughRad) * e;
      if (!this.swingResolved && k >= 0.22) {
        this.swingResolved = true;
        this.resolveSwing();
      }
    } else {
      // Recover: drift back to neutral.
      const k = (t - WINDUP_FRAC - SWEEP_FRAC) / (1 - WINDUP_FRAC - SWEEP_FRAC);
      this.swingAngle = side * throughRad * (1 - k) * (1 - k);
    }

    if (t >= 1) {
      this.swinging = false;
      this.swingAngle = 0;
      if (!this.swingResolved) { this.swingResolved = true; this.resolveSwing(); }
    }
  }

  /** The single frame of a swing that actually deals damage. */
  private resolveSwing(): void {
    const s = this.scene;
    const def = WEAPONS.shovel;
    const reach = def.reach ?? 76;
    const arcHalf = Phaser.Math.DegToRad(def.arcDeg ?? 112) * 0.5;
    const aim = this.swingAim;
    const px = s.player.x, py = s.player.y;

    this.spawnSlash(px, py, aim, reach);
    s.fx?.slashTrail(px + Math.cos(aim) * reach * 0.6, py + Math.sin(aim) * reach * 0.6, aim);

    const hits = s.enemies?.damageArea(
      px, py, reach, def.damage, def.knockback, aim, arcHalf,
    ) ?? 0;
    const smashed = s.pickups?.damageCratesInArc(
      px, py, reach, def.damage, aim, arcHalf,
    ) ?? 0;

    s.events.emit(EV.WEAPON_FIRED, def.id, px, py, aim);

    if (hits > 0) {
      // Connecting feels different from whiffing: heavier audio, more shake, longer lock.
      const hard = hits >= 3;
      audio().play(hard ? 'shovel_hit_hard' : 'shovel_hit', {
        volume: hard ? 1 : 0.9, detune: (Math.random() * 200 - 100),
      });
      s.events.emit(EV.SHAKE, def.shake * (hard ? 3.6 : 2.4), hard ? 180 : 130);
      s.player.setAttackLock(this.swingDur * 0.82);
      const b = this.barrel(aim, 4);
      s.events.emit(EV.LIGHT_PULSE, b.x, b.y, 110, 0xd9e6ff, 70, 0.6);
    } else if (smashed > 0) {
      audio().play('shovel_hit', { volume: 0.75, detune: (Math.random() * 200 - 100) });
      s.events.emit(EV.SHAKE, def.shake * 1.8, 110);
    } else {
      s.events.emit(EV.SHAKE, def.shake, 80);
    }
  }

  // ---------------------------------------------------------------- visuals

  private spawnMuzzle(x: number, y: number, aim: number, scale: number): void {
    const m = this.muzzles[this.muzzleCursor];
    this.muzzleCursor = (this.muzzleCursor + 1) % MUZZLE_POOL;
    m.setPosition(x, y).setRotation(aim).setScale(scale);
    m.setFlipY(Math.cos(aim) < 0);
    m.setDepth(DEPTH.FX);
    m.setActive(true).setVisible(true);
    if (this.scene.anims.exists('muzzle')) m.play('muzzle', true);
    else this.scene.time.delayedCall(70, () => m.setVisible(false).setActive(false));
  }

  private spawnSlash(x: number, y: number, aim: number, reach: number): void {
    const sl = this.slashes[this.slashCursor];
    this.slashCursor = (this.slashCursor + 1) % SLASH_POOL;
    // The art is a 120px frame centred on the player: half of it is the 60px radius.
    const scale = reach / 60;
    sl.setPosition(x, y).setRotation(aim);
    sl.setScale(scale, scale * (this.swingSide > 0 ? 1 : -1));
    sl.setAlpha(0.92);
    sl.setDepth(DEPTH.FX);
    sl.setActive(true).setVisible(true);
    if (this.scene.anims.exists('slash')) sl.play('slash', true);
    else this.scene.time.delayedCall(140, () => sl.setVisible(false).setActive(false));
  }

  private updateHeld(_time: number, dt: number): void {
    const p = this.scene.player;
    if (!this.held) return;

    if (!p.alive) { this.held.setVisible(false); return; }
    this.held.setVisible(true);

    const aim = this.scene.controls?.aimAngle ?? p.facing;
    // Springy recoil return, and a smoothed swing angle so swaps never snap.
    this.kick = Math.max(0, this.kick - dt * 46);
    const sr = this.swingRender;
    this.swingRender = sr + wrapAngle(this.swingAngle - sr) * Math.min(1, dt * 26);

    const ang = aim + this.swingRender;
    const flip = Math.cos(aim) < 0;
    // Hold the grip just in front of the body, offset to the gun-hand side.
    const fwd = 7 - this.kick;
    const lat = (flip ? -3 : 3);
    const cos = Math.cos(aim), sin = Math.sin(aim);
    this.held.setPosition(
      p.x + fwd * cos - lat * sin,
      p.y + fwd * sin + lat * cos,
    );
    this.held.setRotation(ang);
    this.held.setFlipY(flip);
    this.held.setDepth(DEPTH.ENTITY + p.y + 1);
    this.held.setAlpha(p.alpha);
  }

  destroy(): void {
    this.held?.destroy();
    this.muzzles.forEach((m) => m.destroy());
    this.slashes.forEach((s) => s.destroy());
    this.muzzles.length = 0;
    this.slashes.length = 0;
    this.swinging = false;
  }
}
