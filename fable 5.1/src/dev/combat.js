import Phaser from 'phaser';
import { DEPTH, NIGHT_MS, WEAPONS } from '../config.js';
import FX from '../fx/Particles.js';
import Player from '../entities/Player.js';
import { addEnemyColliders } from '../entities/Enemy.js';
import Spawner from '../entities/Spawner.js';
import { createCrates } from '../entities/Crate.js';
import { createPickups } from '../entities/Pickup.js';
import WeaponSystem from '../weapons/WeaponSystem.js';

const ARENA_W = 3000, ARENA_H = 2000;

/**
 * Combat sandbox: ?dev=combat
 * WASD move, mouse aim, LMB fire, 1/2/3 weapons, Q next, F flashlight, G all weapons,
 * H heal, K kill all, T debug text, [ ] scrub the fake clock, N spawn 10 now.
 */
export default class DevCombat extends Phaser.Scene {
  constructor() { super('DevCombat'); }

  create() {
    this.physics.world.setBounds(0, 0, ARENA_W, ARENA_H);
    this.cameras.main.setBounds(0, 0, ARENA_W, ARENA_H);
    this.add.tileSprite(ARENA_W / 2, ARENA_H / 2, ARENA_W, ARENA_H, 'tiles', 0).setTint(0x2f5a2f).setDepth(DEPTH.GROUND);
    // subtle grid so movement reads
    const g = this.add.graphics().setDepth(DEPTH.GROUND + 0.5).setAlpha(0.15);
    g.lineStyle(1, 0x000000, 1);
    for (let x = 0; x <= ARENA_W; x += 96) g.lineBetween(x, 0, x, ARENA_H);
    for (let y = 0; y <= ARENA_H; y += 96) g.lineBetween(0, y, ARENA_W, y);

    // obstacles stand-in: scene.world.solids
    const solids = this.physics.add.staticGroup();
    const rects = [
      [700, 600, 260, 60], [2300, 600, 60, 300], [1500, 1400, 400, 70], [900, 1500, 80, 320],
      [2200, 1500, 300, 80], [1200, 400, 70, 260], [1850, 900, 120, 120], [400, 1100, 220, 60],
      [2600, 1100, 60, 400],
    ];
    for (const [x, y, w, h] of rects) {
      const r = this.add.rectangle(x, y, w, h, 0x4a4e5a).setStrokeStyle(2, 0x2a2e3a).setDepth(DEPTH.PROP_LOW);
      this.physics.add.existing(r, true);
      solids.add(r);
    }
    this.world = { solids, layer: null, rects };

    // systems
    this.fx = new FX(this);
    this.player = new Player(this, ARENA_W / 2, ARENA_H / 2);
    this.enemies = this.physics.add.group();
    this.pickups = createPickups(this);
    this.crates = createCrates(this, this.crateSpots(20));
    this.weapons = new WeaponSystem(this, this.player, { enemies: this.enemies, crates: this.crates });
    this.openCells = this.buildOpenCells();
    this.spawner = new Spawner(this, this.player, this.enemies, () => this.openCells);

    this.physics.add.collider(this.player, solids);
    this.physics.add.collider(this.player, this.crates);
    this.physics.add.collider(this.enemies, this.crates);
    addEnemyColliders(this, this.enemies, this.player, this.world);

    this.cameras.main.startFollow(this.player, true, 0.12, 0.12);

    // input
    this.keys = this.input.keyboard.addKeys('W,A,S,D,UP,LEFT,DOWN,RIGHT');
    this.input.mouse?.disableContextMenu();
    this.fakeElapsed = 0;
    this.showDebug = true;
    this.input.keyboard.on('keydown-ONE', () => this.player.switchWeapon('shovel'));
    this.input.keyboard.on('keydown-TWO', () => this.player.switchWeapon('handgun'));
    this.input.keyboard.on('keydown-THREE', () => this.player.switchWeapon('shotgun'));
    this.input.keyboard.on('keydown-Q', () => this.player.nextWeapon());
    this.input.keyboard.on('keydown-F', () => { this.player.toggleFlashlight(); console.log('[dev] flashlight', this.player.flashlightOn); });
    this.input.keyboard.on('keydown-G', () => { this.player.giveWeapon('handgun'); this.player.giveWeapon('shotgun'); this.player.giveFlashlight(); });
    this.input.keyboard.on('keydown-H', () => this.player.heal(100));
    this.input.keyboard.on('keydown-K', () => this.killAll());
    this.input.keyboard.on('keydown-T', () => { this.showDebug = !this.showDebug; this.debugText.setVisible(this.showDebug); });
    this.input.keyboard.on('keydown-OPEN_BRACKET', () => { this.fakeElapsed = Math.max(0, this.fakeElapsed - 15000); });
    this.input.keyboard.on('keydown-CLOSED_BRACKET', () => { this.fakeElapsed = Math.min(NIGHT_MS, this.fakeElapsed + 15000); });
    this.input.keyboard.on('keydown-N', () => { for (let i = 0; i < 10; i++) this.spawner.spawnOne(); });
    this.input.keyboard.on('keydown-R', () => { if (!this.player.alive) this.scene.restart(); });

    // hud stand-in
    const style = { fontFamily: 'monospace', fontSize: 16, color: '#e8e2d0', stroke: '#000', strokeThickness: 3 };
    this.debugText = this.add.text(12, 12, '', style).setScrollFactor(0).setDepth(DEPTH.OVERLAY);
    this.hudText = this.add.text(12, 860, '', { ...style, fontSize: 20, color: '#ffd080' }).setScrollFactor(0).setDepth(DEPTH.OVERLAY);
    this.msgText = this.add.text(720, 780, '', { ...style, fontSize: 26, color: '#ffffff' }).setOrigin(0.5).setScrollFactor(0).setDepth(DEPTH.OVERLAY).setAlpha(0);
    this.helpText = this.add.text(1428, 12, 'WASD move | mouse aim | LMB fire | 1/2/3 Q weapons | F light | G give | H heal | K kill | T debug | [ ] time | N spawn 10',
      { ...style, fontSize: 13, color: '#9aa' }).setOrigin(1, 0).setScrollFactor(0).setDepth(DEPTH.OVERLAY);
    this.hud = { hp: 100, max: 100, weapon: 'shovel', ammo: null, kills: 0, flashlight: false, dmgFlashes: 0, muzzle: 0 };
    const L = {
      'hud:hp': (hp, max) => { this.hud.hp = hp; this.hud.max = max; },
      'hud:weapon': (w, a) => { this.hud.weapon = w; this.hud.ammo = a; },
      'hud:kills': (n) => { this.hud.kills = n; },
      'hud:flashlight': (b) => { this.hud.flashlight = b; },
      'hud:damage': () => { this.hud.dmgFlashes++; this.cameras.main.flash(80, 120, 0, 0, false); },
      'fx:muzzle': () => { this.hud.muzzle++; },
      'hud:message': (t) => this.showMessage(t),
      'player:died': () => this.showMessage('YOU DIED - press R'),
      'enemy:died': () => { this.hud.died = (this.hud.died || 0) + 1; },
    };
    for (const [k, fn] of Object.entries(L)) this.events.on(k, fn);
    this.events.once('shutdown', () => { for (const [k, fn] of Object.entries(L)) this.events.off(k, fn); });
    this.player.emitWeapon();
  }

  showMessage(t) {
    this.msgText.setText(t).setAlpha(1);
    this.tweens.killTweensOf(this.msgText);
    this.tweens.add({ targets: this.msgText, alpha: 0, delay: 1200, duration: 500 });
  }

  killAll() {
    for (const e of this.enemies.getChildren()) if (e.active && !e.dead) e.takeDamage(99999, Math.random() * Math.PI * 2, 0);
  }

  inSolid(x, y, pad = 40) {
    for (const [rx, ry, w, h] of this.world.rects) {
      if (Math.abs(x - rx) < w / 2 + pad && Math.abs(y - ry) < h / 2 + pad) return true;
    }
    return false;
  }

  buildOpenCells() {
    const cells = [];
    for (let y = 72; y < ARENA_H - 48; y += 96) for (let x = 72; x < ARENA_W - 48; x += 96) {
      if (!this.inSolid(x, y, 50)) cells.push({ x, y });
    }
    return cells;
  }

  crateSpots(n) {
    const spots = [];
    let guard = 0;
    while (spots.length < n && guard++ < 500) {
      const x = Phaser.Math.Between(150, ARENA_W - 150), y = Phaser.Math.Between(150, ARENA_H - 150);
      if (this.inSolid(x, y, 60)) continue;
      if (Phaser.Math.Distance.Between(x, y, ARENA_W / 2, ARENA_H / 2) < 220) continue;
      if (spots.some((s) => Phaser.Math.Distance.Between(s.x, s.y, x, y) < 120)) continue;
      spots.push({ x, y });
    }
    return spots;
  }

  update(time, delta) {
    const dt = Math.min(delta, 50);
    const k = this.keys;
    const moveX = (k.D.isDown || k.RIGHT.isDown ? 1 : 0) - (k.A.isDown || k.LEFT.isDown ? 1 : 0);
    const moveY = (k.S.isDown || k.DOWN.isDown ? 1 : 0) - (k.W.isDown || k.UP.isDown ? 1 : 0);
    const ptr = this.input.activePointer;
    ptr.updateWorldPoint(this.cameras.main);
    const aimAngle = Math.atan2(ptr.worldY - this.player.y, ptr.worldX - this.player.x);
    this.player.update(dt, { moveX, moveY, aimAngle, aimActive: true, firing: ptr.isDown && ptr.leftButtonDown() });
    this.weapons.update(dt);
    this.fakeElapsed = Math.min(NIGHT_MS, this.fakeElapsed + dt);
    this.spawner.update(dt, this.fakeElapsed);
    this.crateManager.update(dt);

    if (this.showDebug) {
      const p = this.player;
      const fps = this.game.loop.actualFps.toFixed(0);
      const alive = this.enemies.countActive(true);
      this.debugText.setText(
        `fps ${fps}  enemies ${alive}/${this.spawner.cap} (pool ${this.enemies.getLength()})  bullets ${this.weapons.bullets.countActive(true)}\n` +
        `hp ${p.hp.toFixed(0)}/${p.maxHp}  weapon ${p.weapon}  ammo h${p.ammo.handgun} s${p.ammo.shotgun}  flashlight ${p.hasFlashlight ? (p.flashlightOn ? 'on' : 'off') : 'none'}\n` +
        `clock ${(this.fakeElapsed / 1000).toFixed(0)}s / ${NIGHT_MS / 1000}s  progress ${(this.spawner.progress * 100).toFixed(0)}%  interval ${this.spawner.interval.toFixed(0)}ms  spawned ${this.spawner.spawned}\n` +
        `crates ${this.crates.countActive(true)} broken ${this.crateManager.brokenCount}  pickups ${this.pickups.countActive(true)}`
      );
    }
    const h = this.hud;
    const wName = WEAPONS[h.weapon]?.name || h.weapon;
    this.hudText.setText(`[hud] HP ${h.hp}/${h.max}   ${wName}${h.ammo === null ? '' : ' x' + h.ammo}   kills ${h.kills}   light ${h.flashlight ? 'ON' : 'off'}   dmgEvents ${h.dmgFlashes}   muzzleEvents ${h.muzzle}`);
  }
}
