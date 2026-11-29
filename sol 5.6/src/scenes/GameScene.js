import Phaser from 'phaser';
import { WORLD_WIDTH, WORLD_HEIGHT, RUN_SECONDS, COLORS } from '../config.js';
import { runState } from '../state.js';
import { SeededRandom } from '../gameplay/SeededRandom.js';
import { VirtualControls } from '../ui/VirtualControls.js';

const K = {
  ground: 'ground-1', player: 'player', zombie: 'zombie', skeleton: 'skeleton',
  bullet: 'bullet', pellet: 'pellet', house: 'house', tree: 'tree', rock: 'rock',
  shrub: 'shrub', crate: 'crate', torch: 'torch', handgun: 'pickup-handgun',
  shotgun: 'pickup-shotgun', flashlight: 'pickup-flashlight', spark: 'spark', bridge: 'bridge'
};

const clamp = Phaser.Math.Clamp;

export class GameScene extends Phaser.Scene {
  constructor() { super('Game'); }

  create() {
    this.makeFallbackTextures();
    this.rng = new SeededRandom(runState.seed || Date.now());
    this.finished = false;
    this.elapsed = 0;
    this.lastHudSecond = -1;
    this.nextSpawnAt = 1500;
    this.spawnBudget = 0;
    this.lastShotAt = 0;
    this.lastMeleeAt = 0;
    this.playerHitAt = -9999;
    this.kills = 0;
    this.score = 0;
    this.weapon = 'shovel';
    this.ammo = { handgun: 0, shotgun: 0 };
    this.hasFlashlight = false;
    this.virtualMove = new Phaser.Math.Vector2();
    this.virtualAim = new Phaser.Math.Vector2(1, 0);
    this.virtualFire = false;
    this.virtualControlState = null;
    this.torches = [];
    this.damageables = [];

    this.physics.world.setBounds(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
    this.cameras.main.setBounds(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
    this.buildWorld();
    this.createActors();
    this.setupInput();
    this.virtualControls = new VirtualControls(this);
    ['moveStick', 'aimStick'].forEach((stickName) => {
      const stick = this.virtualControls?.[stickName];
      if (stick) Object.values(stick).forEach((item) => item?.setDepth?.(WORLD_HEIGHT + 200));
    });
    this.setupAtmosphere();
    this.setupPhysics();
    this.cameras.main.startFollow(this.player, true, 0.12, 0.12);
    this.cameras.main.setRoundPixels(true);
    this.cameras.main.fadeIn(900, 5, 9, 18);
    this.playMusic('night');
    this.publishHud(true);
    if (!this.scene.isActive('UI')) this.scene.launch('UI');
    this.scene.bringToTop('UI');

    // Scene lifetime cleanup matters on restart, especially for global mobile events.
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.teardownInput();
      this.virtualControls?.destroy?.();
      if (this.scene.isActive('UI')) this.scene.stop('UI');
    });
  }

  makeFallbackTextures() {
    const make = (key, w, h, draw) => {
      if (this.textures.exists(key)) return;
      const g = this.make.graphics({ x: 0, y: 0, add: false });
      draw(g, w, h);
      g.generateTexture(key, w, h);
      g.destroy();
    };
    make(K.ground, 128, 128, (g) => {
      g.fillStyle(0x263a35).fillRect(0, 0, 128, 128);
      for (let i = 0; i < 90; i++) g.fillStyle(i % 3 ? 0x2c443b : 0x344b3e, .55).fillRect((i * 47) % 128, (i * 83) % 128, 2, 2);
    });
    make(K.player, 42, 48, (g) => { g.fillStyle(0x21384b).fillCircle(21, 25, 18); g.fillStyle(0xf1d2a2).fillCircle(21, 12, 10); g.fillStyle(0xe9b95c).fillTriangle(35, 22, 42, 26, 34, 29); });
    make(K.zombie, 42, 46, (g) => { g.fillStyle(0x3b5943).fillCircle(21, 24, 18); g.fillStyle(0x72835a).fillCircle(21, 12, 10); g.fillStyle(0xe5d67c).fillCircle(17, 10, 2); g.fillCircle(25, 10, 2); });
    make(K.skeleton, 40, 48, (g) => { g.lineStyle(6, 0xc8c4a8).lineBetween(20, 18, 20, 40).lineBetween(8, 27, 32, 27).lineBetween(20, 39, 10, 47).lineBetween(20, 39, 30, 47); g.fillStyle(0xd9d6bc).fillCircle(20, 12, 11); g.fillStyle(0x1b2426).fillCircle(16, 10, 2).fillCircle(24, 10, 2); });
    make(K.bullet, 12, 5, (g) => g.fillStyle(0xffe39a).fillRoundedRect(0, 0, 12, 5, 2));
    make(K.pellet, 8, 4, (g) => g.fillStyle(0xffc96b).fillRect(0, 0, 8, 4));
    make(K.spark, 8, 8, (g) => g.fillStyle(0xffd477).fillCircle(4, 4, 4));
    make(K.house, 190, 150, (g) => { g.fillStyle(0x6a4b3b).fillRoundedRect(8, 30, 174, 112, 8); g.fillStyle(0x302c35).fillTriangle(0, 45, 95, 0, 190, 45); g.fillStyle(0x261f22).fillRect(78, 86, 34, 56); g.fillStyle(0xe8b66b).fillRect(25, 70, 32, 27); });
    make(K.tree, 92, 116, (g) => { g.fillStyle(0x362d27).fillRect(39, 70, 15, 43); g.fillStyle(0x142f2c).fillCircle(46, 46, 42); g.fillStyle(0x1f4338).fillCircle(30, 40, 25); g.fillCircle(62, 30, 27); });
    make(K.rock, 76, 62, (g) => { g.fillStyle(0x5d6662).fillPoints([{x:5,y:48},{x:15,y:15},{x:46,y:4},{x:71,y:28},{x:61,y:57},{x:18,y:60}], true); g.fillStyle(0x78807a).fillTriangle(15,15,46,4,37,30); });
    make(K.shrub, 54, 43, (g) => { g.fillStyle(0x284f39).fillCircle(17, 25, 16).fillCircle(35, 19, 18).fillCircle(43, 30, 12); });
    make(K.crate, 52, 52, (g) => { g.fillStyle(0x795332).fillRect(2, 2, 48, 48); g.lineStyle(5, 0xb07a45).strokeRect(3, 3, 46, 46).lineBetween(6, 7, 46, 45).lineBetween(46, 7, 6, 45); });
    make(K.torch, 24, 65, (g) => { g.fillStyle(0x55402d).fillRect(9, 20, 6, 45); g.fillStyle(0xff743d).fillCircle(12, 16, 10); g.fillStyle(0xffd15d).fillCircle(12, 13, 5); });
    make(K.handgun, 42, 28, (g) => { g.fillStyle(0x99a4a0).fillRect(3, 5, 36, 10); g.fillStyle(0x434b4d).fillPoints([{x:20,y:14},{x:33,y:14},{x:29,y:27},{x:20,y:27}], true); });
    make(K.shotgun, 62, 22, (g) => { g.fillStyle(0x777f7d).fillRect(2, 5, 58, 7); g.fillStyle(0x76502e).fillRect(17, 12, 28, 8); });
    make(K.flashlight, 42, 22, (g) => { g.fillStyle(0xc5c8ba).fillRect(4, 6, 26, 10); g.fillStyle(0xe9c65d).fillRect(30, 3, 10, 16); });
    make(K.bridge, 210, 130, (g) => { g.fillStyle(0x604a35).fillRect(0, 0, 210, 130); for (let x = 5; x < 210; x += 22) g.fillStyle(0x8b6742).fillRect(x, 3, 17, 124); });
  }

  buildWorld() {
    this.add.tileSprite(WORLD_WIDTH / 2, WORLD_HEIGHT / 2, WORLD_WIDTH, WORLD_HEIGHT, K.ground).setDepth(-20);
    const terrain = this.add.graphics().setDepth(-18);
    terrain.lineStyle(130, 0x554c3b, .8);
    const roadY = WORLD_HEIGHT * .51;
    terrain.beginPath().moveTo(0, roadY);
    for (let x = 0; x <= WORLD_WIDTH; x += 240) terrain.lineTo(x, roadY + Math.sin(x * .0025) * 90);
    terrain.strokePath();
    terrain.lineStyle(95, 0x5b503d, .72).beginPath().moveTo(WORLD_WIDTH * .48, 0).lineTo(WORLD_WIDTH * .51, WORLD_HEIGHT).strokePath();

    this.streamX = WORLD_WIDTH * .73;
    terrain.fillStyle(0x193c4d, 1);
    terrain.beginPath().moveTo(this.streamX - 90, 0);
    for (let y = 0; y <= WORLD_HEIGHT; y += 120) terrain.lineTo(this.streamCenter(y) - 90, y);
    for (let y = WORLD_HEIGHT; y >= 0; y -= 120) terrain.lineTo(this.streamCenter(y) + 90, y);
    terrain.closePath().fillPath();
    terrain.lineStyle(7, 0x416979, .55);
    for (let o = -50; o <= 50; o += 50) { terrain.beginPath().moveTo(this.streamCenter(0) + o, 0); for (let y = 0; y <= WORLD_HEIGHT; y += 100) terrain.lineTo(this.streamCenter(y) + o, y); terrain.strokePath(); }

    this.obstacles = this.physics.add.staticGroup();
    this.crates = this.physics.add.staticGroup();
    this.pickups = this.physics.add.group({ allowGravity: false, immovable: true });
    this.streamWalls = this.physics.add.staticGroup();
    this.bridgeYs = [roadY + Math.sin(this.streamX * .0025) * 90, WORLD_HEIGHT * .22, WORLD_HEIGHT * .82];
    for (const y of this.bridgeYs) this.add.image(this.streamCenter(y), y, K.bridge).setDepth(-7);
    for (let y = 70; y < WORLD_HEIGHT; y += 140) {
      if (this.bridgeYs.some((b) => Math.abs(b - y) < 115)) continue;
      const wall = this.add.zone(this.streamCenter(y), y, 190, 145);
      this.physics.add.existing(wall, true); this.streamWalls.add(wall);
    }

    const reserved = [{ x: WORLD_WIDTH / 2, y: WORLD_HEIGHT / 2, r: 430 }];
    const clear = (x, y, r = 100) => !reserved.some((p) => Phaser.Math.Distance.Between(x, y, p.x, p.y) < p.r + r) && Math.abs(x - this.streamCenter(y)) > 155;
    const place = (key, count, collision, scaleMin = .85, scaleMax = 1.15) => {
      for (let i = 0, tries = 0; i < count && tries < count * 12; tries++) {
        const x = this.rng.real(130, WORLD_WIDTH - 130), y = this.rng.real(120, WORLD_HEIGHT - 120);
        if (!clear(x, y, key === K.house ? 150 : 58)) continue;
        const obj = (collision ? this.obstacles.create(x, y, key) : this.add.image(x, y, key));
        obj.setScale(this.rng.real(scaleMin, scaleMax)).setDepth(y);
        if (collision) { obj.refreshBody(); reserved.push({ x, y, r: key === K.house ? 145 : 55 }); }
        i++;
      }
    };
    place(K.house, 22, true, .85, 1.12);
    place(K.tree, 105, true, .75, 1.25);
    place(K.rock, 48, true, .65, 1.2);
    place(K.shrub, 110, false, .65, 1.25);

    for (let i = 0; i < 34; i++) {
      let x, y, tries = 0;
      do { x = this.rng.real(160, WORLD_WIDTH - 160); y = this.rng.real(140, WORLD_HEIGHT - 140); tries++; } while (!clear(x, y, 50) && tries < 40);
      const c = this.crates.create(x, y, K.crate).setDepth(y); c.hp = 45; c.refreshBody(); this.damageables.push(c);
    }
    for (let i = 0; i < 26; i++) {
      const x = this.rng.real(160, WORLD_WIDTH - 160), y = this.rng.real(130, WORLD_HEIGHT - 130);
      if (Math.abs(x - this.streamCenter(y)) < 180) { i--; continue; }
      const t = this.add.image(x, y, K.torch).setDepth(y); this.torches.push(t);
    }
  }

  streamCenter(y) { return this.streamX + Math.sin(y * .0041) * 105 + Math.sin(y * .0012) * 55; }

  createActors() {
    this.enemies = this.physics.add.group({ collideWorldBounds: true });
    this.projectiles = this.physics.add.group({ allowGravity: false });
    this.player = this.physics.add.sprite(WORLD_WIDTH / 2, WORLD_HEIGHT / 2, K.player).setDepth(WORLD_HEIGHT + 10).setCollideWorldBounds(true);
    this.player.setCircle(17, 4, 10).setDrag(1500).setMaxVelocity(325);
    this.player.hp = 100; this.player.maxHp = 100; this.player.facing = 0;

    // Guaranteed early loadout choices; procedural crates provide later refills.
    this.makePickup(this.player.x + 220, this.player.y - 90, 'handgun', 100);
    this.makePickup(this.player.x - 250, this.player.y + 110, 'shotgun', 32);
    this.makePickup(this.player.x + 50, this.player.y + 310, 'flashlight', 1);
  }

  setupPhysics() {
    this.physics.add.collider(this.player, this.obstacles);
    this.physics.add.collider(this.player, this.crates);
    this.physics.add.collider(this.player, this.streamWalls);
    this.physics.add.collider(this.enemies, this.obstacles);
    this.physics.add.collider(this.enemies, this.crates);
    this.physics.add.collider(this.enemies, this.streamWalls);
    this.physics.add.overlap(this.player, this.pickups, (_, pickup) => this.collectPickup(pickup));
    this.physics.add.overlap(this.projectiles, this.enemies, (bullet, enemy) => this.hitEnemy(enemy, bullet.damage, bullet));
    this.physics.add.overlap(this.projectiles, this.crates, (bullet, crate) => { this.damageCrate(crate, bullet.damage); bullet.destroy(); });
    this.physics.add.collider(this.projectiles, this.obstacles, (bullet) => bullet.destroy());
    this.physics.add.collider(this.projectiles, this.streamWalls, (bullet) => bullet.destroy());
  }

  setupInput() {
    this.keys = this.input.keyboard.addKeys('W,A,S,D,UP,DOWN,LEFT,RIGHT,SPACE,ONE,TWO,THREE');
    this.pointerFire = false;
    this.input.on('pointerdown', (p) => { if (p.button === 0 && !this.virtualControls?.enabled) this.pointerFire = true; });
    this.input.on('pointerup', (p) => { if (p.button === 0 && !this.virtualControls?.enabled) this.pointerFire = false; });
    this.input.keyboard.on('keydown-ONE', () => this.selectWeapon('shovel'));
    this.input.keyboard.on('keydown-TWO', () => this.selectWeapon('handgun'));
    this.input.keyboard.on('keydown-THREE', () => this.selectWeapon('shotgun'));
    const bus = this.game.events;
    this.virtualHandlers = {
      move: (v, y) => this.setVirtualVector(this.virtualMove, v, y),
      aim: (v, y) => this.setVirtualVector(this.virtualAim, v, y),
      fireStart: () => { this.virtualFire = true; },
      fireEnd: () => { this.virtualFire = false; },
      weapon: (w) => this.selectWeapon(typeof w === 'string' ? w : w?.weapon)
    };
    ['virtual-move', 'controls:move', 'mobile:move'].forEach((e) => bus.on(e, this.virtualHandlers.move));
    ['virtual-aim', 'controls:aim', 'mobile:aim'].forEach((e) => bus.on(e, this.virtualHandlers.aim));
    ['virtual-fire-start', 'controls:fire:start', 'mobile:fire:start'].forEach((e) => bus.on(e, this.virtualHandlers.fireStart));
    ['virtual-fire-end', 'controls:fire:end', 'mobile:fire:end'].forEach((e) => bus.on(e, this.virtualHandlers.fireEnd));
    ['weapon:select', 'controls:weapon'].forEach((e) => bus.on(e, this.virtualHandlers.weapon));
    this.virtualHandlers.state = (state) => { this.virtualControlState = state || null; };
    this.virtualHandlers.pause = () => this.scene.pause();
    this.virtualHandlers.resume = () => this.scene.resume('Game');
    bus.on('virtual-controls', this.virtualHandlers.state);
    bus.on('ui:pause', this.virtualHandlers.pause);
    bus.on('ui:resume', this.virtualHandlers.resume);
  }

  teardownInput() {
    const bus = this.game.events;
    if (!this.virtualHandlers) return;
    ['virtual-move', 'controls:move', 'mobile:move'].forEach((e) => bus.off(e, this.virtualHandlers.move));
    ['virtual-aim', 'controls:aim', 'mobile:aim'].forEach((e) => bus.off(e, this.virtualHandlers.aim));
    ['virtual-fire-start', 'controls:fire:start', 'mobile:fire:start'].forEach((e) => bus.off(e, this.virtualHandlers.fireStart));
    ['virtual-fire-end', 'controls:fire:end', 'mobile:fire:end'].forEach((e) => bus.off(e, this.virtualHandlers.fireEnd));
    ['weapon:select', 'controls:weapon'].forEach((e) => bus.off(e, this.virtualHandlers.weapon));
    bus.off('virtual-controls', this.virtualHandlers.state);
    bus.off('ui:pause', this.virtualHandlers.pause);
    bus.off('ui:resume', this.virtualHandlers.resume);
  }

  setVirtualVector(target, value, y) {
    if (typeof value === 'object') target.set(Number(value.x) || 0, Number(value.y) || 0);
    else target.set(Number(value) || 0, Number(y) || 0);
    if (target.lengthSq() > 1) target.normalize();
  }

  setupAtmosphere() {
    this.lightLayer = this.add.container(0, 0).setDepth(WORLD_HEIGHT + 80);
    this.torchGlows = [];
    for (const torch of this.torches) {
      const glow = this.add.circle(torch.x, torch.y - 15, 105, 0xffa64d, .12).setBlendMode(Phaser.BlendModes.ADD);
      this.lightLayer.add(glow); this.torchGlows.push(glow);
    }
    this.playerGlow = this.add.circle(this.player.x, this.player.y, 150, 0xb8d9d5, .1).setBlendMode(Phaser.BlendModes.ADD);
    this.lightLayer.add(this.playerGlow);
    this.flashBeam = this.add.graphics().setBlendMode(Phaser.BlendModes.ADD).setDepth(WORLD_HEIGHT + 81);
    this.darkness = this.add.rectangle(0, 0, this.scale.width, this.scale.height, 0x07101e, .55).setOrigin(0).setScrollFactor(0).setDepth(WORLD_HEIGHT + 70);
    this.dawnWash = this.add.rectangle(0, 0, this.scale.width, this.scale.height, COLORS.dawn, 0).setOrigin(0).setScrollFactor(0).setDepth(WORLD_HEIGHT + 71).setBlendMode(Phaser.BlendModes.ADD);
    this.fogA = this.add.tileSprite(0, 0, this.scale.width * 1.3, 260, K.ground).setOrigin(0).setScrollFactor(0).setDepth(WORLD_HEIGHT + 90).setAlpha(.045).setTint(0xcad8d3);
    this.fogB = this.add.tileSprite(0, this.scale.height - 190, this.scale.width * 1.3, 240, K.ground).setOrigin(0).setScrollFactor(0).setDepth(WORLD_HEIGHT + 91).setAlpha(.035).setTint(0xb7c8c8);
  }

  update(time, delta) {
    if (this.finished || !this.player?.active) return;
    const dt = Math.min(delta, 50);
    this.elapsed += dt;
    this.updatePlayer(time);
    this.updateEnemies(time, dt);
    this.updateSpawning(time);
    this.updateProjectiles();
    this.updateAtmosphere(time);
    this.publishHud();
    if (this.elapsed >= RUN_SECONDS * 1000) this.finish(true);
  }

  updatePlayer(time) {
    this.virtualControls?.update?.();
    const controlState = this.virtualControls?.enabled ? this.virtualControls.getState() : this.virtualControlState;
    if (controlState) {
      this.virtualMove.set(Number(controlState.moveX) || 0, Number(controlState.moveY) || 0);
      this.virtualAim.set(Number(controlState.aimX) || 0, Number(controlState.aimY) || 0);
      this.virtualFire = Boolean(controlState.firing);
    }
    let x = (this.keys.D.isDown || this.keys.RIGHT.isDown ? 1 : 0) - (this.keys.A.isDown || this.keys.LEFT.isDown ? 1 : 0);
    let y = (this.keys.S.isDown || this.keys.DOWN.isDown ? 1 : 0) - (this.keys.W.isDown || this.keys.UP.isDown ? 1 : 0);
    if (Math.abs(this.virtualMove.x) + Math.abs(this.virtualMove.y) > .08) { x = this.virtualMove.x; y = this.virtualMove.y; }
    const move = new Phaser.Math.Vector2(x, y);
    if (move.lengthSq() > 1) move.normalize();
    this.player.setVelocity(move.x * 315, move.y * 315);
    let aim;
    if (this.virtualAim.lengthSq() > .08 && (this.virtualFire || Math.abs(this.virtualAim.x - 1) > .01 || Math.abs(this.virtualAim.y) > .01)) aim = this.virtualAim.clone();
    else {
      const p = this.input.activePointer.positionToCamera(this.cameras.main);
      aim = new Phaser.Math.Vector2(p.x - this.player.x, p.y - this.player.y);
    }
    if (aim.lengthSq() < .01) aim.set(1, 0); else aim.normalize();
    this.player.facing = aim.angle();
    this.player.setRotation(this.player.facing + (move.lengthSq() > .01 ? Math.sin(time * .012) * .035 : 0));
    const firing = this.pointerFire || this.virtualFire || this.keys.SPACE.isDown;
    if (firing) this.tryAttack(time, aim);
    this.player.setDepth(this.player.y + 20);
  }

  tryAttack(time, aim) {
    if (this.weapon === 'shovel') {
      if (time - this.lastMeleeAt < 520) return;
      this.lastMeleeAt = time;
      this.swingShovel(aim);
      return;
    }
    const spec = this.weapon === 'handgun' ? { delay: 175, speed: 1050, damage: 18, life: 850, count: 1, spread: 0, key: K.bullet } : { delay: 720, speed: 850, damage: 25, life: 480, count: 7, spread: .35, key: K.pellet };
    if (time - this.lastShotAt < spec.delay || this.ammo[this.weapon] <= 0) {
      if (this.ammo[this.weapon] <= 0) this.selectWeapon('shovel');
      return;
    }
    this.lastShotAt = time; this.ammo[this.weapon]--;
    for (let i = 0; i < spec.count; i++) {
      const a = aim.angle() + (this.rng.next() - .5) * spec.spread;
      const b = this.projectiles.create(this.player.x + Math.cos(a) * 30, this.player.y + Math.sin(a) * 30, spec.key);
      b.setRotation(a).setVelocity(Math.cos(a) * spec.speed, Math.sin(a) * spec.speed).setDepth(WORLD_HEIGHT + 5);
      b.damage = spec.damage; b.expires = this.time.now + spec.life;
    }
    this.burst(this.player.x + aim.x * 36, this.player.y + aim.y * 36, 5, 0xffd47a);
    this.sfx(this.weapon === 'handgun' ? 'handgun' : 'shotgun');
    this.cameras.main.shake(this.weapon === 'shotgun' ? 85 : 35, this.weapon === 'shotgun' ? .006 : .002);
  }

  swingShovel(aim) {
    const angle = aim.angle();
    const arc = this.add.arc(this.player.x, this.player.y, 82, Phaser.Math.RadToDeg(angle) - 58, Phaser.Math.RadToDeg(angle) + 58, false, 0xd9d2b1, .34).setDepth(WORLD_HEIGHT + 12);
    this.tweens.add({ targets: arc, alpha: 0, scale: 1.22, duration: 150, onComplete: () => arc.destroy() });
    for (const e of this.enemies.getChildren()) {
      if (!e.active || e.emerging) continue;
      const dx = e.x - this.player.x, dy = e.y - this.player.y, dist = Math.hypot(dx, dy);
      if (dist < 105 && Math.abs(Phaser.Math.Angle.Wrap(Math.atan2(dy, dx) - angle)) < 1.02) this.hitEnemy(e, 34, null, aim.x * 230, aim.y * 230);
    }
    for (const c of this.crates.getChildren()) {
      if (c.active && Phaser.Math.Distance.Between(c.x, c.y, this.player.x, this.player.y) < 105) this.damageCrate(c, 26);
    }
    this.sfx('shovel');
  }

  updateEnemies(time) {
    const active = this.enemies.getChildren();
    for (const e of active) {
      if (!e.active || e.emerging) continue;
      const dx = this.player.x - e.x, dy = this.player.y - e.y, d = Math.max(1, Math.hypot(dx, dy));
      e.setVelocity(dx / d * e.speed, dy / d * e.speed).setDepth(e.y + 10);
      e.setFlipX(dx < 0);
      if (d < 45 && time - this.playerHitAt > 650) {
        this.playerHitAt = time; this.damagePlayer(e.damage);
        e.setVelocity(-dx / d * 220, -dy / d * 220);
      }
    }
  }

  updateSpawning(time) {
    if (time < this.nextSpawnAt || this.enemies.countActive(true) >= 105) return;
    const progress = this.elapsed / (RUN_SECONDS * 1000);
    const interval = Phaser.Math.Linear(1180, 260, Math.min(1, progress));
    this.nextSpawnAt = time + interval * this.rng.real(.72, 1.2);
    const count = 1 + Math.floor(progress * 3) + (this.rng.chance(progress * .35) ? 2 : 0);
    for (let i = 0; i < count; i++) this.spawnEnemy(progress);
  }

  spawnEnemy(progress) {
    const angle = this.rng.real(0, Math.PI * 2), dist = this.rng.real(650, 920);
    const x = clamp(this.player.x + Math.cos(angle) * dist, 70, WORLD_WIDTH - 70);
    const y = clamp(this.player.y + Math.sin(angle) * dist, 70, WORLD_HEIGHT - 70);
    const skeleton = this.rng.chance(.22 + progress * .34);
    const e = this.enemies.create(x, y, skeleton ? K.skeleton : K.zombie).setAlpha(0).setScale(.35).setDepth(y);
    e.setCircle(17, 3, 7); e.emerging = true; e.hp = skeleton ? 48 + progress * 30 : 70 + progress * 45;
    e.speed = skeleton ? 125 + progress * 35 : 82 + progress * 30; e.damage = skeleton ? 9 : 13;
    const dirt = this.add.ellipse(x, y + 18, 80, 35, 0x2b221d, .8).setDepth(y - 1).setScale(.2);
    this.tweens.add({ targets: dirt, scale: 1, duration: 330, yoyo: true, hold: 400, onComplete: () => dirt.destroy() });
    this.tweens.add({ targets: e, alpha: 1, scale: 1, y: y - 12, duration: 720, ease: 'Back.Out', onComplete: () => { if (e.active) e.emerging = false; } });
    this.sfx('emerge', .35);
  }

  hitEnemy(enemy, damage, bullet, knockX = 0, knockY = 0) {
    if (!enemy.active || enemy.emerging) { if (bullet) bullet.destroy(); return; }
    enemy.hp -= damage;
    enemy.setTintFill(0xffffff); this.time.delayedCall(55, () => enemy.active && enemy.clearTint());
    if (knockX || knockY) enemy.setVelocity(knockX, knockY);
    this.burst(enemy.x, enemy.y, 4, 0xb43f49);
    if (bullet) bullet.destroy();
    if (enemy.hp <= 0) {
      const x = enemy.x, y = enemy.y;
      enemy.destroy(); this.kills++; this.score += 100;
      this.burst(x, y, 12, 0x9f3944); this.sfx('enemyDown', .7);
      if (this.rng.chance(.045)) this.makePickup(x, y, this.rng.chance(.25) ? 'shotgun' : 'handgun', this.rng.chance(.25) ? 12 : 35);
    }
  }

  damagePlayer(amount) {
    this.player.hp = Math.max(0, this.player.hp - amount);
    this.player.setTintFill(0xff5566); this.time.delayedCall(100, () => this.player?.active && this.player.clearTint());
    this.cameras.main.shake(130, .009); this.sfx('hurt'); this.burst(this.player.x, this.player.y, 7, 0xc6474f);
    this.publishHud(true);
    if (this.player.hp <= 0) this.finish(false);
  }

  damageCrate(crate, amount) {
    if (!crate.active) return;
    crate.hp -= amount; crate.setTintFill(0xffffff); this.time.delayedCall(60, () => crate.active && crate.clearTint());
    if (crate.hp > 0) return;
    const x = crate.x, y = crate.y; crate.destroy(); this.burst(x, y, 14, 0xa56d3e); this.sfx('crate');
    const roll = this.rng.next();
    if (roll < .42) this.makePickup(x, y, 'handgun', this.rng.between(24, 50));
    else if (roll < .66) this.makePickup(x, y, 'shotgun', this.rng.between(8, 18));
    else if (roll < .73 && !this.hasFlashlight) this.makePickup(x, y, 'flashlight', 1);
    else if (roll < .9) { this.player.hp = Math.min(this.player.maxHp, this.player.hp + 14); this.floatingText(x, y, '+14 HEALTH', 0x78d696); }
  }

  makePickup(x, y, kind, amount) {
    const key = kind === 'handgun' ? K.handgun : kind === 'shotgun' ? K.shotgun : K.flashlight;
    const p = this.pickups.create(x, y, key).setDepth(y + 3); p.kind = kind; p.amount = amount;
    this.tweens.add({ targets: p, y: y - 8, duration: 650, yoyo: true, repeat: -1, ease: 'Sine.InOut' });
    return p;
  }

  collectPickup(p) {
    if (!p.active) return;
    const kind = p.kind, amount = p.amount; p.destroy(); this.sfx('pickup');
    if (kind === 'flashlight') { this.hasFlashlight = true; this.floatingText(this.player.x, this.player.y - 45, 'FLASHLIGHT', 0xffdf70); }
    else { this.ammo[kind] += amount; this.weapon = kind; this.floatingText(this.player.x, this.player.y - 45, `${kind.toUpperCase()} +${amount}`, 0xffdf70); }
    this.publishHud(true);
  }

  selectWeapon(w) {
    if (!['shovel', 'handgun', 'shotgun'].includes(w)) return;
    if (w !== 'shovel' && this.ammo[w] <= 0) return;
    this.weapon = w; this.publishHud(true);
  }

  updateProjectiles() {
    for (const b of this.projectiles.getChildren()) if (b.active && (this.time.now > b.expires || b.x < 0 || b.x > WORLD_WIDTH || b.y < 0 || b.y > WORLD_HEIGHT)) b.destroy();
  }

  updateAtmosphere(time) {
    const progress = clamp(this.elapsed / (RUN_SECONDS * 1000), 0, 1);
    this.darkness.setAlpha(Phaser.Math.Linear(.55, .12, Math.pow(progress, 1.7)));
    this.dawnWash.setAlpha(Math.max(0, progress - .62) * .18);
    this.playerGlow.setPosition(this.player.x, this.player.y).setAlpha(.075 + Math.sin(time * .004) * .012);
    for (let i = 0; i < this.torchGlows.length; i++) this.torchGlows[i].setAlpha(.095 + Math.sin(time * .007 + i) * .025);
    this.flashBeam.clear();
    if (this.hasFlashlight) {
      const a = this.player.facing, len = 540, spread = .38;
      this.flashBeam.fillStyle(0xffefb5, .07).beginPath().moveTo(this.player.x, this.player.y)
        .lineTo(this.player.x + Math.cos(a - spread) * len, this.player.y + Math.sin(a - spread) * len)
        .lineTo(this.player.x + Math.cos(a) * (len + 130), this.player.y + Math.sin(a) * (len + 130))
        .lineTo(this.player.x + Math.cos(a + spread) * len, this.player.y + Math.sin(a + spread) * len).closePath().fillPath();
    }
    this.fogA.tilePositionX += .12; this.fogB.tilePositionX -= .07;
  }

  burst(x, y, count, color) {
    for (let i = 0; i < count; i++) {
      const dot = this.add.image(x, y, K.spark).setTint(color).setDepth(WORLD_HEIGHT + 20).setScale(this.rng.real(.35, .9));
      const a = this.rng.real(0, Math.PI * 2), d = this.rng.real(18, 65);
      this.tweens.add({ targets: dot, x: x + Math.cos(a) * d, y: y + Math.sin(a) * d, alpha: 0, scale: 0, duration: this.rng.between(180, 430), onComplete: () => dot.destroy() });
    }
  }

  floatingText(x, y, text, color) {
    const t = this.add.text(x, y, text, { fontFamily: 'monospace', fontSize: '20px', fontStyle: 'bold', color: `#${color.toString(16).padStart(6, '0')}`, stroke: '#071016', strokeThickness: 5 }).setOrigin(.5).setDepth(WORLD_HEIGHT + 50);
    this.tweens.add({ targets: t, y: y - 45, alpha: 0, duration: 900, onComplete: () => t.destroy() });
  }

  publishHud(force = false) {
    const second = Math.floor(this.elapsed / 1000);
    if (!force && second === this.lastHudSecond) return;
    this.lastHudSecond = second;
    const state = {
      health: Math.ceil(this.player.hp), maxHealth: this.player.maxHp, weapon: this.weapon,
      ammo: this.weapon === 'shovel' ? null : this.ammo[this.weapon], ammoByWeapon: { ...this.ammo },
      timeLeft: Math.max(0, RUN_SECONDS - second), elapsed: second, progress: clamp(second / RUN_SECONDS, 0, 1),
      timeRemaining: Math.max(0, RUN_SECONDS - second),
      reserve: this.weapon === 'shovel' ? null : this.ammo[this.weapon],
      kills: this.kills, score: this.score, flashlight: this.hasFlashlight, prompt: '', boss: null
    };
    Object.entries(state).forEach(([k, v]) => this.registry.set(k, v));
    this.registry.set('hud', state);
    this.game.events.emit('hud:update', state);
  }

  finish(victory) {
    if (this.finished) return;
    this.finished = true; this.player.setVelocity(0); this.physics.pause();
    runState.result = victory ? 'victory' : 'defeat'; runState.kills = this.kills;
    runState.score = this.score + Math.floor(this.elapsed / 1000) * 10 + (victory ? 2500 : 0);
    runState.timeSurvived = Math.min(RUN_SECONDS, this.elapsed / 1000);
    this.publishHud(true);
    this.game.events.emit('run:end', { victory, ...runState });
    this.sfx(victory ? 'victory' : 'defeat');
    this.cameras.main.fadeOut(1200, victory ? 245 : 25, victory ? 176 : 12, victory ? 100 : 18);
    this.time.delayedCall(1350, () => this.scene.start('Result', { victory, score: runState.score, kills: this.kills, time: runState.timeSurvived }));
  }

  sfx(name, volume = 1) {
    const a = this.game.audioDirector;
    try {
      if (a?.playSfx) a.playSfx(name, { volume });
      else if (a?.sfx) a.sfx(name, volume);
      else if (a?.play) a.play(name, { volume });
    } catch { /* Audio must never interrupt a run. */ }
  }

  playMusic(name) {
    const a = this.game.audioDirector;
    try {
      if (a?.playMusic) a.playMusic(name);
      else if (a?.music) a.music(name);
    } catch { /* optional audio director */ }
  }
}
