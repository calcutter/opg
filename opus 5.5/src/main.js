import Phaser from 'phaser';
import { config } from './game/config.js';

window.addEventListener('DOMContentLoaded', () => {
    const game = new Phaser.Game(config);
    window.__opg = game; // debug / automated testing hook
    // Prevent context menu (right-click) and iOS gestures from interfering
    document.addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('gesturestart', (e) => e.preventDefault());
});
