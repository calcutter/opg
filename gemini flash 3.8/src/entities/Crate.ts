import { AudioManager } from '../audio/AudioManager';
import { ParticleSystem } from '../systems/ParticleSystem';
import { Player } from './Player';

export type DropType = 'flashlight' | 'handgun' | 'shotgun' | 'ammo' | 'health' | 'none';

export class Crate {
  public scene: Phaser.Scene;
  public sprite: Phaser.Physics.Arcade.Sprite;
  public hp: number = 30;
  public dropType: DropType;
  public isBroken: boolean = false;

  constructor(scene: Phaser.Scene, x: number, y: number, dropType: DropType) {
    this.scene = scene;
    this.dropType = dropType;

    this.sprite = this.scene.physics.add.sprite(x, y, 'crate');
    this.sprite.setImmovable(true);
    this.sprite.setDepth(10);
    this.sprite.setData('crateInstance', this);
    (this.sprite.body as Phaser.Physics.Arcade.Body).setSize(42, 42);
  }

  public takeDamage(amount: number, particles: ParticleSystem) {
    if (this.isBroken) return;
    this.hp -= amount;
    particles.emitWood(this.sprite.x, this.sprite.y, 8);

    if (this.hp <= 0) {
      this.break(particles);
    } else {
      // Subtle hit shake
      this.scene.tweens.add({
        targets: this.sprite,
        x: this.sprite.x + (Math.random() * 6 - 3),
        y: this.sprite.y + (Math.random() * 6 - 3),
        duration: 50,
        yoyo: true,
      });
    }
  }

  public break(particles: ParticleSystem) {
    if (this.isBroken) return;
    this.isBroken = true;

    AudioManager.getInstance().playSfx('crate_break', 0.9);
    particles.emitWood(this.sprite.x, this.sprite.y, 16);

    const x = this.sprite.x;
    const y = this.sprite.y;
    this.sprite.destroy();

    // Spawn drop if any
    if (this.dropType !== 'none') {
      this.spawnDrop(x, y);
    }
  }

  private spawnDrop(x: number, y: number) {
    let textureKey = 'pickup_ammo';
    if (this.dropType === 'flashlight') textureKey = 'pickup_flashlight';
    else if (this.dropType === 'handgun') textureKey = 'pickup_handgun';
    else if (this.dropType === 'shotgun') textureKey = 'pickup_shotgun';
    else if (this.dropType === 'health') textureKey = 'pickup_health';

    const pickup = this.scene.physics.add.sprite(x, y, textureKey);
    pickup.setDepth(12);
    pickup.setData('dropType', this.dropType);

    // Floating bobbing tween
    this.scene.tweens.add({
      targets: pickup,
      y: y - 6,
      duration: 800,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });

    // Add to game scene pickups group
    const gameScene = this.scene as any;
    if (gameScene.pickupsGroup) {
      gameScene.pickupsGroup.add(pickup);
    }
  }
}
