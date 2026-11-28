import Phaser from 'phaser';
import { GAME_WIDTH, GAME_HEIGHT } from '../constants.js';

export class GameOverScene extends Phaser.Scene {
  constructor() {
    super('GameOver');
  }

  init(data) {
    this.kills = data.kills || 0;
    this.survived = data.survived || 0;
  }

  create() {
    const cx = GAME_WIDTH / 2;
    const cy = GAME_HEIGHT / 2;

    this.add.rectangle(cx, cy, GAME_WIDTH, GAME_HEIGHT, 0x0a0000);

    this.add.text(cx, cy - 120, 'GAME OVER', {
      fontSize: '64px', fontFamily: 'monospace', color: '#aa2222',
      fontStyle: 'bold',
    }).setOrigin(0.5);

    this.add.text(cx, cy - 40, 'The darkness consumed you...', {
      fontSize: '20px', fontFamily: 'monospace', color: '#666',
    }).setOrigin(0.5);

    const mins = Math.floor(this.survived / 60);
    const secs = Math.floor(this.survived % 60);
    this.add.text(cx, cy + 20, `Survived: ${mins}:${secs.toString().padStart(2, '0')}`, {
      fontSize: '24px', fontFamily: 'monospace', color: '#888',
    }).setOrigin(0.5);

    this.add.text(cx, cy + 60, `Kills: ${this.kills}`, {
      fontSize: '24px', fontFamily: 'monospace', color: '#888',
    }).setOrigin(0.5);

    this.createButton(cx, cy + 140, 'TRY AGAIN', () => {
      this.scene.start('Game');
    });

    this.createButton(cx, cy + 210, 'MAIN MENU', () => {
      this.scene.start('Menu');
    });
  }

  createButton(x, y, text, callback) {
    const btn = this.add.rectangle(x, y, 250, 45, 0x222222);
    btn.setStrokeStyle(2, 0xaa2222);
    btn.setInteractive({ useHandCursor: true });

    const label = this.add.text(x, y, text, {
      fontSize: '20px', fontFamily: 'monospace', color: '#aa2222',
    }).setOrigin(0.5);

    btn.on('pointerover', () => btn.setFillStyle(0x331111));
    btn.on('pointerout', () => btn.setFillStyle(0x222222));
    btn.on('pointerup', callback);
  }
}
