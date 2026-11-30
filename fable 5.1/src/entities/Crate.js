import Phaser from 'phaser';
import { CRATES, DEPTH, WORLD_H } from '../config.js';
import { audio } from '../systems/AudioManager.js';
import { createPickups, spawnPickup } from './Pickup.js';

const rnd = Phaser.Math.FloatBetween;
const FLASHLIGHT_GUARANTEE = 6;

/**
 * Breakable crate (static body). Damaged by shovel and bullets; drops a Pickup.
 */
export class Crate extends Phaser.Physics.Arcade.Image {
  constructor(scene, x, y, manager = null) {
    super(scene, x, y, 'crate');
    scene.add.existing(this);
    scene.physics.add.existing(this, true);
    this.manager = manager;
    this.hp = CRATES.hp;
    this.maxHp = CRATES.hp;
    this.broken = false;
    this.spot = null;
    this.setDepth(DEPTH.PROP_LOW + y / WORLD_H);
    this.setRotation(rnd(-0.12, 0.12));
    this.body.setSize(40, 40, true);
    // pop in
    this.setScale(0.4).setAlpha(0.6);
    scene.tweens.add({ targets: this, scaleX: 1, scaleY: 1, alpha: 1, duration: 220, ease: 'Back.easeOut' });
  }

  takeDamage(amount, fromAngle = 0) {
    if (!this.active || this.broken) return;
    this.hp -= amount;
    const scene = this.scene;
    const p = scene.player;
    scene.tweens.killTweensOf(this);
    const baseRot = this.rotation;
    scene.tweens.add({
      targets: this, rotation: baseRot + rnd(0.08, 0.14) * (Math.random() < 0.5 ? -1 : 1), scaleX: 0.92, scaleY: 1.06,
      duration: 55, yoyo: true, repeat: 1, ease: 'Sine.easeInOut',
      onComplete: () => { if (this.active) this.setRotation(baseRot).setScale(1); },
    });
    scene.fx?.woodChips(this.x, this.y, 4, fromAngle);
    audio.playAt('crate_hit', this.x, this.y, p ? p.x : this.x, p ? p.y : this.y, { volume: 0.8, detune: rnd(-200, 200) });
    this.setTint(0xffe0b0);
    scene.time.delayedCall(60, () => { if (this.active) this.clearTint(); });
    if (this.hp <= 0) this.break(fromAngle);
  }

  break(fromAngle = 0) {
    if (this.broken) return;
    this.broken = true;
    const scene = this.scene;
    const p = scene.player;
    scene.tweens.killTweensOf(this);
    audio.playAt('crate_break', this.x, this.y, p ? p.x : this.x, p ? p.y : this.y, { volume: 1 });
    if (scene.fx) {
      scene.fx.woodChips(this.x, this.y, 16, fromAngle);
      scene.fx.smoke(this.x, this.y, 4);
    }
    scene.cameras.main.shake(50, 0.002);
    scene.events.emit('crate:broken', this);
    if (this.manager) this.manager.onBroken(this);
    this.destroy();
  }
}

/**
 * CrateManager - owns the static group, drop table and respawns.
 *
 *   const crates = createCrates(scene, spots);   // spots: [{x, y}, ...] (CRATES.count of them)
 *   scene.crateManager.update(dt);               // each frame
 *
 * Uses scene.pickups (created if missing), scene.player, scene.fx.
 */
export class CrateManager {
  constructor(scene, spots) {
    this.scene = scene;
    this.group = scene.physics.add.staticGroup();
    this.spots = spots.map((s) => ({ x: s.x, y: s.y, used: false }));
    this.respawnQueue = [];
    this.brokenCount = 0;
    this.flashlightDropped = false;
    if (!scene.pickups) scene.pickups = createPickups(scene);
    for (let i = 0; i < Math.min(CRATES.count, this.spots.length); i++) this.placeAt(this.spots[i]);
  }

  placeAt(spot) {
    const c = new Crate(this.scene, spot.x, spot.y, this);
    c.spot = spot;
    spot.used = true;
    this.group.add(c);
    c.body.setSize(40, 40, true);
    return c;
  }

  onBroken(crate) {
    this.brokenCount++;
    if (crate.spot) crate.spot.used = false;
    const type = this.chooseDrop();
    if (type) {
      const a = Math.random() * Math.PI * 2;
      spawnPickup(this.scene, this.scene.pickups, type, crate.x + Math.cos(a) * 10, crate.y + Math.sin(a) * 10);
      if (type === 'flashlight') this.flashlightDropped = true;
    }
    this.respawnQueue.push(this.scene.time.now + CRATES.respawnMs);
  }

  chooseDrop() {
    const player = this.scene.player;
    const needFlash = player && !player.hasFlashlight && !this.flashlightDropped;
    if (needFlash) {
      // guaranteed within the first 6 broken crates; ramping odds before that
      if (this.brokenCount >= FLASHLIGHT_GUARANTEE || Math.random() < 0.18 + this.brokenCount * 0.08) return 'flashlight';
    }
    let r = Math.random();
    for (const [key, w] of Object.entries(CRATES.drops)) {
      if (r < w) {
        if (key === 'nothing') return null;
        if (key === 'ammo') return this.ammoDrop(player);
        if (key === 'health' && player && player.hp >= player.maxHp && Math.random() < 0.5) return this.ammoDrop(player);
        return key;
      }
      r -= w;
    }
    return null;
  }

  ammoDrop(player) {
    if (!player) return 'ammo';
    const hasH = player.owned.handgun, hasS = player.owned.shotgun;
    if (!hasH && !hasS) return 'handgun';
    if (hasH && !hasS) return 'ammo';
    if (!hasH && hasS) return 'shells';
    return (player.ammo.handgun | 0) <= (player.ammo.shotgun | 0) * 2.5 ? 'ammo' : 'shells';
  }

  update() {
    if (!this.respawnQueue.length) return;
    const now = this.scene.time.now;
    if (now < this.respawnQueue[0]) return;
    const spot = this.pickFreeSpot();
    this.respawnQueue.shift();
    if (spot) this.placeAt(spot);
  }

  pickFreeSpot() {
    const p = this.scene.player;
    const free = [];
    for (const s of this.spots) {
      if (s.used) continue;
      if (p && Phaser.Math.Distance.Between(s.x, s.y, p.x, p.y) < 320) continue;
      free.push(s);
    }
    if (!free.length) return null;
    return free[(Math.random() * free.length) | 0];
  }

  destroy() {
    this.group.destroy(true);
  }
}

/** Convenience: builds the manager (stored as scene.crateManager) and returns its static group. */
export function createCrates(scene, spots) {
  const mgr = new CrateManager(scene, spots);
  scene.crateManager = mgr;
  return mgr.group;
}

export default Crate;
