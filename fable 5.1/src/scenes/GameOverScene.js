import Phaser from 'phaser';

// STUB - replaced by the owning agent.
export default class GameOverScene extends Phaser.Scene {
  constructor() { super('GameOver'); }
  create() {
    this.add.text(720, 450, 'GameOver (stub)', { fontFamily: 'Georgia, serif', fontSize: 40, color: '#ffffff' }).setOrigin(0.5);
  }
}
