import Phaser from 'phaser';
import { SCENES } from '../game/constants.js';

// STUB — owned by an implementation agent; replace entirely.
export class GameOver extends Phaser.Scene {
    constructor() { super(SCENES.GAMEOVER); }
    create() {
        this.add.text(40, 40, 'GameOver (stub)', { fontSize: '32px', color: '#ffffff' });
    }
}
