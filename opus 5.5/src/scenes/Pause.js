import Phaser from 'phaser';
import { SCENES } from '../game/constants.js';

// STUB — owned by an implementation agent; replace entirely.
export class Pause extends Phaser.Scene {
    constructor() { super(SCENES.PAUSE); }
    create() {
        this.add.text(40, 40, 'Pause (stub)', { fontSize: '32px', color: '#ffffff' });
    }
}
