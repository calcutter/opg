const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('opgDesktop', {
    getFullscreen: () => ipcRenderer.invoke('opg:get-fullscreen'),
    setFullscreen: (enabled) => ipcRenderer.invoke('opg:set-fullscreen', enabled)
});
