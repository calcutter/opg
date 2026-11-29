import Phaser from 'phaser';
import { COLORS, GAME_HEIGHT, GAME_WIDTH, RUN_SECONDS } from '../config.js';
import { runState } from '../state.js';

const FONT = '"Trebuchet MS", "Avenir Next", sans-serif';
const clock = (seconds) => `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

export class ResultScene extends Phaser.Scene {
  constructor() { super('Result'); }
  init(data = {}) { this.result = { ...runState, ...data }; }

  create() {
    const victory = this.result.result === 'victory' || this.result.victory === true || this.result.timeSurvived >= RUN_SECONDS;
    this.cameras.main.setBackgroundColor(COLORS.ink);
    const g = this.add.graphics();
    if (victory) {
      g.fillGradientStyle(0x122735, 0x122735, 0xf09a66, 0xd56d55, 1).fillRect(0, 0, GAME_WIDTH, GAME_HEIGHT);
      g.fillStyle(0xffd98b, 0.94).fillCircle(GAME_WIDTH / 2, 620, 150);
      for (let i = 0; i < 11; i += 1) {
        const a = (i / 11) * Math.PI * 2;
        g.fillTriangle(GAME_WIDTH / 2 + Math.cos(a) * 175, 620 + Math.sin(a) * 175, GAME_WIDTH / 2 + Math.cos(a - 0.035) * 330, 620 + Math.sin(a - 0.035) * 330, GAME_WIDTH / 2 + Math.cos(a + 0.035) * 330, 620 + Math.sin(a + 0.035) * 330);
      }
      g.fillStyle(0x182a2a, 1).fillTriangle(0, 900, 380, 430, 780, 900).fillTriangle(520, 900, 980, 390, 1440, 900);
    } else {
      g.fillGradientStyle(0x080b13, 0x080b13, 0x27141d, 0x100d17, 1).fillRect(0, 0, GAME_WIDTH, GAME_HEIGHT);
      g.fillStyle(0xb8d9d5, 0.12).fillCircle(1130, 190, 170);
      g.fillStyle(0xcfe3db, 0.5).fillCircle(1130, 190, 112);
      g.fillStyle(0x080b13, 0.95).fillCircle(1170, 160, 109);
    }
    this.add.rectangle(0, 0, GAME_WIDTH, GAME_HEIGHT, 0x080b13, victory ? 0.15 : 0.28).setOrigin(0);
    this.add.text(GAME_WIDTH / 2, 118, victory ? 'DAWN BREAKS' : 'THE NIGHT TAKES YOU', {
      fontFamily: FONT, fontSize: victory ? '62px' : '54px', fontStyle: 'bold', color: victory ? '#fff0c7' : '#f0c8c5', stroke: '#080b13', strokeThickness: 9, letterSpacing: 7
    }).setOrigin(0.5);
    this.add.text(GAME_WIDTH / 2, 196, victory ? 'You held the village until sunrise.' : 'The village still waits for morning.', {
      fontFamily: FONT, fontSize: '21px', color: victory ? '#ffe1b1' : '#a8b9b4', letterSpacing: 2
    }).setOrigin(0.5);

    this.add.rectangle(GAME_WIDTH / 2, 372, 650, 220, 0x080b13, 0.78).setStrokeStyle(2, victory ? COLORS.gold : COLORS.blood, 0.6);
    const survived = Phaser.Math.Clamp(Number(this.result.timeSurvived) || 0, 0, RUN_SECONDS);
    this.stat(GAME_WIDTH / 2 - 205, 322, 'SURVIVED', clock(survived));
    this.stat(GAME_WIDTH / 2, 322, 'KILLS', this.result.kills || 0);
    this.stat(GAME_WIDTH / 2 + 205, 322, 'SCORE', String(this.result.score || 0).padStart(6, '0'));
    this.add.text(GAME_WIDTH / 2, 443, victory ? 'THE MOUNTAINS REMEMBER' : `${clock(RUN_SECONDS - survived)} FROM SUNRISE`, { fontFamily: FONT, fontSize: '16px', fontStyle: 'bold', color: '#e9b95c', letterSpacing: 4 }).setOrigin(0.5);

    this.again = this.resultButton(GAME_WIDTH / 2, 566, 'PLAY AGAIN', () => this.restart());
    this.menu = this.resultButton(GAME_WIDTH / 2, 650, 'MAIN MENU', () => this.scene.start('Menu'), false);
    this.input.keyboard?.once('keydown-ENTER', () => this.restart());
    this.input.keyboard?.once('keydown-SPACE', () => this.restart());
    this.input.keyboard?.once('keydown-ESC', () => this.scene.start('Menu'));
    this.add.text(GAME_WIDTH / 2, 753, 'ENTER  PLAY AGAIN     ESC  MAIN MENU', { fontFamily: FONT, fontSize: '14px', color: '#879b97', letterSpacing: 3 }).setOrigin(0.5);
    this.cameras.main.fadeIn(800, 8, 11, 19);
    this.game.audioDirector?.sfx?.(victory ? 'victory' : 'defeat');
  }

  stat(x, y, label, value) {
    this.add.text(x, y, label, { fontFamily: FONT, fontSize: '13px', fontStyle: 'bold', color: '#8fa6a1', letterSpacing: 3 }).setOrigin(0.5);
    this.add.text(x, y + 48, String(value), { fontFamily: FONT, fontSize: '34px', fontStyle: 'bold', color: '#f4e5c2' }).setOrigin(0.5);
  }
  resultButton(x, y, label, action, primary = true) {
    const bg = this.add.rectangle(x, y, 350, 62, primary ? 0x35453e : 0x101a24, 0.96).setStrokeStyle(2, primary ? COLORS.gold : COLORS.blue, 0.85).setInteractive({ useHandCursor: true });
    const text = this.add.text(x, y, label, { fontFamily: FONT, fontSize: '20px', fontStyle: 'bold', color: '#f4e5c2', letterSpacing: 3 }).setOrigin(0.5);
    bg.on('pointerover', () => { bg.setFillStyle(0x4b5c4e); text.setColor('#ffffff'); });
    bg.on('pointerout', () => { bg.setFillStyle(primary ? 0x35453e : 0x101a24); text.setColor('#f4e5c2'); });
    bg.on('pointerup', action);
    return [bg, text];
  }
  restart() { runState.reset(); this.scene.start('Game'); }
}
