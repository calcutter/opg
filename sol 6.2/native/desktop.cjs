const { app, BrowserWindow, ipcMain } = require('electron');
const { join } = require('node:path');

const gameDirectory = join(__dirname, app.isPackaged ? 'dist' : '../dist');
const icon = join(__dirname, 'icons', 'icon.png');

function createWindow() {
    const window = new BrowserWindow({
        title: 'OPG',
        icon,
        width: 1440,
        height: 900,
        minWidth: 640,
        minHeight: 400,
        backgroundColor: '#080f13',
        autoHideMenuBar: true,
        show: false,
        webPreferences: {
            preload: join(__dirname, 'preload.cjs'),
            contextIsolation: true,
            sandbox: true,
            nodeIntegration: false
        }
    });

    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    window.webContents.on('will-navigate', (event) => event.preventDefault());
    window.once('ready-to-show', () => window.show());
    window.loadFile(join(gameDirectory, 'index.html')).catch((error) => {
        console.error('Unable to load the OPG game bundle.', error);
        app.exit(1);
    });
}

ipcMain.handle('opg:get-fullscreen', (event) => {
    return BrowserWindow.fromWebContents(event.sender)?.isFullScreen() ?? false;
});

ipcMain.handle('opg:set-fullscreen', (event, enabled) => {
    if (typeof enabled === 'boolean') {
        BrowserWindow.fromWebContents(event.sender)?.setFullScreen(enabled);
    }
});

app.whenReady().then(() => {
    createWindow();
    app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
});

app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
});
