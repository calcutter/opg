import Phaser from 'phaser';
import { COLORS, GAME_HEIGHT, GAME_WIDTH, RUN_SECONDS, isTouchDevice } from '../config.js';
import { runState } from '../state.js';

const FONT = '"Trebuchet MS", "Avenir Next", sans-serif';
const fmtTime = (seconds) => {
  const safe = Math.max(0, Math.ceil(Number(seconds) || 0));
  return `${String(Math.floor(safe / 60)).padStart(2, '0')}:${String(safe % 60).padStart(2, '0')}`;
};

export class UIScene extends Phaser.Scene {
  constructor() { super('UI'); }

  create() {
    this.hud = { health: 100, maxHealth: 100, weapon: 'SHOVEL', ammo: null, reserve: null, kills: 0, score: 0, timeRemaining: RUN_SECONDS, flashlight: false, prompt: '' };
    this.paused = false;
    this.drawHud();
    this.drawPauseOverlay();
    this.game.events.on('hud:update', this.onHudUpdate, this);
    this.game.events.on('hud:prompt', this.onPrompt, this);
    this.game.events.on('hud:toast', this.showToast, this);
    this.game.events.on('run:end', this.onRunEnd, this);
    this.game.events.on('game-over', this.onRunEnd, this);
    this.input.keyboard?.on('keydown-ESC', this.togglePause, this);
    this.events.once('shutdown', this.cleanup, this);
    this.refresh();
  }

  drawHud() {
    // Top-left player vitals.
    this.add.rectangle(34, 30, 410, 112, 0x080b13, 0.76).setOrigin(0).setStrokeStyle(1, 0xb8d9d5, 0.26);
    this.add.text(58, 46, 'VITALS', { fontFamily: FONT, fontSize: '13px', fontStyle: 'bold', color: '#8fa6a1', letterSpacing: 3 });
    this.add.rectangle(58, 81, 344, 25, 0x240f17, 0.96).setOrigin(0, 0.5).setStrokeStyle(2, 0x6b3c43, 0.9);
    this.healthBar = this.add.rectangle(60, 81, 340, 21, COLORS.blood, 1).setOrigin(0, 0.5);
    this.healthShine = this.add.rectangle(61, 76, 336, 4, 0xf47a72, 0.42).setOrigin(0);
    this.healthText = this.add.text(415, 81, '100 / 100', { fontFamily: FONT, fontSize: '16px', fontStyle: 'bold', color: '#f4e5c2' }).setOrigin(1, 0.5);
    this.weaponText = this.add.text(58, 111, 'SHOVEL', { fontFamily: FONT, fontSize: '21px', fontStyle: 'bold', color: '#e9b95c', letterSpacing: 2 });
    this.ammoText = this.add.text(415, 114, '∞', { fontFamily: FONT, fontSize: '20px', fontStyle: 'bold', color: '#f4e5c2' }).setOrigin(1, 0);

    // Center dawn timer.
    this.add.rectangle(GAME_WIDTH / 2, 27, 336, 108, 0x080b13, 0.78).setOrigin(0.5, 0).setStrokeStyle(1, COLORS.gold, 0.28);
    this.add.text(GAME_WIDTH / 2, 43, 'UNTIL SUNRISE', { fontFamily: FONT, fontSize: '13px', fontStyle: 'bold', color: '#9cb1aa', letterSpacing: 5 }).setOrigin(0.5);
    this.timerText = this.add.text(GAME_WIDTH / 2, 80, '05:00', { fontFamily: FONT, fontSize: '42px', fontStyle: 'bold', color: '#f4e5c2', letterSpacing: 4 }).setOrigin(0.5);
    this.dawnTrack = this.add.rectangle(GAME_WIDTH / 2, 116, 278, 7, 0x28363b, 1);
    this.dawnFill = this.add.rectangle(GAME_WIDTH / 2 - 139, 116, 1, 7, COLORS.dawn, 1).setOrigin(0, 0.5);
    this.dawnIcon = this.add.circle(GAME_WIDTH / 2 - 139, 116, 7, COLORS.gold, 1);

    // Right score module.
    this.add.rectangle(GAME_WIDTH - 34, 30, 310, 112, 0x080b13, 0.76).setOrigin(1, 0).setStrokeStyle(1, 0xb8d9d5, 0.26);
    this.add.text(GAME_WIDTH - 58, 48, 'NIGHT TALLY', { fontFamily: FONT, fontSize: '13px', fontStyle: 'bold', color: '#8fa6a1', letterSpacing: 3 }).setOrigin(1, 0);
    this.killText = this.add.text(GAME_WIDTH - 58, 81, '0 KILLS', { fontFamily: FONT, fontSize: '25px', fontStyle: 'bold', color: '#f4e5c2' }).setOrigin(1, 0.5);
    this.scoreText = this.add.text(GAME_WIDTH - 58, 118, 'SCORE  000000', { fontFamily: FONT, fontSize: '16px', color: '#e9b95c', letterSpacing: 2 }).setOrigin(1, 0.5);

    // Context prompt and status.
    this.promptPanel = this.add.rectangle(GAME_WIDTH / 2, GAME_HEIGHT - 90, 560, 54, 0x080b13, 0.82).setStrokeStyle(1, COLORS.cream, 0.36).setVisible(false);
    this.promptText = this.add.text(GAME_WIDTH / 2, GAME_HEIGHT - 90, '', { fontFamily: FONT, fontSize: '19px', fontStyle: 'bold', color: '#f4e5c2', letterSpacing: 1 }).setOrigin(0.5).setVisible(false);
    this.flashlightText = this.add.text(42, GAME_HEIGHT - 40, '○ FLASHLIGHT: NOT FOUND', { fontFamily: FONT, fontSize: '14px', fontStyle: 'bold', color: '#6f8582', letterSpacing: 2 });
    this.toastText = this.add.text(GAME_WIDTH / 2, 175, '', { fontFamily: FONT, fontSize: '27px', fontStyle: 'bold', color: '#f4e5c2', stroke: '#080b13', strokeThickness: 7, letterSpacing: 3 }).setOrigin(0.5).setAlpha(0);

    this.pauseButton = this.add.rectangle(GAME_WIDTH - 59, GAME_HEIGHT - 48, 52, 52, 0x080b13, 0.68).setStrokeStyle(2, 0xb8d9d5, 0.36).setInteractive({ useHandCursor: true });
    this.pauseLabel = this.add.text(GAME_WIDTH - 59, GAME_HEIGHT - 48, 'Ⅱ', { fontFamily: FONT, fontSize: '24px', fontStyle: 'bold', color: '#c5d9d1' }).setOrigin(0.5);
    this.pauseButton.on('pointerup', () => this.togglePause());
    if (isTouchDevice()) {
      this.flashlightText.setY(162);
      this.promptPanel.setY(194); this.promptText.setY(194);
      this.pauseButton.setY(176); this.pauseLabel.setY(176);
    }
  }

  drawPauseOverlay() {
    this.pauseShade = this.add.rectangle(0, 0, GAME_WIDTH, GAME_HEIGHT, 0x05070c, 0.78).setOrigin(0).setDepth(1000).setVisible(false).setInteractive();
    this.pauseCard = this.add.rectangle(GAME_WIDTH / 2, GAME_HEIGHT / 2, 540, 450, 0x101a24, 0.98).setDepth(1001).setStrokeStyle(2, COLORS.gold, 0.75).setVisible(false);
    this.pauseTitle = this.add.text(GAME_WIDTH / 2, 305, 'NIGHT PAUSED', { fontFamily: FONT, fontSize: '43px', fontStyle: 'bold', color: '#f4e5c2', letterSpacing: 6 }).setOrigin(0.5).setDepth(1002).setVisible(false);
    this.pauseSub = this.add.text(GAME_WIDTH / 2, 357, 'The horde is holding its breath.', { fontFamily: FONT, fontSize: '17px', color: '#91a6a1', letterSpacing: 2 }).setOrigin(0.5).setDepth(1002).setVisible(false);
    this.resumeButton = this.pauseMenuButton(425, 'RESUME', () => this.togglePause());
    this.restartButton = this.pauseMenuButton(510, 'RESTART RUN', () => this.restart());
    this.menuButton = this.pauseMenuButton(595, 'RETURN TO MENU', () => this.toMenu());
    this.pauseObjects = [this.pauseShade, this.pauseCard, this.pauseTitle, this.pauseSub, ...this.resumeButton, ...this.restartButton, ...this.menuButton];
  }

  pauseMenuButton(y, label, action) {
    const bg = this.add.rectangle(GAME_WIDTH / 2, y, 330, 58, 0x1d2c34, 1).setDepth(1002).setStrokeStyle(1, COLORS.blue, 0.65).setVisible(false).setInteractive({ useHandCursor: true });
    const text = this.add.text(GAME_WIDTH / 2, y, label, { fontFamily: FONT, fontSize: '19px', fontStyle: 'bold', color: '#f4e5c2', letterSpacing: 3 }).setOrigin(0.5).setDepth(1003).setVisible(false);
    bg.on('pointerover', () => bg.setFillStyle(0x354741).setStrokeStyle(2, COLORS.gold, 1));
    bg.on('pointerout', () => bg.setFillStyle(0x1d2c34).setStrokeStyle(1, COLORS.blue, 0.65));
    bg.on('pointerup', action);
    return [bg, text];
  }

  update() {
    const game = this.scene.get('Game');
    if (!game || this.paused) return;
    const player = game.player;
    const weapon = game.currentWeapon || player?.currentWeapon || player?.weapon;
    const patch = {};
    if (Number.isFinite(player?.health)) patch.health = player.health;
    if (Number.isFinite(player?.maxHealth)) patch.maxHealth = player.maxHealth;
    if (typeof weapon === 'string') patch.weapon = weapon;
    else if (weapon?.name || weapon?.type) patch.weapon = weapon.name || weapon.type;
    if (Number.isFinite(weapon?.ammo)) patch.ammo = weapon.ammo;
    if (Number.isFinite(game.timeRemaining)) patch.timeRemaining = game.timeRemaining;
    else if (Number.isFinite(game.elapsed)) patch.timeRemaining = RUN_SECONDS - game.elapsed / 1000;
    if (Number.isFinite(game.kills)) patch.kills = game.kills;
    if (Number.isFinite(game.score)) patch.score = game.score;
    if (Object.keys(patch).length) this.onHudUpdate(patch);
  }

  onHudUpdate(patch = {}) {
    Object.assign(this.hud, patch);
    if (patch.timeSurvived !== undefined && patch.timeRemaining === undefined) this.hud.timeRemaining = RUN_SECONDS - patch.timeSurvived;
    this.refresh();
  }

  refresh() {
    const ratio = Phaser.Math.Clamp(this.hud.health / Math.max(1, this.hud.maxHealth), 0, 1);
    this.healthBar.width = Math.max(0, 340 * ratio); this.healthShine.width = Math.max(0, 336 * ratio);
    this.healthBar.setFillStyle(ratio < 0.25 ? 0xff4756 : COLORS.blood);
    this.healthText.setText(`${Math.max(0, Math.ceil(this.hud.health))} / ${Math.ceil(this.hud.maxHealth)}`);
    this.weaponText.setText(String(this.hud.weapon || 'SHOVEL').toUpperCase());
    const ammo = this.hud.ammo == null ? '∞' : `${this.hud.ammo}${this.hud.reserve == null ? '' : ` / ${this.hud.reserve}`}`;
    this.ammoText.setText(ammo);
    this.timerText.setText(fmtTime(this.hud.timeRemaining));
    const progress = Phaser.Math.Clamp(1 - this.hud.timeRemaining / RUN_SECONDS, 0, 1);
    this.dawnFill.width = Math.max(1, 278 * progress); this.dawnIcon.x = GAME_WIDTH / 2 - 139 + 278 * progress;
    this.timerText.setColor(this.hud.timeRemaining <= 30 ? '#f09a66' : '#f4e5c2');
    this.killText.setText(`${Math.max(0, this.hud.kills | 0)} KILLS`);
    this.scoreText.setText(`SCORE  ${String(Math.max(0, this.hud.score | 0)).padStart(6, '0')}`);
    this.flashlightText.setText(this.hud.flashlight ? '● FLASHLIGHT: ACTIVE' : '○ FLASHLIGHT: NOT FOUND').setColor(this.hud.flashlight ? '#e9b95c' : '#6f8582');
    if (this.hud.prompt !== undefined) this.onPrompt(this.hud.prompt);
  }

  onPrompt(message = '') {
    const show = !!message;
    this.promptPanel.setVisible(show); this.promptText.setVisible(show).setText(String(message));
  }

  showToast(message = '') {
    this.toastText.setText(String(message)).setAlpha(0).setY(175).setScale(0.9);
    this.tweens.killTweensOf(this.toastText);
    this.tweens.add({ targets: this.toastText, alpha: 1, scale: 1, y: 190, duration: 180, ease: 'Back.out', hold: 950, yoyo: true });
  }

  togglePause() {
    const game = this.scene.get('Game');
    if (!game) return;
    this.paused = !this.paused;
    if (this.paused) { this.scene.pause('Game'); this.game.events.emit('ui:pause'); }
    else { this.scene.resume('Game'); this.game.events.emit('ui:resume'); }
    this.pauseObjects.forEach((object) => object.setVisible(this.paused));
  }

  restart() {
    if (this.scene.isPaused('Game')) this.scene.resume('Game');
    runState.reset(); this.scene.stop('Game'); this.scene.stop(); this.scene.start('Game');
  }
  toMenu() {
    if (this.scene.isPaused('Game')) this.scene.resume('Game');
    this.scene.stop('Game'); this.scene.stop(); this.scene.start('Menu');
  }
  onRunEnd(data = {}) {
    if (this._ending) return; this._ending = true;
    Object.assign(runState, data);
    // GameScene owns its cinematic fade and Result transition. Retire the HUD
    // just before that finishes so it cannot leak over the result screen.
    if (this.scene.isPaused('Game')) this.scene.resume('Game');
    this.time.delayedCall(1050, () => this.scene.stop());
  }
  cleanup() {
    this.game.events.off('hud:update', this.onHudUpdate, this);
    this.game.events.off('hud:prompt', this.onPrompt, this);
    this.game.events.off('hud:toast', this.showToast, this);
    this.game.events.off('run:end', this.onRunEnd, this);
    this.game.events.off('game-over', this.onRunEnd, this);
    this.input.keyboard?.off('keydown-ESC', this.togglePause, this);
  }
}
