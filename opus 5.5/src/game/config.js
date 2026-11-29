import Phaser from 'phaser';
import { GAME_W, GAME_H } from './constants.js';
import { Boot } from '../scenes/Boot.js';
import { Menu } from '../scenes/Menu.js';
import { Settings } from '../scenes/Settings.js';
import { Game } from '../scenes/Game.js';
import { HUD } from '../scenes/HUD.js';
import { Pause } from '../scenes/Pause.js';
import { GameOver } from '../scenes/GameOver.js';

// Dev/test scenes: any file in src/scenes/dev/ exporting a Scene class is auto-registered (load with ?scene=<Key>).
const devScenes = Object.values(import.meta.glob('../scenes/dev/*.js', { eager: true })).flatMap((m) => Object.values(m));

export const config = {
    type: Phaser.AUTO,
    width: GAME_W,
    height: GAME_H,
    parent: 'game-container',
    backgroundColor: '#05060a',
    pixelArt: false,
    antialias: true,
    roundPixels: true,
    scale: {
        mode: Phaser.Scale.EXPAND,
        autoCenter: Phaser.Scale.CENTER_BOTH
    },
    input: {
        activePointers: 4 // twin-stick multitouch
    },
    physics: {
        default: 'arcade',
        arcade: { debug: new URLSearchParams(location.search).has('physdebug'), gravity: { x: 0, y: 0 } }
    },
    fps: { target: 60 },
    scene: [Boot, Menu, Settings, Game, HUD, Pause, GameOver, ...devScenes]
};
