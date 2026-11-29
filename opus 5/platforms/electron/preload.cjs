/**
 * OPG — Electron preload.
 *
 * Exposes exactly the bridge `src/core/Platform.ts` looks for:
 *
 *     window.OPG_NATIVE = { electron: true, setFullscreen(on), isFullscreen(), quit() }
 *
 * Runs with contextIsolation: true and nodeIntegration: false, so nothing but
 * these four members crosses into the page.
 */
'use strict';

const { contextBridge, ipcRenderer } = require('electron');

// `isFullscreen()` is synchronous in the game's API, and a blocking sendSync on
// every call would stall the render loop. So: read the real state once at
// startup, then keep a local mirror in step with the main process, which pushes
// a message whenever the window enters or leaves fullscreen by any route
// (F11, the macOS green button, Esc, or our own setFullscreen).
let fullscreen = false;
try {
  fullscreen = !!ipcRenderer.sendSync('opg:is-fullscreen-sync');
} catch {
  fullscreen = false;
}

ipcRenderer.on('opg:fullscreen-changed', (_event, on) => {
  fullscreen = !!on;
});

contextBridge.exposeInMainWorld('OPG_NATIVE', {
  electron: true,

  /** Drive the real BrowserWindow's fullscreen state. */
  setFullscreen(on) {
    const want = !!on;
    fullscreen = want; // optimistic; the main process corrects us if it differs
    try {
      fullscreen = !!ipcRenderer.sendSync('opg:set-fullscreen-sync', want);
    } catch {
      ipcRenderer.invoke('opg:set-fullscreen', want).catch(() => {});
    }
  },

  isFullscreen() {
    return fullscreen;
  },

  quit() {
    ipcRenderer.send('opg:quit');
  },
});
