import Phaser from 'phaser';
import { DEPTH, PLAYER, COLORS } from '../config';
import { EV } from '../core/Events';
import { clamp, damp, rotateTowards } from '../core/MathUtil';
import { audio } from '../core/AudioBus';
import type { GameScene } from '../scenes/GameScene';

/**
 * The survivor. A top-down arcade body that is drawn rotated to face the aim angle,
 * with a subtle walk cycle. Owns health, invulnerability frames, the flashlight flag and
 * the footstep/dust feedback; weapons live in WeaponManager.
 */
export class Player extends Phaser.Physics.Arcade.Sprite {
  declare body: Phaser.Physics.Arcade.Body;
  declare scene: GameScene;

  maxHp = PLAYER.maxHp;
  hp = PLAYER.maxHp;
  alive = true;
  hasFlashlight = false;
  flashlightOn = false;
  /** Angle the sprite is actually drawn at — eased towards the aim angle. */
  facing = 0;
  /** Set by WeaponManager while a swing/shot is in progress. */
  attackLock = 0;

  private invulnUntil = 0;
  private lastFootstep = 0;
  private hurtFlash = 0;
  private bob = 0;
  private shadow!: Phaser.GameObjects.Ellipse;
  private speedScale = 1;

  constructor(scene: GameScene, x: number, y: number) {
    super(scene, x, y, 'player', 0);
    scene.add.existing(this);
    scene.physics.add.existing(this);

    this.setOrigin(0.5, 0.5);
    this.body.setSize(PLAYER.bodyW, PLAYER.bodyH);
    this.body.setOffset((this.width - PLAYER.bodyW) / 2, (this.height - PLAYER.bodyH) / 2 + 4);
    this.body.setCollideWorldBounds(true);
    this.body.setDamping(false);
    this.setDepth(DEPTH.ENTITY + y);

    this.shadow = scene.add.ellipse(x, y + 12, 26, 11, 0x000000, 0.34)
      .setDepth(DEPTH.SHADOW);

    this.play('player-idle');
  }

  get invulnerable(): boolean { return this.scene.time.now < this.invulnUntil; }

  takeDamage(amount: number, fromX?: number, fromY?: number): boolean {
    if (!this.alive || this.invulnerable) return false;
    this.hp = Math.max(0, this.hp - amount);
    this.invulnUntil = this.scene.time.now + PLAYER.invulnMs;
    this.hurtFlash = 1;

    if (fromX !== undefined && fromY !== undefined) {
      const a = Math.atan2(this.y - fromY, this.x - fromX);
      this.body.velocity.x += Math.cos(a) * 190;
      this.body.velocity.y += Math.sin(a) * 190;
      this.scene.fx.bloodHit(this.x, this.y, a);
    }

    audio().playVariant(['player_hurt_a', 'player_hurt_b'], null, null, { volume: 0.85 });
    this.scene.events.emit(EV.PLAYER_DAMAGED, this.hp, this.maxHp, amount);
    this.scene.events.emit(EV.SHAKE, 0.009, 170);

    if (this.hp <= 0) this.die();
    return true;
  }

  heal(amount: number): void {
    if (!this.alive) return;
    const before = this.hp;
    this.hp = Math.min(this.maxHp, this.hp + amount);
    if (this.hp !== before) {
      this.scene.events.emit(EV.PLAYER_HEALED, this.hp, this.maxHp, this.hp - before);
      this.scene.fx.healPop(this.x, this.y);
    }
  }

  giveFlashlight(): void {
    if (this.hasFlashlight) return;
    this.hasFlashlight = true;
    this.flashlightOn = true;
    this.scene.events.emit(EV.FLASHLIGHT_ACQUIRED);
    this.scene.events.emit(EV.FLASHLIGHT_TOGGLED, true);
  }

  toggleFlashlight(): void {
    if (!this.hasFlashlight) return;
    this.flashlightOn = !this.flashlightOn;
    audio().play('flashlight_click', { volume: 0.7 });
    this.scene.events.emit(EV.FLASHLIGHT_TOGGLED, this.flashlightOn);
  }

  private die(): void {
    this.alive = false;
    this.body.setVelocity(0, 0);
    this.setTint(0x993333);
    audio().play('player_die', { volume: 1 });
    this.scene.events.emit(EV.PLAYER_DIED);
  }

  /** Called by WeaponManager to briefly slow the player while attacking. */
  setAttackLock(ms: number): void { this.attackLock = this.scene.time.now + ms; }

  tick(dt: number): void {
    const ctrl = this.scene.controls;

    if (this.alive) {
      const attacking = this.scene.time.now < this.attackLock;
      const target = PLAYER.speed * (attacking ? PLAYER.fireMoveScale : 1);
      this.speedScale = damp(this.speedScale, attacking ? PLAYER.fireMoveScale : 1, 14, dt);
      this.body.setVelocity(ctrl.move.x * target, ctrl.move.y * target);

      // Face the aim direction, but ease so fast mouse flicks don't look twitchy.
      this.facing = rotateTowards(this.facing, ctrl.aimAngle, 18 * dt);
      this.setRotation(this.facing);

      const moving = Math.hypot(ctrl.move.x, ctrl.move.y) > 0.08;
      const anim = moving ? 'player-walk' : 'player-idle';
      if (this.anims.currentAnim?.key !== anim) this.play(anim, true);

      if (moving) {
        this.bob += dt * 9;
        const now = this.scene.time.now;
        if (now - this.lastFootstep > PLAYER.footstepIntervalMs) {
          this.lastFootstep = now;
          audio().playVariant(
            ['footstep_a', 'footstep_b', 'footstep_c', 'footstep_d'], null, null,
            { volume: 0.3 },
          );
          this.scene.fx.footDust(this.x, this.y + 10);
        }
      }
    } else {
      this.body.setVelocity(0, 0);
    }

    // Damage flash + invulnerability blink.
    if (this.hurtFlash > 0) {
      this.hurtFlash = Math.max(0, this.hurtFlash - dt * 3.2);
      const t = this.hurtFlash;
      this.setTintFill?.(0xffffff);
      if (t < 0.55) { this.clearTint(); this.setTint(Phaser.Display.Color.GetColor(255, 255 - t * 300, 255 - t * 300)); }
      if (t <= 0) this.clearTint();
    } else if (this.invulnerable) {
      this.setAlpha(Math.sin(this.scene.time.now * 0.045) > 0 ? 0.45 : 1);
    } else if (this.alpha !== 1) {
      this.setAlpha(1);
    }

    this.setDepth(DEPTH.ENTITY + this.y);
    this.shadow.setPosition(this.x, this.y + 12);
    this.shadow.setAlpha(this.alive ? 0.34 : 0.2);
    void clamp; void COLORS;
  }

  override destroy(fromScene?: boolean): void {
    this.shadow?.destroy();
    super.destroy(fromScene);
  }
}
