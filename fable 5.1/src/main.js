import Phaser from 'phaser';
import { GAME_W, GAME_H } from './config.js';
import BootScene from './scenes/BootScene.js';
import PreloadScene from './scenes/PreloadScene.js';
import MenuScene from './scenes/MenuScene.js';
import SettingsScene from './scenes/SettingsScene.js';
import GameScene from './scenes/GameScene.js';
import HudScene from './scenes/HudScene.js';
import GameOverScene from './scenes/GameOverScene.js';

// URL flags (dev only):  ?dev=<name>   boot into src/dev/<name>.js default-export scene after preload
//                        ?skipmenu=1   go straight into the game
//                        ?seed=123     fixed map seed
//                        ?debug=1      arcade debug bodies
export const FLAGS = Object.fromEntries(new URLSearchParams(location.search).entries());

const config = {
  type: Phaser.WEBGL,
  parent: 'game',
  width: GAME_W,
  height: GAME_H,
  backgroundColor: '#070a14',
  pixelArt: false,
  roundPixels: false,
  antialias: true,
  scale: {
    mode: Phaser.Scale.FIT,
    autoCenter: Phaser.Scale.NO_CENTER,   // #game flex-centers the canvas; Phaser's margins go stale in WKWebView
    width: GAME_W,
    height: GAME_H,
  },
  input: { activePointers: 4, touch: { capture: true } },
  physics: {
    default: 'arcade',
    arcade: { debug: FLAGS.debug === '1', gravity: { x: 0, y: 0 } },
  },
  fps: { target: 60, smoothStep: true },
  render: { powerPreference: 'high-performance', batchSize: 4096 },
  audio: { disableWebAudio: false },
  scene: [BootScene, PreloadScene, MenuScene, SettingsScene, GameScene, HudScene, GameOverScene],
};

const game = new Phaser.Game(config);
window.__opg = game;

// Mobile WebViews (WKWebView, Android) can report a stale viewport at first layout and
// after orientation changes without a window resize event. Refresh the scale manager
// a few times after boot and on every viewport signal we can get.
const refreshScale = () => { if (game.scale) game.scale.refresh(); };
[100, 400, 1000, 2000].forEach((ms) => setTimeout(refreshScale, ms));
window.addEventListener('orientationchange', () => { setTimeout(refreshScale, 50); setTimeout(refreshScale, 400); });
if (window.visualViewport) window.visualViewport.addEventListener('resize', refreshScale);
document.addEventListener('visibilitychange', () => { if (!document.hidden) setTimeout(refreshScale, 50); });

// Dev scenes: src/dev/*.js (each default-exports a Phaser.Scene subclass). Loaded lazily, never bundled unless used.
const devModules = import.meta.glob('./dev/*.js');
export async function loadDevScene(name) {
  const path = `./dev/${name}.js`;
  const loader = devModules[path];
  if (!loader) { console.warn('[opg] no dev scene', name, 'available:', Object.keys(devModules)); return null; }
  const mod = await loader();
  const SceneClass = mod.default;
  const key = SceneClass.name || `Dev_${name}`;
  if (!game.scene.getScene(key)) game.scene.add(key, SceneClass, false);
  return key;
}

export default game;

