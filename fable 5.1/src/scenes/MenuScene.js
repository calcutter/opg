import Phaser from 'phaser';
import { GAME_W, GAME_H } from '../config.js';
import { audio } from '../systems/AudioManager.js';
import { settings } from '../systems/Settings.js';
import { isTouchDevice } from '../platform.js';
import { makeButton, makeLabel, makePanel, UI } from '../ui/widgets.js';

const VERSION = 'v0.1.0';

export default class MenuScene extends Phaser.Scene {
  constructor() { super('Menu'); }

  create() {
    const W = GAME_W, H = GAME_H;
    const touch = isTouchDevice() || new URLSearchParams(location.search).get('touch') === '1';
    this.overlayOpen = false;
    this.starting = false;

    // --- backdrop + drifting fog -------------------------------------------
    this.add.image(W / 2, H / 2, 'menu_bg').setDisplaySize(W, H);
    this.fogA = this.add.tileSprite(0, 0, W, H, 'fog_1').setOrigin(0).setAlpha(0.16).setBlendMode(Phaser.BlendModes.SCREEN);
    this.fogB = this.add.tileSprite(0, 0, W, H, 'fog_2').setOrigin(0).setAlpha(0.11).setBlendMode(Phaser.BlendModes.SCREEN);
    this.fogB.setTileScale(1.6, 1.6);
    this.add.image(W / 2, H / 2, 'vignette').setDisplaySize(W, H).setAlpha(0.7);

    // --- logo ----------------------------------------------------------------
    const glow = this.add.image(W / 2, 250, 'light_radial').setDisplaySize(900, 520).setTint(0xffb347).setAlpha(0.16).setBlendMode(Phaser.BlendModes.ADD);
    this.tweens.add({ targets: glow, alpha: { from: 0.12, to: 0.24 }, scaleX: '*=1.05', scaleY: '*=1.05', duration: 2600, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
    const logo = this.add.image(W / 2, 250, 'logo');

    makeLabel(this, W / 2, 404, 'Survive until sunrise  —  5:00', { font: 'heading', size: 26, color: UI.color.amber, origin: 0.5, align: 'center' }).setAlpha(0.95);

    // --- buttons ------------------------------------------------------------
    this.buttons = [];
    this.btnStart = makeButton(this, W / 2, 520, 'START', () => this.startGame(), { width: 340, height: 84, fontSize: 36 });
    this.btnSettings = makeButton(this, W / 2, 622, 'SETTINGS', () => this.openSettings(), { width: 340, height: 84, fontSize: 30 });
    this.buttons.push(this.btnStart, this.btnSettings);

    this.howTo = makeLabel(this, W / 2, 712, 'HOW TO PLAY', { font: 'heading', size: 22, color: UI.color.muted, origin: 0.5 });
    this.howTo.setInteractive({ useHandCursor: true });
    this.howTo.on('pointerover', () => { this.howTo.setColor(UI.color.amber); audio.play('ui_hover', { volume: 0.5 }); });
    this.howTo.on('pointerout', () => this.howTo.setColor(UI.color.muted));
    this.howTo.on('pointerup', () => { if (!this.overlayOpen) { audio.play('ui_click'); this.toggleHelp(); } });

    // --- footer -------------------------------------------------------------
    makeLabel(this, 24, H - 22, `OPG ${VERSION}`, { font: 'body', size: 15, color: UI.color.muted, origin: [0, 1] });
    makeLabel(this, W - 24, H - 22, touch ? 'Left stick: move   ·   Right stick: aim & fire' : 'Enter: start   ·   S: settings', { font: 'body', size: 15, color: UI.color.muted, origin: [1, 1] }).setAlpha(0.8);

    // --- help panel ----------------------------------------------------------
    this.buildHelp(touch);

    // --- staggered entrance ---------------------------------------------------
    this.cameras.main.fadeIn(500, 0, 0, 0);
    const entering = [this.btnStart, this.btnSettings, this.howTo];
    entering.forEach((o, i) => {
      const ty = o.y;
      o.setAlpha(0); o.y = ty + 30;
      this.tweens.add({ targets: o, alpha: 1, y: ty, duration: 450, delay: 120 + i * 110, ease: 'Back.easeOut' });
    });
    logo.setAlpha(0); logo.y = 220;
    this.tweens.add({ targets: logo, alpha: 1, y: 250, duration: 650, ease: 'Quad.easeOut', onComplete: () => {
      this.tweens.add({ targets: logo, y: 258, duration: 2400, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
    } });

    // --- keyboard ------------------------------------------------------------
    this.input.keyboard.on('keydown-ENTER', () => { if (!this.overlayOpen) this.startGame(); });
    this.input.keyboard.on('keydown-SPACE', () => { if (!this.overlayOpen) this.startGame(); });
    this.input.keyboard.on('keydown-S', () => { if (!this.overlayOpen) this.openSettings(); });
    this.input.keyboard.on('keydown-H', () => { if (this.helpPanel.visible || !this.overlayOpen) this.toggleHelp(); });
    this.input.keyboard.on('keydown-ESC', () => { if (this.helpPanel.visible) this.toggleHelp(false); });

    // --- audio ----------------------------------------------------------------
    audio.onUnlocked(() => {
      if (!this.sys.settings.active) return;   // (scene.isActive() is false while still in create())
      audio.playMusic('menu', { fade: 1200 });
      audio.playLoop('ambience_night', { volume: 0.35, fade: 2000 });
    });
    if (audio.locked) {
      this.tapHint = makeLabel(this, W / 2, H - 60, touch ? 'tap to enable sound' : 'click to enable sound', { font: 'body', size: 16, color: UI.color.muted, origin: 0.5 });
      this.tweens.add({ targets: this.tapHint, alpha: 0.3, duration: 800, yoyo: true, repeat: -1 });
      audio.onUnlocked(() => this.tapHint && this.tapHint.destroy());
    }

    this.events.on('settings:closed', () => this.setOverlay(false));
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.shutdown());
  }

  buildHelp(touch) {
    const W = GAME_W, H = GAME_H;
    const c = this.add.container(W / 2, H / 2).setDepth(20).setVisible(false).setAlpha(0);
    const pw = 640, ph = 420;
    c.add(makePanel(this, 0, 0, pw, ph));
    c.add(makeLabel(this, 0, -ph / 2 + 44, 'HOW TO PLAY', { font: 'heading', size: 32, color: UI.color.amber, origin: 0.5 }));
    const lines = touch
      ? [
        ['Move', 'Left half of the screen — drag the stick'],
        ['Aim', 'Right half — direction of the stick'],
        ['Attack', 'Push the right stick further'],
        ['Weapons', 'Tap the SWAP button'],
        ['Flashlight', 'Tap the torch button (once found)'],
        ['Pause', 'Button in the top-right'],
      ]
      : [
        ['Move', 'W A S D  /  arrow keys'],
        ['Aim', 'Mouse'],
        ['Attack', 'Left mouse button  /  Space'],
        ['Weapons', 'Q, Tab, wheel  ·  1  2  3'],
        ['Flashlight', 'F  (find it in a crate)'],
        ['Pause', 'Esc  /  P'],
      ];
    let y = -ph / 2 + 100;
    for (const [k, v] of lines) {
      c.add(makeLabel(this, -pw / 2 + 60, y, k, { font: 'heading', size: 22, color: UI.color.parchment, origin: [0, 0.5] }));
      c.add(makeLabel(this, -pw / 2 + 220, y, v, { font: 'body', size: 20, color: UI.color.muted, origin: [0, 0.5] }));
      y += 40;
    }
    c.add(makeLabel(this, 0, ph / 2 - 60, 'Break crates for weapons and ammo. Stay near the torches.\nHold out until the sun comes up.', { font: 'body', size: 17, color: UI.color.amber, origin: 0.5, align: 'center' }));
    const close = makeButton(this, 0, ph / 2 - 4, 'GOT IT', () => this.toggleHelp(false), { width: 180, height: 48, fontSize: 20 });
    c.add(close);
    this.helpPanel = c;
  }

  toggleHelp(force) {
    const show = force !== undefined ? force : !this.helpPanel.visible;
    if (show) settings.set('seenHelp', true);
    this.setOverlay(show);
    if (show) {
      this.helpPanel.setVisible(true).setScale(0.9);
      this.tweens.add({ targets: this.helpPanel, alpha: 1, scaleX: 1, scaleY: 1, duration: 180, ease: 'Back.easeOut' });
    } else {
      this.tweens.add({ targets: this.helpPanel, alpha: 0, scaleX: 0.9, scaleY: 0.9, duration: 120, onComplete: () => this.helpPanel.setVisible(false) });
    }
  }

  setOverlay(open) {
    this.overlayOpen = open;
    for (const b of this.buttons) b.setEnabled(!open);
    this.howTo.setAlpha(open ? 0.4 : 1);
  }

  openSettings() {
    if (this.overlayOpen || this.starting) return;
    this.setOverlay(true);
    this.scene.launch('Settings', { from: 'Menu' });
  }

  startGame() {
    if (this.starting || this.overlayOpen) return;
    this.starting = true;
    this.btnStart.flash();
    audio.play('ui_click');
    audio.playMusic('night', { fade: 900 });
    this.cameras.main.fadeOut(420, 0, 0, 0);
    this.cameras.main.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, () => this.scene.start('Game'));
  }

  update(time, delta) {
    const d = delta / 1000;
    this.fogA.tilePositionX += 14 * d;
    this.fogA.tilePositionY += 3 * d;
    this.fogB.tilePositionX -= 9 * d;
    this.fogB.tilePositionY += 2 * d;
  }

  shutdown() {
    this.events.off('settings:closed');
    if (this.scene.isActive('Settings')) this.scene.stop('Settings');
  }
}
