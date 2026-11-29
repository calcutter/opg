import Phaser from 'phaser';
import { createTextures } from '../game/Art.js';
import { AudioDirector } from '../game/AudioDirector.js';

export class BootScene extends Phaser.Scene {
  constructor() { super('Boot'); }
  create() {
    createTextures(this);
    this.game.audioDirector = new AudioDirector(this.game);
    this.scene.start('Menu');
  }
}
