import { AudioManager } from '../audio/AudioManager';

export class MenuScene extends Phaser.Scene {
  constructor() {
    super('MenuScene');
  }

  create() {
    const { width, height } = this.scale;
    const audio = AudioManager.getInstance();
    audio.init(this);
    audio.playMusic();

    // Night mountain background
    this.add.rectangle(0, 0, width, height, 0x080c16).setOrigin(0, 0);

    // Drifting background fog
    const fogBg = this.add.tileSprite(0, 0, width, height, 'fog')
      .setOrigin(0, 0)
      .setAlpha(0.2)
      .setTint(0x556688);

    this.events.on('update', (_time: number, delta: number) => {
      fogBg.tilePositionX += 0.02 * delta;
    });

    // Flickering torch at left and right of title
    const torchL = this.add.image(width / 2 - 320, 240, 'torch').setScale(1.4);
    const torchR = this.add.image(width / 2 + 320, 240, 'torch').setScale(1.4);

    const glowL = this.add.image(width / 2 - 320, 220, 'light_torch').setScale(1.2).setAlpha(0.7).setBlendMode('ADD');
    const glowR = this.add.image(width / 2 + 320, 220, 'light_torch').setScale(1.2).setAlpha(0.7).setBlendMode('ADD');

    this.tweens.add({
      targets: [glowL, glowR],
      scaleX: 1.35,
      scaleY: 1.35,
      alpha: 0.9,
      duration: 250,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });

    // Game Title Logo
    const logo = this.add.image(width / 2, 190, 'logo').setScale(1.1);
    this.tweens.add({
      targets: logo,
      y: 196,
      duration: 1800,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });

    this.add.text(width / 2, 280, 'SURVIVE UNTIL DAWN • 5 MINUTES TO SUNRISE', {
      fontFamily: 'sans-serif',
      fontSize: '18px',
      fontStyle: 'bold',
      color: '#ddaa55',
      letterSpacing: 4,
    }).setOrigin(0.5);

    // "START GAME" Button
    this.createButton(width / 2, 410, 'START GAME', 0x228844, () => {
      audio.playSfx('ui_click', 0.9);
      this.cameras.main.fade(300, 0, 0, 0);
      this.time.delayedCall(300, () => {
        this.scene.start('GameScene');
      });
    });

    // "SETTINGS" Button
    this.createButton(width / 2, 490, 'SETTINGS', 0x2b3d54, () => {
      audio.playSfx('ui_click', 0.9);
      this.scene.start('SettingsScene', { returnTo: 'MenuScene' });
    });

    // High Score / Best Time
    let bestTime = 0;
    try {
      const record = localStorage.getItem('opg_best_time');
      if (record) bestTime = parseInt(record, 10);
    } catch (e) {}

    const mins = Math.floor(bestTime / 60);
    const secs = bestTime % 60;
    const bestStr = `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
    this.add.text(width / 2, 570, `RECORD SURVIVAL: ${bestStr} / 05:00`, {
      fontFamily: 'sans-serif',
      fontSize: '15px',
      color: '#8899aa',
    }).setOrigin(0.5);

    // Control instructions card
    const infoBg = this.add.rectangle(width / 2, height - 120, 880, 110, 0x111622, 0.75)
      .setStrokeStyle(1, 0x2a364d);

    this.add.text(width / 2, height - 150, 'CONTROLS', {
      fontFamily: 'sans-serif',
      fontSize: '14px',
      fontStyle: 'bold',
      color: '#ffbb44',
      letterSpacing: 2,
    }).setOrigin(0.5);

    const isTouch = this.sys.game.device.input.touch;
    const controlDesc = isTouch
      ? 'Mobile: Left Virtual Joystick = Move • Right Joystick = Aim & Shoot • SWAP Button = Switch Weapons'
      : 'Desktop: WASD / Arrows = Move • Mouse = Aim & Click to Attack • 1, 2, 3 / Q, E = Switch Weapons';

    this.add.text(width / 2, height - 120, controlDesc, {
      fontFamily: 'sans-serif',
      fontSize: '15px',
      color: '#cccccc',
    }).setOrigin(0.5);

    this.add.text(width / 2, height - 95, 'Find weapons & flashlight in scattered wooden crates around the mountain village.', {
      fontFamily: 'sans-serif',
      fontSize: '13px',
      color: '#8899aa',
    }).setOrigin(0.5);

    // Vignette
    this.add.image(width / 2, height / 2, 'vignette').setDisplaySize(width, height).setAlpha(0.6);
  }

  private createButton(x: number, y: number, text: string, color: number, callback: () => void) {
    const btnBg = this.add.rectangle(x, y, 260, 56, color, 0.95)
      .setStrokeStyle(2, 0x5588bb)
      .setInteractive({ useHandCursor: true });

    const btnText = this.add.text(x, y, text, {
      fontFamily: 'sans-serif',
      fontSize: '20px',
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
