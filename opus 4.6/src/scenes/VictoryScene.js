import Phaser from 'phaser';
import { GAME_WIDTH, GAME_HEIGHT } from '../constants.js';

export class VictoryScene extends Phaser.Scene {
  constructor() {
    super('Victory');
  }

  init(data) {
    this.kills = data.kills || 0;
  }

  create() {
    const cx = GAME_WIDTH / 2;
    const cy = GAME_HEIGHT / 2;

    const gradient = this.add.graphics();
    gradient.fillGradientStyle(0x1a0a2a, 0x1a0a2a, 0x4a2a0a, 0x6a3a0a, 1);
    gradient.fillRect(0, 0, GAME_WIDTH, GAME_HEIGHT);

    this.add.text(cx, cy - 120, 'DAWN BREAKS', {
      fontSize: '64px', fontFamily: 'monospace', color: '#ffdd44',
      fontStyle: 'bold',
    }).setOrigin(0.5);

    this.add.text(cx, cy - 40, 'You survived the night!', {
      fontSize: '24px', fontFamily: 'monospace', color: '#ffaa44',
    }).setOrigin(0.5);

    this.add.text(cx, cy + 20, `Kills: ${this.kills}`, {
      fontSize: '28px', fontFamily: 'monospace', color: '#ffffff',
    }).setOrigin(0.5);

    const sun = this.add.circle(cx, GAME_HEIGHT + 40, 60, 0xffdd44, 0.8);
    this.tweens.add({
      targets: sun,
      y: GAME_HEIGHT - 60,
      duration: 3000,
      ease: 'Sine.easeOut',
    });

    this.createButton(cx, cy + 120, 'PLAY AGAIN', () => {
      this.scene.start('Game');
    });

    this.createButton(cx, cy + 190, 'MAIN MENU', () => {
      this.scene.start('Menu');
    });
  }

  createButton(x, y, text, callback) {
    const btn = this.add.rectangle(x, y, 250, 45, 0x222222);
    btn.setStrokeStyle(2, 0xffdd44);
    btn.setInteractive({ useHandCursor: true });

    const label = this.add.text(x, y, text, {
      fontSize: '20px', fontFamily: 'monospace', color: '#ffdd44',
    }).setOrigin(0.5);

    btn.on('pointerover', () => btn.setFillStyle(0x332211));
    btn.on('pointerout', () => btn.setFillStyle(0x222222));
    btn.on('pointerup', callback);
  }
}
