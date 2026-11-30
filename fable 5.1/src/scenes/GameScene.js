import Phaser from 'phaser';

// STUB - replaced by the owning agent.
export default class GameScene extends Phaser.Scene {
  constructor() { super('Game'); }
  create() {
    this.add.text(720, 450, 'Game (stub)', { fontFamily: 'Georgia, serif', fontSize: 40, color: '#ffffff' }).setOrigin(0.5);
  }
}
