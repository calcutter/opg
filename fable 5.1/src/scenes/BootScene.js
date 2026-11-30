import Phaser from 'phaser';
import { settings } from '../systems/Settings.js';
import { audio } from '../systems/AudioManager.js';

export default class BootScene extends Phaser.Scene {
  constructor() { super('Boot'); }
  create() {
    settings.load();
    audio.init(this.game);
    // Landscape lock hint for mobile browsers (Capacitor locks via native config)
    if (screen.orientation && screen.orientation.lock) {
      screen.orientation.lock('landscape').catch(() => {});
    }
    this.scene.start('Preload');
  }
}
