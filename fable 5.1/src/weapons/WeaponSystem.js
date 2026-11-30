import Phaser from 'phaser';
import { WEAPONS, DEPTH } from '../config.js';
import { audio } from '../systems/AudioManager.js';
import Bullet from './Bullet.js';

const DEG2RAD = Math.PI / 180;
const rnd = Phaser.Math.FloatBetween;

/**
 * WeaponSystem - owns the bullet pool, the shovel arc and all firing logic.
 *
 *   const weapons = new WeaponSystem(scene, player, { enemies, crates });
 *   scene.weapons = weapons;         // Player.update calls scene.weapons.tryFire()
 *   weapons.setWorld(scene.world);   // optional; also picked up automatically from scene.world
 *   ... in scene.update: weapons.update(dt)
 *
 * Emits on scene.events: 'fx:muzzle' (x, y, big) for the lighting system, and
 * 'weapon:fired' (key).
 */
export default class WeaponSystem {
  constructor(scene, player, { enemies, crates, bullets } = {}) {
    this.scene = scene;
    this.player = player;
    this.enemies = enemies || null;
    this.crates = crates || null;
    this.bullets = bullets || scene.physics.add.group({ classType: Bullet, maxSize: 300, runChildUpdate: true });
    this.nextFireAt = 0;
    this.worldWired = false;

    this.slash = scene.add.image(0, 0, 'slash')
      .setDepth(DEPTH.BULLET + 1)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setVisible(false)
      .setAlpha(0);
    this.slashAngle = 0;
    this.slashOffset = 34;

    if (this.enemies) scene.physics.add.overlap(this.bullets, this.enemies, this.onBulletEnemy, this.processBullet, this);
    if (this.crates) scene.physics.add.overlap(this.bullets, this.crates, this.onBulletCrate, this.processBullet, this);
    if (scene.world) this.setWorld(scene.world);
  }

  /** Wire bullets against world obstacles ({ solids, layer }); safe to call once the world exists. */
  setWorld(world) {
    if (!world || this.worldWired) return;
    const scene = this.scene;
    if (world.solids) scene.physics.add.overlap(this.bullets, world.solids, this.onBulletSolid, this.processBullet, this);
    // NOTE: Arcade `overlap` against a TilemapLayer ignores the collision filter (every tile
    // "overlaps"), so bullets check solid tiles themselves in Bullet.update via bullets.solidLayer.
    if (world.layer) this.bullets.solidLayer = world.layer;
    this.worldWired = !!(world.solids || world.layer);
  }

  processBullet(bullet) { return bullet.active; }

  onBulletEnemy(bullet, enemy) {
    if (!bullet.active || !enemy.active || enemy.dead) return;
    enemy.takeDamage(bullet.damage, bullet.rotation, bullet.knockback);
    bullet.kill();
  }

  onBulletCrate(bullet, crate) {
    if (!bullet.active || !crate.active) return;
    crate.takeDamage(bullet.damage, bullet.rotation);
    bullet.kill();
  }

  onBulletSolid(bullet) {
    if (!bullet.active) return;
    this.scene.fx?.sparks(bullet.x, bullet.y, bullet.rotation);
    bullet.kill();
  }

  /** Attempt to fire the player's current weapon. Returns true if a shot/swing happened. */
  tryFire() {
    const p = this.player;
    if (!p || !p.alive) return false;
    const now = this.scene.time.now;
    if (now < this.nextFireAt) return false;
    const key = p.weapon;
    const cfg = WEAPONS[key];
    if (!cfg) return false;

    if (key !== 'shovel' && (p.ammo[key] | 0) <= 0) {
      this.nextFireAt = now + 350;
      audio.play('dry_fire', { volume: 0.7 });
      p.autoSwitch();
      return false;
    }

    this.nextFireAt = now + cfg.cooldownMs;
    if (key === 'shovel') this.swing(cfg);
    else if (key === 'handgun') this.fireHandgun(cfg);
    else this.fireShotgun(cfg);
    this.scene.events.emit('weapon:fired', key);
    return true;
  }

  // -------------------------------------------------------------- shovel
  swing(cfg) {
    const p = this.player, scene = this.scene;
    const a = p.rotation;
    audio.play('shovel_swing', { volume: 0.8, detune: rnd(-150, 150) });

    // slash sprite: snaps in, sweeps slightly and fades
    const s = this.slash;
    scene.tweens.killTweensOf(s);
    this.slashAngle = a;
    s.setVisible(true).setAlpha(0.95).setScale(0.55, 0.8).setRotation(a - 0.5).setTint(0xfff0d0);
    this.positionSlash();
    scene.tweens.add({
      targets: s, scaleX: 1.15, scaleY: 1.05, alpha: 0, rotation: a + 0.35,
      duration: 190, ease: 'Cubic.easeOut',
      onComplete: () => s.setVisible(false),
    });
    p.lunge(a, 90);

    let hit = 0;
    const half = cfg.arcDeg * 0.5 * DEG2RAD;
    const px = p.x, py = p.y;
    if (this.enemies) {
      const list = this.enemies.getChildren();
      for (let i = 0; i < list.length; i++) {
        const e = list[i];
        if (!e.active || e.dead) continue;
        const dx = e.x - px, dy = e.y - py;
        const r = cfg.range + (e.radius || 18);
        if (dx * dx + dy * dy > r * r) continue;
        const ang = Math.atan2(dy, dx);
        if (Math.abs(Phaser.Math.Angle.Wrap(ang - a)) > half) continue;
        e.takeDamage(cfg.damage, ang, cfg.knockback);
        hit++;
      }
    }
    if (this.crates) {
      const list = this.crates.getChildren();
      for (let i = 0; i < list.length; i++) {
        const c = list[i];
        if (!c.active) continue;
        const dx = c.x - px, dy = c.y - py;
        const r = cfg.range + 22;
        if (dx * dx + dy * dy > r * r) continue;
        const ang = Math.atan2(dy, dx);
        if (Math.abs(Phaser.Math.Angle.Wrap(ang - a)) > half) continue;
        c.takeDamage(cfg.damage, ang);
        hit++;
      }
    }
    if (hit) {
      audio.play('shovel_hit', { volume: 0.9, detune: rnd(-200, 100) });
      scene.cameras.main.shake(70, 0.0035 + Math.min(hit, 4) * 0.0008);
    } else {
      scene.cameras.main.shake(40, 0.0012);
    }
  }

  positionSlash() {
    const p = this.player;
    this.slash.setPosition(p.x + Math.cos(this.slashAngle) * this.slashOffset, p.y + Math.sin(this.slashAngle) * this.slashOffset);
    this.slash.setDepth(p.depth + 0.5);
  }

  // -------------------------------------------------------------- guns
  muzzle(forward, side) {
    const p = this.player, a = p.rotation;
    const cx = Math.cos(a), sx = Math.sin(a);
    return { x: p.x + cx * forward - sx * side, y: p.y + sx * forward + cx * side, a };
  }

  fireHandgun(cfg) {
    const p = this.player, scene = this.scene;
    const m = this.muzzle(30, 9);
    const b = this.bullets.get(m.x, m.y);
    if (b) b.fire(m.x, m.y, m.a + rnd(-cfg.spreadDeg, cfg.spreadDeg) * DEG2RAD, cfg.speed, cfg.damage, cfg.range, 'bullet', cfg.knockback);
    scene.fx?.muzzleFlash(m.x, m.y, m.a, false);
    scene.fx?.shell(p.x + Math.cos(m.a) * 10, p.y + Math.sin(m.a) * 10, m.a, false);
    scene.events.emit('fx:muzzle', m.x, m.y, false);
    scene.cameras.main.shake(45, 0.0016);
    audio.play('handgun_shot', { volume: 0.85, detune: rnd(-180, 180) });
    p.lunge(m.a + Math.PI, 35);
    p.consumeAmmo('handgun', 1);
  }

  fireShotgun(cfg) {
    const p = this.player, scene = this.scene;
    const m = this.muzzle(36, 8);
    const n = cfg.pellets;
    const spread = cfg.spreadDeg * DEG2RAD;
    for (let i = 0; i < n; i++) {
      const b = this.bullets.get(m.x, m.y);
      if (!b) break;
      // even fan with jitter so the spread reads as a cone, not a line
      const t = n === 1 ? 0 : i / (n - 1) - 0.5;
      const ang = m.a + t * spread + rnd(-0.5, 0.5) * (spread / n);
      b.fire(m.x, m.y, ang, cfg.speed * rnd(0.9, 1.1), cfg.damage, cfg.range * rnd(0.82, 1.1), 'pellet', cfg.knockback);
    }
    scene.fx?.muzzleFlash(m.x, m.y, m.a, true);
    scene.fx?.shell(p.x + Math.cos(m.a) * 6, p.y + Math.sin(m.a) * 6, m.a, true);
    scene.events.emit('fx:muzzle', m.x, m.y, true);
    scene.cameras.main.shake(130, 0.0065);
    audio.play('shotgun_shot', { volume: 1, detune: rnd(-100, 100) });
    p.lunge(m.a + Math.PI, 160);
    p.consumeAmmo('shotgun', 1);
  }

  update() {
    if (!this.worldWired && this.scene.world) this.setWorld(this.scene.world);
    if (this.slash.visible) this.positionSlash();
  }

  destroy() {
    this.slash.destroy();
    this.bullets.destroy(true);
  }
}
