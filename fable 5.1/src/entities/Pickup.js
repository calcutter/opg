import Phaser from 'phaser';
import { DEPTH, WEAPONS } from '../config.js';
import { audio } from '../systems/AudioManager.js';

const LIFETIME_MS = 45000;

export const PICKUP_TYPES = {
  handgun:    { tex: 'pickup_handgun',    glow: 0xffd080, sound: 'pickup_weapon' },
  shotgun:    { tex: 'pickup_shotgun',    glow: 0xffb060, sound: 'pickup_weapon' },
  flashlight: { tex: 'pickup_flashlight', glow: 0xfff6c0, sound: 'pickup_weapon' },
  health:     { tex: 'pickup_health',     glow: 0x60ff80, sound: 'heal' },
  ammo:       { tex: 'pickup_ammo',       glow: 0xe0c060, sound: 'pickup' },
  shells:     { tex: 'pickup_shells',     glow: 0xff8060, sound: 'pickup' },
};

/**
 * Pickup on the ground. Bobs, glows, fades out after 45 s. Applies itself to the
 * player on overlap (wired by createPickups / attachPickupsToPlayer).
 */
export default class Pickup extends Phaser.Physics.Arcade.Image {
  constructor(scene, x, y, type) {
    const def = PICKUP_TYPES[type] || PICKUP_TYPES.ammo;
    super(scene, x, y, def.tex);
    scene.add.existing(this);
    scene.physics.add.existing(this);
    this.type = type;
    this.def = def;
    this.collected = false;
    this.setDepth(DEPTH.PICKUP);
    this.body.setCircle(Math.max(this.width, this.height) * 0.6, this.width / 2 - Math.max(this.width, this.height) * 0.6, this.height / 2 - Math.max(this.width, this.height) * 0.6);

    this.glow = scene.add.image(x, y, 'p_soft')
      .setTint(def.glow).setBlendMode(Phaser.BlendModes.ADD)
      .setScale(2.4).setAlpha(0.32).setDepth(DEPTH.PICKUP - 0.5);

    // pop in
    this.setScale(0.2).setAlpha(0);
    scene.tweens.add({ targets: this, scaleX: 1, scaleY: 1, alpha: 1, duration: 260, ease: 'Back.easeOut' });
    this.bobTween = scene.tweens.add({
      targets: [this, this.glow], y: '-=5', duration: 900, yoyo: true, repeat: -1, ease: 'Sine.easeInOut',
    });
    this.glowTween = scene.tweens.add({
      targets: this.glow, alpha: 0.55, scaleX: 2.9, scaleY: 2.9, duration: 700, yoyo: true, repeat: -1, ease: 'Sine.easeInOut',
    });
    this.lifeTimer = scene.time.delayedCall(LIFETIME_MS - 2500, () => {
      if (!this.active) return;
      scene.tweens.add({ targets: [this, this.glow], alpha: 0, duration: 2500, onComplete: () => this.destroy() });
    });
  }

  /** Apply to the player; returns false if the pickup was not consumed (e.g. health at full hp). */
  apply(player) {
    if (this.collected || !this.active || !player.alive) return false;
    const cfg = WEAPONS;
    switch (this.type) {
      case 'handgun': player.giveWeapon('handgun'); break;
      case 'shotgun': player.giveWeapon('shotgun'); break;
      case 'ammo': player.addAmmo('handgun', cfg.handgun.ammoPerPickup); break;
      case 'shells': player.addAmmo('shotgun', cfg.shotgun.ammoPerPickup); break;
      case 'flashlight': player.giveFlashlight(); break;
      case 'health':
        if (player.hp >= player.maxHp) return false;
        player.heal(25);
        break;
      default: return false;
    }
    this.collected = true;
    audio.play(this.def.sound, { volume: 0.9 });
    const fx = this.scene.fx;
    if (fx) {
      if (this.type === 'health') fx.healGlow(player.x, player.y);
      else fx.pickupSparkle(this.x, this.y);
    }
    this.scene.events.emit('pickup:collected', this.type);
    // quick suck-in before vanishing
    this.body.enable = false;
    this.bobTween.stop();
    this.scene.tweens.add({
      targets: [this, this.glow], x: player.x, y: player.y - 10, scaleX: 0.2, scaleY: 0.2, alpha: 0,
      duration: 140, ease: 'Quad.easeIn', onComplete: () => this.destroy(),
    });
    return true;
  }

  destroy(fromScene) {
    if (this.bobTween) this.bobTween.stop();
    if (this.glowTween) this.glowTween.stop();
    if (this.lifeTimer) this.lifeTimer.remove(false);
    if (this.glow) { this.scene?.tweens.killTweensOf(this.glow); this.glow.destroy(); this.glow = null; }
    super.destroy(fromScene);
  }
}

/**
 * Creates the pickup group and wires it to scene.player when present.
 * Call attachPickupsToPlayer(scene, group, player) later if the player did not exist yet.
 */
export function createPickups(scene) {
  const group = scene.physics.add.group({ allowGravity: false });
  group.playerWired = false;
  if (scene.player) attachPickupsToPlayer(scene, group, scene.player);
  return group;
}

export function attachPickupsToPlayer(scene, group, player) {
  if (group.playerWired) return;
  group.playerWired = true;
  scene.physics.add.overlap(player, group, (pl, pk) => { if (pk.active) pk.apply(pl); }, null, scene);
}

export function spawnPickup(scene, group, type, x, y) {
  if (!PICKUP_TYPES[type]) return null;
  const p = new Pickup(scene, x, y, type);
  group.add(p);
  p.body.setImmovable(true);
  p.body.setVelocity(0, 0);
  return p;
}
