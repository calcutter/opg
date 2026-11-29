import { AudioManager } from '../audio/AudioManager';

export class VictoryScene extends Phaser.Scene {
  private kills: number = 0;

  constructor() {
    super('VictoryScene');
  }

  init(data: { kills?: number }) {
    this.kills = data.kills || 0;
  }

  create() {
    const { width, height } = this.scale;
    const audio = AudioManager.getInstance();

    // Golden morning dawn sky background
    this.add.rectangle(0, 0, width, height, 0x1f1828).setOrigin(0, 0);

    // Warm morning gradient
    const dawnGlow = this.add.rectangle(width / 2, height / 2, width, height, 0xee9933, 0.25);
    this.tweens.add({
      targets: dawnGlow,
      alpha: 0.45,
      duration: 2000,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });

    // Sun icon in center
    const sun = this.add.image(width / 2, 170, 'icon_sun').setScale(2.5);
    this.tweens.add({
      targets: sun,
      angle: 360,
      duration: 20000,
      repeat: -1,
    });

    // Title
    this.add.text(width / 2, 280, 'DAWN HAS ARRIVED', {
      fontFamily: 'sans-serif',
      fontSize: '44px',
      fontStyle: 'bold',
      color: '#ffea66',
      stroke: '#442200',
      strokeThickness: 6,
      letterSpacing: 4,
    }).setOrigin(0.5);

    this.add.text(width / 2, 330, 'You survived the night! The undead crumble under the morning sun.', {
      fontFamily: 'sans-serif',
      fontSize: '18px',
      color: '#ffe0bb',
    }).setOrigin(0.5);

    // Stats Card
    const card = this.add.rectangle(width / 2, 440, 480, 140, 0x241830, 0.9)
      .setStrokeStyle(2, 0xddaa44);

    this.add.text(width / 2 - 170, 415, 'SURVIVAL TIME:', {
      fontFamily: 'sans-serif',
      fontSize: '18px',
      fontStyle: 'bold',
      color: '#dddddd',
    }).setOrigin(0, 0.5);

    this.add.text(width / 2 + 170, 415, '05:00 (COMPLETE)', {
      fontFamily: 'sans-serif',
      fontSize: '20px',
      fontStyle: 'bold',
      color: '#55ff88',
    }).setOrigin(1, 0.5);

    this.add.text(width / 2 - 170, 465, 'UNDEAD BANISHED:', {
      fontFamily: 'sans-serif',
      fontSize: '18px',
      fontStyle: 'bold',
      color: '#dddddd',
    }).setOrigin(0, 0.5);

    this.add.text(width / 2 + 170, 465, `${this.kills}`, {
      fontFamily: 'sans-serif',
      fontSize: '22px',
      fontStyle: 'bold',
      color: '#ffdd66',
    }).setOrigin(1, 0.5);

    // "PLAY AGAIN" Button
    this.createButton(width / 2 - 130, 560, 'PLAY AGAIN', 0x228844, () => {
      audio.playSfx('ui_click', 0.8);
      this.cameras.main.fade(300, 0, 0, 0);
      this.time.delayedCall(300, () => {
        this.scene.start('GameScene');
      });
    });

    // "MAIN MENU" Button
    this.createButton(width / 2 + 130, 560, 'MAIN MENU', 0x2b3d54, () => {
      audio.playSfx('ui_click', 0.8);
      this.cameras.main.fade(300, 0, 0, 0);
      this.time.delayedCall(300, () => {
        this.scene.start('MenuScene');
      });
    });

    // Vignette
    this.add.image(width / 2, height / 2, 'vignette').setDisplaySize(width, height).setAlpha(0.4);
  }

  private createButton(x: number, y: number, text: string, color: number, callback: () => void) {
    const btnBg = this.add.rectangle(x, y, 220, 52, color, 0.95)
      .setStrokeStyle(2, 0xddaa44)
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
