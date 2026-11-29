import Phaser from 'phaser';
import { SCENES } from '../game/constants.js';

// STUB — owned by an implementation agent; replace entirely.
export class Settings extends Phaser.Scene {
    constructor() { super(SCENES.SETTINGS); }
    create() {
        this.add.text(40, 40, 'Settings (stub)', { fontSize: '32px', color: '#ffffff' });
    }
}
