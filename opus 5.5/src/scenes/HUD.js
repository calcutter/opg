import Phaser from 'phaser';
import { SCENES } from '../game/constants.js';

// STUB — owned by an implementation agent; replace entirely.
export class HUD extends Phaser.Scene {
    constructor() { super(SCENES.HUD); }
    create() {
        this.add.text(40, 40, 'HUD (stub)', { fontSize: '32px', color: '#ffffff' });
    }
}
