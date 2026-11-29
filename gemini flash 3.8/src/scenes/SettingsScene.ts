import { AudioManager } from '../audio/AudioManager';

export class SettingsScene extends Phaser.Scene {
  private returnTo: string = 'MenuScene';

  constructor() {
    super('SettingsScene');
  }

  init(data: { returnTo?: string }) {
    if (data && data.returnTo) {
      this.returnTo = data.returnTo;
    }
  }

  create() {
    const { width, height } = this.scale;
    const audio = AudioManager.getInstance();

    // Dark semi-transparent background
    this.add.rectangle(0, 0, width, height, 0x070b14, 0.92).setOrigin(0, 0);

    // Dialog card
    const card = this.add.rectangle(width / 2, height / 2, 600, 560, 0x111624, 0.95)
      .setStrokeStyle(2, 0x3a4f6e);

    this.add.text(width / 2, height / 2 - 230, 'AUDIO & DISPLAY SETTINGS', {
      fontFamily: 'sans-serif',
      fontSize: '24px',
      fontStyle: 'bold',
      color: '#ffcc55',
      letterSpacing: 2,
    }).setOrigin(0.5);

    // --- SFX VOLUME ROW ---
    const sfxY = height / 2 - 140;
    this.add.text(width / 2 - 220, sfxY, 'SFX VOLUME', {
      fontFamily: 'sans-serif',
      fontSize: '18px',
      fontStyle: 'bold',
      color: '#ffffff',
    }).setOrigin(0, 0.5);

    const sfxValText = this.add.text(width / 2 + 100, sfxY, `${Math.round(audio.sfxVolume * 100)}%`, {
      fontFamily: 'sans-serif',
      fontSize: '18px',
      fontStyle: 'bold',
      color: '#aaccff',
    }).setOrigin(0.5);

    this.createAdjustButton(width / 2 + 30, sfxY, '-', () => {
      audio.setSfxVolume(audio.sfxVolume - 0.1);
      sfxValText.setText(`${Math.round(audio.sfxVolume * 100)}%`);
      audio.playSfx('ui_click', 0.8);
    });

    this.createAdjustButton(width / 2 + 170, sfxY, '+', () => {
      audio.setSfxVolume(audio.sfxVolume + 0.1);
      sfxValText.setText(`${Math.round(audio.sfxVolume * 100)}%`);
      audio.playSfx('ui_click', 0.8);
    });

    // --- MUSIC VOLUME ROW ---
    const musY = height / 2 - 60;
    this.add.text(width / 2 - 220, musY, 'MUSIC VOLUME', {
      fontFamily: 'sans-serif',
      fontSize: '18px',
      fontStyle: 'bold',
      color: '#ffffff',
    }).setOrigin(0, 0.5);

    const musValText = this.add.text(width / 2 + 100, musY, `${Math.round(audio.musicVolume * 100)}%`, {
      fontFamily: 'sans-serif',
      fontSize: '18px',
      fontStyle: 'bold',
      color: '#aaccff',
    }).setOrigin(0.5);

    this.createAdjustButton(width / 2 + 30, musY, '-', () => {
      audio.setMusicVolume(audio.musicVolume - 0.1);
      musValText.setText(`${Math.round(audio.musicVolume * 100)}%`);
      audio.playSfx('ui_hover', 0.6);
    });

    this.createAdjustButton(width / 2 + 170, musY, '+', () => {
      audio.setMusicVolume(audio.musicVolume + 0.1);
      musValText.setText(`${Math.round(audio.musicVolume * 100)}%`);
      audio.playSfx('ui_hover', 0.6);
    });

    // --- FULLSCREEN / WINDOWED DESKTOP TOGGLE ---
    const fsY = height / 2 + 25;
    this.add.text(width / 2 - 220, fsY, 'DISPLAY MODE', {
      fontFamily: 'sans-serif',
      fontSize: '18px',
      fontStyle: 'bold',
      color: '#ffffff',
    }).setOrigin(0, 0.5);

    const isCurrentlyFullscreen = !!document.fullscreenElement;
    const fsBtnText = this.add.text(width / 2 + 100, fsY, isCurrentlyFullscreen ? 'FULLSCREEN' : 'WINDOWED', {
      fontFamily: 'sans-serif',
      fontSize: '16px',
      fontStyle: 'bold',
      color: '#ffdd66',
    }).setOrigin(0.5);

    const fsBtn = this.add.rectangle(width / 2 + 100, fsY, 150, 42, 0x24354c, 0.95)
      .setStrokeStyle(2, 0x4d6c94)
      .setInteractive({ useHandCursor: true });
    fsBtnText.setDepth(1);

    fsBtn.on('pointerdown', async () => {
      audio.playSfx('ui_click', 0.8);
      try {
        if (!document.fullscreenElement) {
          await document.documentElement.requestFullscreen();
          fsBtnText.setText('FULLSCREEN');
        } else {
          await document.exitFullscreen();
          fsBtnText.setText('WINDOWED');
        }
      } catch (err) {
        console.warn('Fullscreen toggle not supported in this container:', err);
      }
    });

    // --- VIRTUAL JOYSTICK MODE ---
    const joyY = height / 2 + 105;
    this.add.text(width / 2 - 220, joyY, 'TOUCH JOYSTICKS', {
      fontFamily: 'sans-serif',
      fontSize: '18px',
      fontStyle: 'bold',
      color: '#ffffff',
    }).setOrigin(0, 0.5);

    let joyPref = localStorage.getItem('opg_joystick_mode') || 'AUTO';
    const joyBtnText = this.add.text(width / 2 + 100, joyY, joyPref, {
      fontFamily: 'sans-serif',
      fontSize: '16px',
      fontStyle: 'bold',
      color: '#66ffaa',
    }).setOrigin(0.5);

    const joyBtn = this.add.rectangle(width / 2 + 100, joyY, 150, 42, 0x24354c, 0.95)
      .setStrokeStyle(2, 0x4d6c94)
      .setInteractive({ useHandCursor: true });
    joyBtnText.setDepth(1);

    joyBtn.on('pointerdown', () => {
      audio.playSfx('ui_click', 0.8);
      joyPref = (joyPref === 'AUTO') ? 'ALWAYS ON' : (joyPref === 'ALWAYS ON') ? 'OFF' : 'AUTO';
      joyBtnText.setText(joyPref);
      try {
        localStorage.setItem('opg_joystick_mode', joyPref);
      } catch (e) {}
    });

    // --- BACK / RETURN BUTTON ---
    const backBtn = this.add.rectangle(width / 2, height / 2 + 205, 220, 52, 0x2b3d54, 0.95)
      .setStrokeStyle(2, 0x5588bb)
      .setInteractive({ useHandCursor: true });

    this.add.text(width / 2, height / 2 + 205, 'BACK', {
      fontFamily: 'sans-serif',
      fontSize: '20px',
      fontStyle: 'bold',
      color: '#ffffff',
      letterSpacing: 2,
    }).setOrigin(0.5);

    backBtn.on('pointerover', () => {
      backBtn.setScale(1.05);
      audio.playSfx('ui_hover', 0.5);
    });
    backBtn.on('pointerout', () => backBtn.setScale(1.0));

    backBtn.on('pointerdown', () => {
      audio.playSfx('ui_click', 0.8);
      if (this.returnTo === 'PauseScene') {
        this.scene.stop();
        this.scene.resume('PauseScene');
      } else {
        this.scene.start(this.returnTo);
      }
    });
  }

  private createAdjustButton(x: number, y: number, text: string, callback: () => void) {
    const btn = this.add.rectangle(x, y, 40, 40, 0x24354c, 0.95)
      .setStrokeStyle(2, 0x4d6c94)
      .setInteractive({ useHandCursor: true });

    this.add.text(x, y, text, {
      fontFamily: 'sans-serif',
      fontSize: '22px',
      fontStyle: 'bold',
      color: '#ffffff',
    }).setOrigin(0.5);

    btn.on('pointerover', () => btn.setScale(1.1));
    btn.on('pointerout', () => btn.setScale(1.0));
    btn.on('pointerdown', callback);
  }
}
