import Phaser from 'phaser';

// STUB - replaced by the owning agent.
export default class SettingsScene extends Phaser.Scene {
  constructor() { super('Settings'); }
  create() {
    this.add.text(720, 450, 'Settings (stub)', { fontFamily: 'Georgia, serif', fontSize: 40, color: '#ffffff' }).setOrigin(0.5);
  }
}
