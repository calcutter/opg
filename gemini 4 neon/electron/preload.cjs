const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('opgDesktop', {
  isElectron: true,
  platform: process.platform,
  getFullscreen: () => ipcRenderer.invoke('opg:get-fullscreen'),
  setFullscreen: (enabled) => ipcRenderer.invoke('opg:set-fullscreen', Boolean(enabled)),
  quit: () => ipcRenderer.invoke('opg:quit'),
});
