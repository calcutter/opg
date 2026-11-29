import { AudioManager } from '../audio/AudioManager';

export class PauseScene extends Phaser.Scene {
  constructor() {
    super('PauseScene');
  }

  create() {
    const { width, height } = this.scale;
    const audio = AudioManager.getInstance();

    // Semi-transparent dark overlay
    this.add.rectangle(0, 0, width, height, 0x000000, 0.75).setOrigin(0, 0);

    const dialog = this.add.rectangle(width / 2, height / 2, 440, 480, 0x111624, 0.95)
      .setStrokeStyle(2, 0x3a4f6e);

    this.add.text(width / 2, height / 2 - 180, 'PAUSED', {
      fontFamily: 'sans-serif',
      fontSize: '28px',
      fontStyle: 'bold',
      color: '#ffdd66',
      letterSpacing: 4,
    }).setOrigin(0.5);

    // Resume
    this.createButton(width / 2, height / 2 - 80, 'RESUME', 0x228844, () => {
      audio.playSfx('ui_click', 0.8);
      this.scene.stop();
      this.scene.resume('GameScene');
    });

    // Settings
    this.createButton(width / 2, height / 2 - 10, 'SETTINGS', 0x24354c, () => {
      audio.playSfx('ui_click', 0.8);
      this.scene.launch('SettingsScene', { returnTo: 'PauseScene' });
      this.scene.pause();
    });

    // Restart
    this.createButton(width / 2, height / 2 + 60, 'RESTART', 0x773322, () => {
      audio.playSfx('ui_click', 0.8);
      this.scene.stop();
      this.scene.stop('GameScene');
      this.scene.start('GameScene');
    });

    // Main Menu
    this.createButton(width / 2, height / 2 + 130, 'MAIN MENU', 0x222838, () => {
      audio.playSfx('ui_click', 0.8);
      this.scene.stop();
      this.scene.stop('GameScene');
      this.scene.start('MenuScene');
    });
  }

  private createButton(x: number, y: number, text: string, color: number, callback: () => void) {
    const btnBg = this.add.rectangle(x, y, 260, 48, color, 0.95)
      .setStrokeStyle(2, 0x5588bb)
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
