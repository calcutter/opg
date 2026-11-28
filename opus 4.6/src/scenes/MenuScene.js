import Phaser from 'phaser';
import { GAME_WIDTH, GAME_HEIGHT } from '../constants.js';

export class MenuScene extends Phaser.Scene {
  constructor() {
    super('Menu');
  }

  create() {
    const cx = GAME_WIDTH / 2;
    const cy = GAME_HEIGHT / 2;

    this.add.rectangle(cx, cy, GAME_WIDTH, GAME_HEIGHT, 0x0a0a0a);

    for (let i = 0; i < 50; i++) {
      const x = Math.random() * GAME_WIDTH;
      const y = Math.random() * GAME_HEIGHT;
      const size = 1 + Math.random() * 2;
      const star = this.add.circle(x, y, size, 0xffffff, 0.3 + Math.random() * 0.5);
      this.tweens.add({
        targets: star,
        alpha: 0.1 + Math.random() * 0.3,
        duration: 1000 + Math.random() * 2000,
        yoyo: true,
        repeat: -1,
      });
    }

    const title = this.add.text(cx, cy - 160, 'OPG', {
      fontSize: '96px',
      fontFamily: 'monospace',
      color: '#44aa44',
      fontStyle: 'bold',
    }).setOrigin(0.5);

    this.tweens.add({
      targets: title,
      scaleX: 1.05,
      scaleY: 1.05,
      duration: 2000,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });

    const subtitle = this.add.text(cx, cy - 80, 'Survive Until Dawn', {
      fontSize: '24px',
      fontFamily: 'monospace',
      color: '#888888',
    }).setOrigin(0.5);

    this.createButton(cx, cy + 20, 'START GAME', () => {
      this.scene.start('Game');
    });

    this.createButton(cx, cy + 90, 'SETTINGS', () => {
      this.scene.start('Settings');
    });

    const controls = this.add.text(cx, cy + 200, 'WASD to move • Mouse to aim & shoot • 1/2/3 switch weapons', {
      fontSize: '14px',
      fontFamily: 'monospace',
      color: '#555555',
    }).setOrigin(0.5);

    const mobile = this.add.text(cx, cy + 230, 'Touch: Left stick to move • Right stick to aim & fire', {
      fontSize: '14px',
      fontFamily: 'monospace',
      color: '#555555',
    }).setOrigin(0.5);
  }

  createButton(x, y, text, callback) {
    const btn = this.add.rectangle(x, y, 280, 50, 0x222222);
    btn.setStrokeStyle(2, 0x44aa44);
    btn.setInteractive({ useHandCursor: true });

    const label = this.add.text(x, y, text, {
      fontSize: '22px',
      fontFamily: 'monospace',
      color: '#44aa44',
    }).setOrigin(0.5);

    btn.on('pointerover', () => {
      btn.setFillStyle(0x334433);
      label.setColor('#66cc66');
    });

    btn.on('pointerout', () => {
      btn.setFillStyle(0x222222);
      label.setColor('#44aa44');
    });

    btn.on('pointerdown', () => {
      btn.setFillStyle(0x44aa44);
      label.setColor('#000000');
    });

    btn.on('pointerup', () => {
      callback();
    });
  }
}
