import Phaser from 'phaser';
import { SCENES } from '../game/constants.js';

// STUB — owned by an implementation agent; replace entirely.
export class Game extends Phaser.Scene {
    constructor() { super(SCENES.GAME); }
    create() {
        this.add.text(40, 40, 'Game (stub)', { fontSize: '32px', color: '#ffffff' });
    }
}
