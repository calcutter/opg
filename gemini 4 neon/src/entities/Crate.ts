import Phaser from 'phaser';
import { ASSET_KEYS, DEPTH } from '../config/constants';
import { PickupType } from '../types/game';

const CRATE_MAX_HP = 40;

export class Crate extends Phaser.Physics.Arcade.Sprite {
  public hp: number = CRATE_MAX_HP;
  public readonly maxHp: number = CRATE_MAX_HP;
  public readonly guaranteedLoot?: PickupType;
  public isBroken = false;

  private readonly baseX: number;
  private readonly baseY: number;
  private hitFlashTimer?: Phaser.Time.TimerEvent;
  private shakeTween?: Phaser.Tweens.Tween;

  constructor(scene: Phaser.Scene, x: number, y: number, guaranteedLoot?: PickupType) {
    super(scene, x, y, ASSET_KEYS.CRATE);

    this.baseX = x;
    this.baseY = y;
    this.guaranteedLoot = guaranteedLoot;

    scene.add.existing(this);
    scene.physics.add.existing(this);

    this.setDepth(DEPTH.CRATE);
    this.setImmovable(true);
    this.setPushable(false);

    const body = this.body as Phaser.Physics.Arcade.Body;
    body.setSize(this.width * 0.88, this.height * 0.88, true);
  }

  public takeDamage(amount: number): boolean {
    if (this.isBroken || !this.active) {
      return false;
    }

    this.hp -= amount;
    if (this.hp <= 0) {
      this.hp = 0;
      this.isBroken = true;
      return true;
    }

    if (this.hp <= this.maxHp * 0.5 && this.texture.key !== ASSET_KEYS.CRATE_DAMAGED) {
      this.setTexture(ASSET_KEYS.CRATE_DAMAGED);
    }

    // Brief hit flash
    this.hitFlashTimer?.remove(false);
    this.setTint(0xffdfb0);
    this.hitFlashTimer = this.scene.time.delayedCall(75, () => {
      if (this.active && !this.isBroken) {
        this.clearTint();
      }
    });

    // Subtle shake feedback
    this.shakeTween?.stop();
    this.setPosition(
      this.baseX + Phaser.Math.Between(-3, 3),
      this.baseY + Phaser.Math.Between(-2, 2)
    );
    this.shakeTween = this.scene.tweens.add({
      targets: this,
      x: this.baseX,
      y: this.baseY,
      duration: 90,
      ease: 'Back.Out',
    });

    return false;
  }

  public override destroy(fromScene?: boolean): void {
    this.hitFlashTimer?.remove(false);
    this.shakeTween?.stop();
    super.destroy(fromScene);
  }
}
