import Phaser from 'phaser';
import { VIEW } from './config';
import { clamp } from './core/MathUtil';
import { SettingsStore } from './core/Settings';
import { initAudioBus } from './core/AudioBus';
import { Platform } from './core/Platform';
import { BootScene } from './scenes/BootScene';
import { PreloadScene } from './scenes/PreloadScene';
import { MenuScene } from './scenes/MenuScene';
import { SettingsScene } from './scenes/SettingsScene';
import { GameScene } from './scenes/GameScene';
import { HudScene } from './scenes/HudScene';
import { ResultScene } from './scenes/ResultScene';
import { PauseScene } from './scenes/PauseScene';

/**
 * Logical canvas size: the height is always 900 so every player sees the same amount of
 * vertical playfield, while the width flexes with the device aspect ratio (clamped) so
 * phones fill the screen instead of letterboxing.
 */
function logicalSize(): { width: number; height: number } {
  const w = window.innerWidth || VIEW.designWidth;
  const h = window.innerHeight || VIEW.designHeight;
  const aspect = (w / h) || VIEW.designWidth / VIEW.designHeight;
  return {
    width: Math.round(clamp(VIEW.designHeight * aspect, VIEW.minWidth, VIEW.maxWidth)),
    height: VIEW.designHeight,
  };
}

SettingsStore.load();

const size = logicalSize();

const game = new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game',
  backgroundColor: '#05070d',
  pixelArt: true,
  roundPixels: true,
  antialias: false,
  powerPreference: 'high-performance',
  disableContextMenu: true,
  scale: {
    mode: Phaser.Scale.FIT,
    autoCenter: Phaser.Scale.CENTER_BOTH,
    width: size.width,
    height: size.height,
  },
  render: {
    mipmapFilter: 'LINEAR',
    pixelArt: true,
    roundPixels: true,
    transparent: false,
  },
  physics: {
    default: 'arcade',
    arcade: {
      gravity: { x: 0, y: 0 },
      debug: new URLSearchParams(location.search).has('debug'),
      fps: 60,
      tileBias: 24,
    },
  },
  audio: { disableWebAudio: false },
  fps: { target: 60, min: 30, forceSetTimeOut: false },
  input: { activePointers: 4, touch: { capture: true } },
  scene: [
    BootScene, PreloadScene, MenuScene, SettingsScene,
    GameScene, HudScene, PauseScene, ResultScene,
  ],
});

initAudioBus(game);
(window as any).OPG_GAME = game;

/** Keep the logical size in step with the window / device rotation. */
let resizeTimer = 0;
function handleResize(): void {
  window.clearTimeout(resizeTimer);
  resizeTimer = window.setTimeout(() => {
    const s = logicalSize();
    if (Math.abs(game.scale.width - s.width) > 1 || Math.abs(game.scale.height - s.height) > 1) {
      game.scale.resize(s.width, s.height);
    }
    game.scale.refresh();
  }, 90);
}
window.addEventListener('resize', handleResize);
window.addEventListener('orientationchange', handleResize);

/** iOS Safari/WKWebView needs a gesture before audio can start. */
function unlockAudio(): void {
  const ctx = (game.sound as any).context as AudioContext | undefined;
  if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {});
}
['pointerdown', 'touchstart', 'keydown'].forEach((ev) =>
  window.addEventListener(ev, unlockAudio, { passive: true }),
);

/** Stop iOS double-tap zoom / rubber-band scroll leaking through the canvas. */
document.addEventListener('gesturestart', (e) => e.preventDefault());
document.addEventListener('touchmove', (e) => { if (e.cancelable) e.preventDefault(); }, { passive: false });

if (!Platform.isDesktop) {
  // Best-effort landscape lock on Android / installed PWAs. iOS handles it natively.
  const orientation = (screen as any).orientation;
  orientation?.lock?.('landscape').catch(() => {});
}

export default game;
