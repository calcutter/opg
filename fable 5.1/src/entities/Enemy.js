import Phaser from 'phaser';
import { ENEMIES, SPAWN, PLAYER, DEPTH, TEX, WORLD_H } from '../config.js';
import { audio } from '../systems/AudioManager.js';

const rnd = Phaser.Math.FloatBetween;
const DECAL_CAP = 60;
const SEP_RADIUS = 46;         // separation neighbourhood
const SEP_RADIUS_SQ = SEP_RADIUS * SEP_RADIUS;
let enemySerial = 0;

/**
 * Enemy. `new Enemy(scene, x, y, type)` creates a fully working enemy that starts
 * rising from the ground. Recycle a dead one with `enemy.spawn(x, y, type)`.
 * Needs scene.player; uses scene.fx and scene.enemies (group) when present.
 *
 * Emits on scene.events: 'enemy:died' (enemy), and via player: 'hud:kills'.
 */
export default class Enemy extends Phaser.Physics.Arcade.Sprite {
  constructor(scene, x, y, type = 'zombie') {
    if (!ENEMIES[type]) type = 'zombie';
    super(scene, x, y, type, 0);
    scene.add.existing(this);
    scene.physics.add.existing(this);
    this.serial = enemySerial++;
    this.type = type;
    this.dead = true;
    this.rising = false;
    this.mound = null;
    this.riseTween = null;
    this.kbX = 0; this.kbY = 0;
    this.sepX = 0; this.sepY = 0;
    this.flashUntil = 0;
    this.nextAttackAt = 0;
    this.wobbleSeed = Math.random() * 1000;
    this.speedMul = 1;
    this.radius = ENEMIES[type].radius;
    ensureAnims(scene);
    this.spawn(x, y, type);
  }

  /** (Re)initialise this enemy at x,y as `type` and start the rising phase. */
  spawn(x, y, type = this.type) {
    if (!ENEMIES[type]) type = 'zombie';
    const scene = this.scene;
    const cfg = ENEMIES[type];
    this.type = type;
    this.cfg = cfg;
    this.radius = cfg.radius;
    this.hp = cfg.hp;
    this.maxHp = cfg.hp;
    this.dead = false;
    this.rising = true;
    this.kbX = this.kbY = 0;
    this.sepX = this.sepY = 0;
    this.speedMul = 1 + rnd(-0.12, 0.12);
    this.nextAttackAt = 0;
    this.flashUntil = 0;
    this.clearTint();

    this.setTexture(type, 0);
    this.anims.stop();
    this.setFrame(0);
    this.enableBody(true, x, y, true, true);
    this.setActive(true).setVisible(true);
    const fw = TEX[type].frameW;
    this.body.setCircle(cfg.radius, fw / 2 - cfg.radius, fw / 2 - cfg.radius);
    this.body.setVelocity(0, 0);
    this.body.setMass(type === 'brute' ? 4 : 1);
    this.setDepth(DEPTH.ENTITY + y / WORLD_H);
    this.setRotation(scene.player ? Math.atan2(scene.player.y - y, scene.player.x - x) : rnd(-Math.PI, Math.PI));
    this.setScale(0.2).setAlpha(0);

    // ground mound + dirt
    if (this.mound) { this.mound.destroy(); this.mound = null; }
    this.mound = scene.add.image(x, y + 8, 'mound').setDepth(DEPTH.MOUND).setAlpha(0).setScale(0.6);
    scene.tweens.add({ targets: this.mound, alpha: 1, scaleX: 1, scaleY: 1, duration: 260, ease: 'Back.easeOut' });
    scene.fx?.dirtBurst(x, y);
    const snd = type === 'skeleton' ? 'skeleton_rattle' : 'zombie_rise';
    if (scene.player) audio.playAt(snd, x, y, scene.player.x, scene.player.y, { volume: 0.8, detune: rnd(-200, 200) });

    if (this.riseTween) this.riseTween.stop();
    this.riseTween = scene.tweens.add({
      targets: this, scaleX: 1, scaleY: 1, alpha: 1,
      duration: SPAWN.riseMs, ease: 'Quad.easeOut',
      onComplete: () => {
        this.riseTween = null;
        if (!this.active || this.dead) return;
        this.rising = false;
        this.setScale(1).setAlpha(1);
        this.play(`${this.type}_walk`);
        const m = this.mound;
        if (m) {
          this.mound = null;
          scene.tweens.add({ targets: m, alpha: 0, duration: 2500, delay: 2500, onComplete: () => m.destroy() });
        }
      },
    });
    return this;
  }

  // ---------------------------------------------------------------- update
  preUpdate(time, delta) {
    super.preUpdate(time, delta);
    if (!this.active || this.dead) return;
    const scene = this.scene;
    const player = scene.player;
    const body = this.body;

    if (this.flashUntil) {
      if (time >= this.flashUntil) { this.clearTint(); this.flashUntil = 0; }
    }
    // ease back the hit-punch scale
    if (!this.rising && this.scaleX !== 1) {
      const s = this.scaleX + (1 - this.scaleX) * Math.min(1, delta * 0.02);
      this.setScale(Math.abs(s - 1) < 0.01 ? 1 : s);
    }

    const decay = Math.exp(-delta * 0.009);
    this.kbX *= decay; this.kbY *= decay;
    if (Math.abs(this.kbX) < 2) this.kbX = 0;
    if (Math.abs(this.kbY) < 2) this.kbY = 0;

    if (this.rising) {
      // body stays enabled so bullets can hit it, but it does not move
      body.setVelocity(this.kbX * 0.3, this.kbY * 0.3);
      // jitter
      this.setPosition(this.x + rnd(-0.6, 0.6), this.y + rnd(-0.4, 0.4));
      return;
    }
    if (!player) { body.setVelocity(this.kbX, this.kbY); return; }

    const dx = player.x - this.x, dy = player.y - this.y;
    const dist = Math.sqrt(dx * dx + dy * dy) || 1;
    const cfg = this.cfg;
    const attackRange = this.radius + PLAYER.radius + 6;

    // separation every 3rd frame (staggered by serial)
    if (((scene.game.loop.frame + this.serial) % 3) === 0) this.computeSeparation();

    let vx = 0, vy = 0;
    const speed = cfg.speed * this.speedMul;
    if (player.alive) {
      const wob = Math.sin(time * 0.0025 + this.wobbleSeed) * 0.3;
      const toward = Math.atan2(dy, dx) + (dist > attackRange * 1.5 ? wob : 0);
      let sp = speed;
      if (dist < attackRange) sp = speed * 0.25; // ease in while in reach
      vx = Math.cos(toward) * sp + this.sepX;
      vy = Math.sin(toward) * sp + this.sepY;
    } else {
      // player dead: mill about slowly
      const wob = time * 0.0007 + this.wobbleSeed;
      vx = Math.cos(wob) * speed * 0.3 + this.sepX;
      vy = Math.sin(wob) * speed * 0.3 + this.sepY;
    }
    body.setVelocity(vx + this.kbX, vy + this.kbY);

    // facing & walk anim speed
    const mv = Math.hypot(vx, vy);
    if (mv > 4) {
      const target = Math.atan2(vy, vx);
      this.rotation = Phaser.Math.Angle.RotateTo(this.rotation, target, delta * 0.012);
    }
    if (this.anims.isPlaying) this.anims.timeScale = Phaser.Math.Clamp(mv / 70, 0.4, 2.2);

    // attack
    if (player.alive && dist <= attackRange && time >= this.nextAttackAt) {
      this.nextAttackAt = time + cfg.attackMs;
      this.kbX += Math.cos(Math.atan2(dy, dx)) * 120;
      this.kbY += Math.sin(Math.atan2(dy, dx)) * 120;
      this.setScale(1.14);
      player.takeDamage(cfg.damage, this.x, this.y);
    }

    // groans
    if (Math.random() < delta * 0.00004) {
      const key = this.type === 'skeleton' ? 'skeleton_rattle' : 'zombie_groan';
      audio.playAt(key, this.x, this.y, player.x, player.y, { volume: 0.6, detune: rnd(-400, 300) });
    }

    this.depth = DEPTH.ENTITY + this.y / WORLD_H;
  }

  computeSeparation() {
    const group = this.scene.enemies;
    let sx = 0, sy = 0;
    if (group) {
      const list = group.getChildren();
      const x = this.x, y = this.y;
      for (let i = 0; i < list.length; i++) {
        const o = list[i];
        if (o === this || !o.active || o.dead || o.rising) continue;
        const dx = x - o.x, dy = y - o.y;
        const d2 = dx * dx + dy * dy;
        const r = SEP_RADIUS + (o.radius - 18);
        if (d2 > r * r || d2 === 0) continue;
        const d = Math.sqrt(d2);
        const push = (1 - d / r);
        sx += (dx / d) * push;
        sy += (dy / d) * push;
      }
    }
    this.sepX = sx * 55;
    this.sepY = sy * 55;
  }

  // ---------------------------------------------------------------- damage
  takeDamage(amount, fromAngle = 0, knockback = 0) {
    if (!this.active || this.dead) return;
    this.hp -= amount;
    this.setTintFill(0xffffff);
    this.flashUntil = this.scene.time.now + 80;
    const kbMul = (this.type === 'brute' ? 0.4 : 1) * (this.rising ? 0.4 : 1);
    this.kbX += Math.cos(fromAngle) * knockback * kbMul;
    this.kbY += Math.sin(fromAngle) * knockback * kbMul;
    if (!this.rising) this.setScale(1.12);

    const fx = this.scene.fx;
    if (fx) {
      if (this.type === 'skeleton') fx.bone(this.x, this.y, 4, fromAngle);
      else fx.blood(this.x, this.y, fromAngle, this.type === 'brute' ? 8 : 6, this.type === 'brute');
    }
    const p = this.scene.player;
    audio.playAt('zombie_hit', this.x, this.y, p ? p.x : this.x, p ? p.y : this.y, {
      volume: 0.8, detune: this.type === 'skeleton' ? rnd(300, 600) : rnd(-200, 200),
    });
    if (this.hp <= 0) this.die(fromAngle);
  }

  die(fromAngle = 0) {
    if (this.dead) return;
    this.dead = true;
    this.rising = false;
    const scene = this.scene;
    const p = scene.player;
    const isSkel = this.type === 'skeleton';
    audio.playAt(isSkel ? 'skeleton_die' : 'zombie_die', this.x, this.y, p ? p.x : this.x, p ? p.y : this.y, { volume: 0.9, detune: rnd(-200, 200) });
    scene.fx?.deathBurst(this.x, this.y, this.type);
    if (!isSkel) stampDecal(scene, this.x, this.y, this.type === 'brute' ? 1.5 : 1);

    if (this.riseTween) { this.riseTween.stop(); this.riseTween = null; }
    if (this.mound) {
      const m = this.mound; this.mound = null;
      scene.tweens.add({ targets: m, alpha: 0, duration: 1500, onComplete: () => m.destroy() });
    }
    this.clearTint();
    this.flashUntil = 0;
    this.anims.stop();
    this.setScale(1).setAlpha(1);

    scene.events.emit('enemy:died', this);
    if (p && p.addKill) p.addKill(1);
    this.disableBody(true, true);
    this.setActive(false).setVisible(false);
  }

  destroy(fromScene) {
    if (this.mound) { this.mound.destroy(); this.mound = null; }
    super.destroy(fromScene);
  }
}

// ------------------------------------------------------------------ helpers
export function ensureAnims(scene) {
  for (const type of Object.keys(ENEMIES)) {
    const key = `${type}_walk`;
    if (scene.anims.exists(key)) continue;
    scene.anims.create({
      key,
      frames: scene.anims.generateFrameNumbers(type, { start: 0, end: 1 }),
      frameRate: 6,
      repeat: -1,
    });
  }
}

/** Blood decal on the ground, recycled from a capped pool stored on the scene. */
export function stampDecal(scene, x, y, scale = 1) {
  let pool = scene._bloodDecals;
  if (!pool) pool = scene._bloodDecals = { items: [], idx: 0 };
  let d;
  if (pool.items.length < DECAL_CAP) {
    d = scene.add.image(x, y, 'blood_decal').setDepth(DEPTH.DECAL);
    pool.items.push(d);
  } else {
    d = pool.items[pool.idx];
    pool.idx = (pool.idx + 1) % DECAL_CAP;
    scene.tweens.killTweensOf(d);
    d.setPosition(x, y);
  }
  d.setVisible(true).setAlpha(0.9)
    .setRotation(rnd(-Math.PI, Math.PI))
    .setScale(rnd(0.8, 1.25) * scale)
    .setTint(Phaser.Display.Color.GetColor(Phaser.Math.Between(120, 170), Phaser.Math.Between(10, 25), Phaser.Math.Between(10, 25)));
  scene.tweens.add({ targets: d, alpha: 0, delay: 20000, duration: 6000, onComplete: () => d.setVisible(false) });
  return d;
}

/**
 * Standard colliders for enemies. The integrator calls this once the world exists:
 *   addEnemyColliders(scene, scene.enemies, scene.player, scene.world)
 * Rising enemies don't collide with the player or each other.
 */
export function addEnemyColliders(scene, enemies, player, world) {
  const notRising = (a, b) => !(a.rising || b.rising) && !(a.dead || b.dead);
  scene.physics.add.collider(enemies, enemies, null, notRising, scene);
  if (player) scene.physics.add.collider(enemies, player, null, (e) => !e.rising && !e.dead, scene);
  if (world?.solids) scene.physics.add.collider(enemies, world.solids);
  if (world?.layer) scene.physics.add.collider(enemies, world.layer);
}
