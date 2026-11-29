import Phaser from 'phaser';
import { COLORS, GAME_HEIGHT, GAME_WIDTH } from '../config.js';
import { loadSettings, runState } from '../state.js';

const FONT = '"Trebuchet MS", "Avenir Next", sans-serif';

function button(scene, x, y, width, label, onClick, accent = COLORS.gold) {
  const bg = scene.add.rectangle(x, y, width, 76, 0x111a24, 0.92)
    .setStrokeStyle(2, accent, 0.85).setInteractive({ useHandCursor: true });
  const shine = scene.add.rectangle(x - width / 2 + 8, y, 5, 58, accent, 0.8);
  const text = scene.add.text(x, y, label, {
    fontFamily: FONT, fontSize: '29px', fontStyle: 'bold', color: '#f4e5c2',
    letterSpacing: 5
  }).setOrigin(0.5);
  const all = [bg, shine, text];
  const focus = (yes) => {
    bg.setFillStyle(yes ? 0x263641 : 0x111a24, yes ? 1 : 0.92);
    bg.setStrokeStyle(yes ? 3 : 2, yes ? 0xf4e5c2 : accent, yes ? 1 : 0.85);
    text.setColor(yes ? '#ffffff' : '#f4e5c2');
    scene.tweens.killTweensOf(all);
    scene.tweens.add({ targets: all, x: `+=${yes ? 7 : -7}`, duration: 100, ease: 'Sine.out' });
  };
  bg.on('pointerover', () => focus(true));
  bg.on('pointerout', () => focus(false));
  bg.on('pointerdown', () => { bg.setScale(0.98); scene.game.audioDirector?.sfx?.('ui', { volume: 0.35 }); });
  bg.on('pointerup', () => { bg.setScale(1); onClick(); });
  return { bg, activate: onClick, focus, objects: all };
}

export class MenuScene extends Phaser.Scene {
  constructor() { super('Menu'); }

  create() {
    this.cameras.main.setBackgroundColor(COLORS.ink);
    this.drawBackdrop();
    this.add.text(92, 76, 'ONE PROMPT GAME', {
      fontFamily: FONT, fontSize: '17px', color: '#90aaa9', letterSpacing: 7
    }).setAlpha(0.9);

    this.add.text(86, 120, 'OPG', {
      fontFamily: FONT, fontSize: '184px', fontStyle: '900', color: '#f4e5c2',
      stroke: '#080b13', strokeThickness: 14, letterSpacing: -6
    });
    this.add.text(101, 318, 'FIVE MINUTES UNTIL DAWN', {
      fontFamily: FONT, fontSize: '24px', fontStyle: 'bold', color: '#e9b95c', letterSpacing: 6
    });
    this.add.text(102, 365,
      'The village is lost to the night.\nKeep moving. Find a weapon. See the sun rise.', {
        fontFamily: FONT, fontSize: '22px', color: '#b7c8c0', lineSpacing: 12
      });

    const start = button(this, 280, 545, 360, 'START RUN', () => this.startGame());
    const settings = button(this, 280, 645, 360, 'SETTINGS', () => this.scene.start('Settings'));
    this.buttons = [start, settings];
    this.focused = 0;
    start.focus(true);

    this.add.text(102, 744, 'MOVE  WASD / ARROWS     AIM  MOUSE     FIRE  HOLD CLICK     PAUSE  ESC', {
      fontFamily: FONT, fontSize: '14px', color: '#738a88', letterSpacing: 2, wordWrap: { width: 850 }
    });
    this.add.text(GAME_WIDTH - 44, GAME_HEIGHT - 38, 'v1.0  •  NIGHTFALL BUILD', {
      fontFamily: FONT, fontSize: '13px', color: '#536968', letterSpacing: 2
    }).setOrigin(1);

    this.keyboard = this.input.keyboard?.addKeys({
      up: Phaser.Input.Keyboard.KeyCodes.UP,
      down: Phaser.Input.Keyboard.KeyCodes.DOWN,
      w: Phaser.Input.Keyboard.KeyCodes.W,
      s: Phaser.Input.Keyboard.KeyCodes.S,
      enter: Phaser.Input.Keyboard.KeyCodes.ENTER,
      space: Phaser.Input.Keyboard.KeyCodes.SPACE
    });
    this.input.keyboard?.on('keydown-UP', () => this.moveFocus(-1));
    this.input.keyboard?.on('keydown-W', () => this.moveFocus(-1));
    this.input.keyboard?.on('keydown-DOWN', () => this.moveFocus(1));
    this.input.keyboard?.on('keydown-S', () => this.moveFocus(1));
    this.input.keyboard?.on('keydown-ENTER', () => this.buttons[this.focused].activate());
    this.input.keyboard?.on('keydown-SPACE', () => this.buttons[this.focused].activate());

    const settingsData = loadSettings();
    if (this.game.audioDirector) {
      this.game.audioDirector.setMusicVolume?.(settingsData.music);
      this.game.audioDirector.setSfxVolume?.(settingsData.sfx);
      this.game.audioDirector.playMusic?.('menu');
      this.game.audioDirector.startMusic?.('menu');
    }
    this.cameras.main.fadeIn(450, 8, 11, 19);
  }

  drawBackdrop() {
    const g = this.add.graphics();
    g.fillGradientStyle(0x080b13, 0x080b13, 0x152a31, 0x101b2b, 1);
    g.fillRect(0, 0, GAME_WIDTH, GAME_HEIGHT);
    g.fillStyle(0xb8d9d5, 0.12).fillCircle(1170, 176, 136);
    g.fillStyle(0xdff8ee, 0.8).fillCircle(1170, 176, 76);
    g.fillStyle(0x080b13, 0.95).fillCircle(1200, 150, 75);
    // Layered mountain silhouettes.
    g.fillStyle(0x1f343a, 0.82).fillTriangle(560, 650, 960, 205, 1280, 650);
    g.fillTriangle(900, 650, 1200, 315, 1510, 650);
    g.fillStyle(0x101f25, 1).fillTriangle(460, 710, 885, 325, 1230, 710);
    g.fillTriangle(900, 710, 1260, 390, 1580, 710);
    g.fillStyle(0x0b151b, 1).fillRect(0, 650, GAME_WIDTH, 250);
    for (let i = 0; i < 38; i += 1) {
      const x = (i * 83 + 31) % 1510;
      const h = 58 + ((i * 37) % 105);
      g.fillStyle(i % 3 === 0 ? 0x152a27 : 0x0d201e, 1);
      g.fillTriangle(x - h * 0.26, 725, x, 725 - h, x + h * 0.26, 725);
      g.fillRect(x - 4, 700, 8, 62);
    }
    // Torch and warm pool.
    g.fillStyle(0xe9b95c, 0.06).fillCircle(1055, 620, 190);
    g.fillStyle(0xf09a66, 0.12).fillCircle(1055, 620, 112);
    g.fillStyle(0x4a3328, 1).fillRect(1049, 614, 12, 86);
    this.flame = this.add.circle(1055, 602, 12, COLORS.gold, 1);
    this.add.circle(1055, 600, 5, 0xfff0b0, 1);
    this.tweens.add({ targets: this.flame, scaleX: 0.7, scaleY: 1.35, alpha: 0.7, yoyo: true, repeat: -1, duration: 260 });
    for (let i = 0; i < 44; i += 1) {
      const star = this.add.circle(720 + Math.random() * 700, 35 + Math.random() * 390, Math.random() * 1.5 + 0.5, 0xb8d9d5, Math.random() * 0.55 + 0.15);
      this.tweens.add({ targets: star, alpha: 0.08, yoyo: true, repeat: -1, duration: 1100 + Math.random() * 2100, delay: Math.random() * 900 });
    }
  }

  moveFocus(delta) {
    this.buttons[this.focused].focus(false);
    this.focused = Phaser.Math.Wrap(this.focused + delta, 0, this.buttons.length);
    this.buttons[this.focused].focus(true);
  }

  startGame() {
    runState.reset();
    this.game.audioDirector?.stopMusic?.();
    this.cameras.main.fadeOut(280, 8, 11, 19);
    this.time.delayedCall(285, () => this.scene.start('Game'));
  }
}
