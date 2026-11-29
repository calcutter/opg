import { AudioManager } from '../audio/AudioManager';

export class GameOverScene extends Phaser.Scene {
  private survivedSeconds: number = 0;
  private kills: number = 0;

  constructor() {
    super('GameOverScene');
  }

  init(data: { survivedSeconds?: number; kills?: number }) {
    this.survivedSeconds = data.survivedSeconds || 0;
    this.kills = data.kills || 0;
  }

  create() {
    const { width, height } = this.scale;
    const audio = AudioManager.getInstance();

    // Dark crimson background
    this.add.rectangle(0, 0, width, height, 0x140406).setOrigin(0, 0);

    // Fog overlay
    this.add.tileSprite(0, 0, width, height, 'fog')
      .setOrigin(0, 0)
      .setAlpha(0.2)
      .setTint(0x882222);

    // Title
    this.add.text(width / 2, 200, 'OVERRUN IN THE DARK', {
      fontFamily: 'sans-serif',
      fontSize: '44px',
      fontStyle: 'bold',
      color: '#ee3333',
      stroke: '#000000',
      strokeThickness: 6,
      letterSpacing: 4,
    }).setOrigin(0.5);

    this.add.text(width / 2, 260, 'You did not survive until sunrise.', {
      fontFamily: 'sans-serif',
      fontSize: '18px',
      color: '#bb8888',
    }).setOrigin(0.5);

    // Stats Card
    const card = this.add.rectangle(width / 2, 380, 460, 150, 0x22080c, 0.9)
      .setStrokeStyle(2, 0x661820);

    const mins = Math.floor(this.survivedSeconds / 60);
    const secs = this.survivedSeconds % 60;
    const timeStr = `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;

    this.add.text(width / 2 - 160, 350, 'TIME SURVIVED:', {
      fontFamily: 'sans-serif',
      fontSize: '18px',
      fontStyle: 'bold',
      color: '#cccccc',
    }).setOrigin(0, 0.5);

    this.add.text(width / 2 + 160, 350, `${timeStr} / 05:00`, {
      fontFamily: 'sans-serif',
      fontSize: '22px',
      fontStyle: 'bold',
      color: '#ffdd66',
    }).setOrigin(1, 0.5);

    this.add.text(width / 2 - 160, 410, 'UNDEAD SLAIN:', {
      fontFamily: 'sans-serif',
      fontSize: '18px',
      fontStyle: 'bold',
      color: '#cccccc',
    }).setOrigin(0, 0.5);

    this.add.text(width / 2 + 160, 410, `${this.kills}`, {
      fontFamily: 'sans-serif',
      fontSize: '22px',
      fontStyle: 'bold',
      color: '#ff4444',
    }).setOrigin(1, 0.5);

    // "RETRY" Button
    this.createButton(width / 2 - 130, 520, 'RETRY', 0x882222, () => {
      audio.playSfx('ui_click', 0.8);
      this.cameras.main.fade(300, 0, 0, 0);
      this.time.delayedCall(300, () => {
        this.scene.start('GameScene');
      });
    });

    // "MAIN MENU" Button
    this.createButton(width / 2 + 130, 520, 'MAIN MENU', 0x24354c, () => {
      audio.playSfx('ui_click', 0.8);
      this.cameras.main.fade(300, 0, 0, 0);
      this.time.delayedCall(300, () => {
        this.scene.start('MenuScene');
      });
    });

    // Vignette
    this.add.image(width / 2, height / 2, 'vignette').setDisplaySize(width, height).setAlpha(0.7);
  }

  private createButton(x: number, y: number, text: string, color: number, callback: () => void) {
    const btnBg = this.add.rectangle(x, y, 220, 52, color, 0.95)
      .setStrokeStyle(2, 0x994444)
      .setInteractive({ useHandCursor: true });

    const btnText = this.add.text(x, y, text, {
      fontFamily: 'sans-serif',
      fontSize: '18px',
      fontStyle: 'bold',
      color: '#ffffff',
      letterSpacing: 2,
    }).setOrigin(0.5);

    btnBg.on('pointerover', () => {
      btnBg.setScale(1.05);
      btnText.setScale(1.05);
      AudioManager.getInstance().playSfx('ui_hover', 0.5);
    });
    btnBg.on('pointerout', () => {
      btnBg.setScale(1.0);
      btnText.setScale(1.0);
    });
    btnBg.on('pointerdown', callback);
  }
}
