// OPG — Electron preload (sandboxed, context-isolated). Exposes a tiny native API to the game as `window.opgNative`.
'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('opgNative', {
    /** 'darwin' | 'win32' | 'linux' */
    platform: process.platform,
    /** Enter/leave native window fullscreen. Resolves to the requested state. */
    setFullscreen: (on) => ipcRenderer.invoke('opg:set-fullscreen', !!on),
    /** Resolves to true if the window is currently fullscreen. */
    isFullscreen: () => ipcRenderer.invoke('opg:is-fullscreen'),
    /** Quit the application. */
    quit: () => ipcRenderer.send('opg:quit'),
    /** Subscribe to fullscreen changes made outside the game (F11, macOS green button). Returns an unsubscribe fn. */
    onFullscreenChange: (cb) => {
        const h = (_e, on) => { try { cb(!!on); } catch (err) { /* ignore */ } };
        ipcRenderer.on('opg:fullscreen-changed', h);
        return () => ipcRenderer.removeListener('opg:fullscreen-changed', h);
    },
});
