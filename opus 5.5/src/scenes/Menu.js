import Phaser from 'phaser';
import { SCENES } from '../game/constants.js';

// STUB — owned by an implementation agent; replace entirely.
export class Menu extends Phaser.Scene {
    constructor() { super(SCENES.MENU); }
    create() {
        this.add.text(40, 40, 'Menu (stub)', { fontSize: '32px', color: '#ffffff' });
    }
}
