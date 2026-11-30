import Phaser from 'phaser';
import { GAME_W, GAME_H, NIGHT_MS, PLAYER, WEAPONS } from '../config.js';
import { audio } from '../systems/AudioManager.js';

/**
 * ?dev=ui  — stand-in for GameScene to exercise the HUD + InputManager.
 *   H damage -10   J heal +15   N / Q cycle weapon (random ammo)   M message
 *   T +30 s        K +1 kill    L flashlight toggle   O game over (win)   I game over (lose)
 *   (?touch=1 forces the virtual joysticks on desktop)
 */
const WORLD_W = 3000, WORLD_H = 2000;
const ORDER = ['shovel', 'handgun', 'shotgun'];

export default class DevUI extends Phaser.Scene {
  constructor() { super('DevUI'); }

  create() {
    this.physics.world.setBounds(0, 0, WORLD_W, WORLD_H);
    this.add.tileSprite(0, 0, WORLD_W, WORLD_H, 'tiles', 0).setOrigin(0);
    const g = this.add.graphics();
    g.lineStyle(1, 0xffffff, 0.08);
    for (let x = 0; x <= WORLD_W; x += 240) g.lineBetween(x, 0, x, WORLD_H);
    for (let y = 0; y <= WORLD_H; y += 240) g.lineBetween(0, y, WORLD_W, y);
    g.lineStyle(3, 0xffb347, 0.5).strokeRect(2, 2, WORLD_W - 4, WORLD_H - 4);
    for (let i = 0; i < 60; i++) {
      const x = Phaser.Math.Between(60, WORLD_W - 60), y = Phaser.Math.Between(60, WORLD_H - 60);
      this.add.image(x, y, Phaser.Math.RND.pick(['tree_pine_1', 'rock_med', 'gravestone', 'torch', 'crate']));
    }
    this.add.rectangle(0, 0, WORLD_W, WORLD_H, 0x060a1a, 0.55).setOrigin(0);

    this.player = this.physics.add.sprite(WORLD_W / 2, WORLD_H / 2, 'player_shovel');
    this.player.setCircle(PLAYER.radius, 36 - PLAYER.radius, 36 - PLAYER.radius).setCollideWorldBounds(true);
    this.player.hasFlashlight = false;
    this.player.flashlightOn = false;
    this.player.toggleFlashlight = () => {
      if (!this.player.hasFlashlight) { this.player.hasFlashlight = true; this.events.emit('hud:message', 'Flashlight acquired'); }
      this.player.flashlightOn = !this.player.flashlightOn;
      this.events.emit('hud:flashlight', this.player.flashlightOn);
      audio.play('flashlight_click');
    };
    this.player.nextWeapon = () => this.player.switchWeapon(ORDER[(ORDER.indexOf(this.weapon) + 1) % ORDER.length]);
    this.player.switchWeapon = (key) => {
      this.weapon = key;
      this.player.setTexture(`player_${key}`);
      const ammo = key === 'shovel' ? null : Phaser.Math.Between(0, WEAPONS[key].ammoPerPickup);
      this.events.emit('hud:weapon', key, ammo);
    };
    this.weapon = 'shovel';
    this.cameras.main.setBounds(0, 0, WORLD_W, WORLD_H).startFollow(this.player, true, 0.12, 0.12);

    this.hp = PLAYER.maxHp; this.kills = 0; this.elapsed = 0; this.fireTimer = 0;
    this.scene.launch('Hud', { gameScene: this });
    this.scene.bringToTop('Hud');   // dev scenes are appended after Hud in the scene list

    const kb = this.input.keyboard;
    kb.on('keydown-H', () => { this.hp = Math.max(0, this.hp - 10); this.events.emit('hud:hp', this.hp, PLAYER.maxHp); this.events.emit('hud:damage'); audio.play('player_hurt'); });
    kb.on('keydown-J', () => { this.hp = Math.min(PLAYER.maxHp, this.hp + 15); this.events.emit('hud:hp', this.hp, PLAYER.maxHp); audio.play('heal'); });
    kb.on('keydown-N', () => this.player.nextWeapon());
    kb.on('keydown-M', () => this.events.emit('hud:message', Phaser.Math.RND.pick(['Picked up shells', 'Crate smashed', 'A brute is coming', 'Low ammo!'])));
    kb.on('keydown-T', () => { this.elapsed = Math.min(NIGHT_MS, this.elapsed + 30000); });
    kb.on('keydown-K', () => { this.kills++; this.events.emit('hud:kills', this.kills); });
    kb.on('keydown-L', () => this.player.toggleFlashlight());
    kb.on('keydown-O', () => this.events.emit('game:over', { won: true, kills: this.kills, elapsedMs: NIGHT_MS }));
    kb.on('keydown-I', () => this.events.emit('game:over', { won: false, kills: this.kills, elapsedMs: this.elapsed }));
    this.events.on('game:pause', () => console.log('[dev/ui] game:pause'));
    this.events.on('game:resume', () => console.log('[dev/ui] game:resume'));

    this.debug = this.add.text(GAME_W / 2 - 300, GAME_H - 150, '', { fontFamily: 'Menlo, monospace', fontSize: 13, color: '#9fe0ff', backgroundColor: '#00000090', padding: { x: 6, y: 4 } }).setScrollFactor(0).setDepth(5);
    this.add.text(GAME_W / 2 - 300, GAME_H - 44, 'dev/ui:  H dmg  J heal  N/Q weapon  M msg  T +30s  K kill  L flashlight  O win  I lose', { fontFamily: 'Menlo, monospace', fontSize: 12, color: '#ffd27a', backgroundColor: '#00000090', padding: { x: 6, y: 4 } }).setScrollFactor(0).setDepth(5);

    this.time.delayedCall(50, () => { this.events.emit('hud:hp', this.hp, PLAYER.maxHp); this.events.emit('hud:weapon', 'shovel', null); this.events.emit('hud:kills', 0); });
  }

  update(time, delta) {
    const hudScene = this.scene.get('Hud');
    const im = hudScene && hudScene.inputManager;
    this.elapsed = Math.min(NIGHT_MS, this.elapsed + delta);
    this.events.emit('hud:time', this.elapsed, this.elapsed / NIGHT_MS);
    if (!im) return;

    im.update(this.player.x, this.player.y);
    this.player.setVelocity(im.moveX * PLAYER.speed, im.moveY * PLAYER.speed);
    if (im.aimActive || !im.isTouch) this.player.rotation = im.aimAngle;
    if (im.consume('nextWeapon')) this.player.nextWeapon();
    for (let i = 1; i <= 3; i++) if (im.consume(`weapon${i}`)) this.player.switchWeapon(ORDER[i - 1]);
    if (im.consume('flashlight')) this.player.toggleFlashlight();
    this.fireTimer -= delta;
    if (im.firing && this.fireTimer <= 0) {
      this.fireTimer = WEAPONS[this.weapon].cooldownMs;
      audio.play(this.weapon === 'shovel' ? 'shovel_swing' : `${this.weapon}_shot`);
      this.cameras.main.shake(40, 0.002);
    }

    this.debug.setText([
      `isTouch=${im.isTouch} enabled=${im.enabled}`,
      `move=(${im.moveX.toFixed(2)}, ${im.moveY.toFixed(2)})`,
      `aimAngle=${im.aimAngle.toFixed(2)} aimActive=${im.aimActive} firing=${im.firing}`,
      `aimWorld=(${Math.round(im.aimWorldX)}, ${Math.round(im.aimWorldY)}) player=(${Math.round(this.player.x)}, ${Math.round(this.player.y)})`,
      `weapon=${this.weapon} hp=${this.hp} kills=${this.kills} t=${Math.round(this.elapsed / 1000)}s flashlight=${this.player.flashlightOn}`,
    ].join('\n'));
  }
}
