export class AudioManager {
  private static instance: AudioManager;
  private scene!: Phaser.Scene;
  private music?: Phaser.Sound.BaseSound;
  public sfxVolume: number = 0.8;
  public musicVolume: number = 0.5;
  public isMuted: boolean = false;

  private constructor() {
    this.loadSettings();
  }

  public static getInstance(): AudioManager {
    if (!AudioManager.instance) {
      AudioManager.instance = new AudioManager();
    }
    return AudioManager.instance;
  }

  public init(scene: Phaser.Scene) {
    this.scene = scene;
  }

  public loadSettings() {
    try {
      const sfx = localStorage.getItem('opg_sfx_vol');
      const mus = localStorage.getItem('opg_mus_vol');
      if (sfx !== null) this.sfxVolume = parseFloat(sfx);
      if (mus !== null) this.musicVolume = parseFloat(mus);
    } catch (e) {
      // ignore
    }
  }

  public saveSettings() {
    try {
      localStorage.setItem('opg_sfx_vol', this.sfxVolume.toString());
      localStorage.setItem('opg_mus_vol', this.musicVolume.toString());
    } catch (e) {
      // ignore
    }
  }

  public playSfx(key: string, extraVolume: number = 1.0, rate: number = 1.0) {
    if (this.isMuted || this.sfxVolume <= 0 || !this.scene) return;
    try {
      const finalVol = Math.max(0, Math.min(1, this.sfxVolume * extraVolume));
      this.scene.sound.play(key, {
        volume: finalVol,
        rate: rate
      });
    } catch (e) {
      // Audio playback might be deferred until user interaction
    }
  }

  public playMusic(key: string = 'music_survivor') {
    if (!this.scene) return;
    if (this.music && this.music.isPlaying) return;

    try {
      if (this.music) {
        this.music.stop();
      }
      this.music = this.scene.sound.add(key, {
        volume: this.musicVolume,
        loop: true
      });
      this.music.play();
    } catch (e) {
      // AudioContext interaction requirement
    }
  }

  public stopMusic() {
    if (this.music) {
      this.music.stop();
    }
  }

  public setSfxVolume(vol: number) {
    this.sfxVolume = Math.max(0, Math.min(1, vol));
    this.saveSettings();
  }

  public setMusicVolume(vol: number) {
    this.musicVolume = Math.max(0, Math.min(1, vol));
    if (this.music && 'setVolume' in this.music) {
      (this.music as any).setVolume(this.musicVolume);
    }
    this.saveSettings();
  }
}
