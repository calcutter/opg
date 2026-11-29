import Phaser from 'phaser';
import { SettingsStore } from '../core/Settings';
import { Native, Platform } from '../core/Platform';

export class BootScene extends Phaser.Scene {
  constructor() { super('BootScene'); }

  create(): void {
    const s = SettingsStore.load();
    if (s.fullscreen && Platform.canFullscreen) {
      // Can't request fullscreen without a gesture; remember the intent for the menu.
      this.registry.set('wantFullscreen', true);
    }
    void Native;
    this.scene.start('PreloadScene');
  }
}
