// OPG — Electron preload. Runs with contextIsolation; exposes a minimal API as window.opg.
// Contract used by src/platform.js: window.opg.isElectron === true.
const { contextBridge, ipcRenderer } = require('electron');

const listeners = new Set();
ipcRenderer.on('opg:fullscreen-changed', (_e, flag) => {
  for (const fn of listeners) { try { fn(!!flag); } catch (_) { /* ignore */ } }
});

contextBridge.exposeInMainWorld('opg', {
  isElectron: true,
  platform: process.platform,
  /** Enter/leave OS-level fullscreen. Returns a Promise<boolean> with the new state. */
  setFullscreen: (flag) => ipcRenderer.invoke('opg:set-fullscreen', !!flag),
  /** Promise<boolean>: is the window currently fullscreen? */
  isFullscreen: () => ipcRenderer.invoke('opg:is-fullscreen'),
  /** Subscribe to fullscreen changes (F11 / menu / OS). Returns an unsubscribe function. */
  onFullscreenChange: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
  /** Quit the application. */
  quit: () => ipcRenderer.send('opg:quit')
});
