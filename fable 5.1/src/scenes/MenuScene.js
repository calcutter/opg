import Phaser from 'phaser';

// STUB - replaced by the owning agent.
export default class MenuScene extends Phaser.Scene {
  constructor() { super('Menu'); }
  create() {
    this.add.text(720, 450, 'Menu (stub)', { fontFamily: 'Georgia, serif', fontSize: 40, color: '#ffffff' }).setOrigin(0.5);
  }
}
