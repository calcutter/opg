import Phaser from 'phaser';
import { SCENES, AUDIO_KEYS } from '../game/constants.js';
import { getSettings } from '../game/settings.js';
import { generateTextures } from '../gfx/textures.js';
import { AudioManager } from '../audio/AudioManager.js';

// Boot: generate all procedural textures, load generated audio, then go to Menu.
// URL params for testing: ?scene=Game (skip menu), ?seed=123
export class Boot extends Phaser.Scene {
    constructor() { super(SCENES.BOOT); }

    preload() {
        const { width, height } = this.scale;
        const bar = this.add.rectangle(width / 2 - 200, height / 2, 0, 6, 0xf0a040).setOrigin(0, 0.5);
        this.add.text(width / 2, height / 2 - 40, 'OPG', { fontFamily: 'serif', fontSize: '48px', color: '#e8e0cc' }).setOrigin(0.5);
        this.load.on('progress', (p) => { bar.width = 400 * p; });
        this.load.on('loaderror', (file) => console.warn('[Boot] failed to load', file.key));
        for (const k of [...AUDIO_KEYS.sfx, ...AUDIO_KEYS.music]) {
            this.load.audio(k, `assets/audio/${k}.wav`);
        }
    }

    create() {
        getSettings(this.game);
        generateTextures(this);
        AudioManager.init(this.game);
        const q = new URLSearchParams(location.search);
        const target = q.get('scene') || SCENES.MENU;
        this.scene.start(target, { seed: q.has('seed') ? Number(q.get('seed')) : undefined });
    }
}
