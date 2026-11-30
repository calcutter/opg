// OPG — Electron main process.
// Loads the Vite build from dist/ (relative base, so loadFile works) and exposes a tiny
// fullscreen/quit API to the page through preload.cjs + IPC.
const { app, BrowserWindow, ipcMain, Menu, globalShortcut, shell } = require('electron');
const path = require('path');

const isMac = process.platform === 'darwin';
let win = null;

// Game audio must start without a click (menu music, etc.).
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

function createWindow() {
  win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 960,
    minHeight: 600,
    title: 'OPG',
    backgroundColor: '#070a14',
    show: false,
    autoHideMenuBar: !isMac,
    fullscreen: false, // the game applies its saved fullscreen setting via window.opg.setFullscreen
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
      spellcheck: false
    }
  });

  // OPG_QUERY="skipmenu=1&bot=1" (dev) passes URL flags to the page.
  const query = Object.fromEntries(new URLSearchParams(process.env.OPG_QUERY || '').entries());
  win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'), { query });
  win.once('ready-to-show', () => win.show());

  // Dev/CI aid: OPG_SCREENSHOT=/path/out.png captures the window after OPG_SCREENSHOT_DELAY ms and quits.
  // OPG_FRAMES=N OPG_FRAME_MS=50 writes a numbered PNG sequence instead (for gifs).
  if (process.env.OPG_SCREENSHOT) {
    win.webContents.once('did-finish-load', () => {
      setTimeout(async () => {
        const fs = require('fs');
        const frames = Number(process.env.OPG_FRAMES || 1);
        const frameMs = Number(process.env.OPG_FRAME_MS || 50);
        try {
          for (let i = 0; i < frames; i++) {
            const img = await win.webContents.capturePage();
            const out = frames === 1 ? process.env.OPG_SCREENSHOT : process.env.OPG_SCREENSHOT.replace('%d', String(i).padStart(4, '0'));
            fs.writeFileSync(out, img.toPNG());
            if (frames > 1) await new Promise((r) => setTimeout(r, frameMs));
          }
          console.log('screenshot(s) written', process.env.OPG_SCREENSHOT);
        } catch (e) { console.error('screenshot failed', e); }
        app.quit();
      }, Number(process.env.OPG_SCREENSHOT_DELAY || 8000));
    });
  }

  // Keep navigation inside the app; open external links in the system browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('file:')) e.preventDefault();
  });

  const sendFs = () => win && !win.isDestroyed() && win.webContents.send('opg:fullscreen-changed', win.isFullScreen());
  win.on('enter-full-screen', sendFs);
  win.on('leave-full-screen', sendFs);
  win.on('closed', () => { win = null; });
}

function toggleFullscreen() {
  if (win && !win.isDestroyed()) win.setFullScreen(!win.isFullScreen());
}

function buildMenu() {
  if (!isMac) {
    Menu.setApplicationMenu(null);
    return;
  }
  // Minimal mac menu so Cmd+Q / Cmd+H / Cmd+M keep working.
  const template = [
    {
      label: app.name,
      submenu: [
        { role: 'about' },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit' }
      ]
    },
    {
      label: 'View',
      submenu: [
        { label: 'Toggle Full Screen', accelerator: 'Ctrl+Cmd+F', click: toggleFullscreen },
        { role: 'toggleDevTools' }
      ]
    },
    { label: 'Window', submenu: [{ role: 'minimize' }, { role: 'zoom' }, { role: 'close' }] }
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// IPC surface used by preload.cjs
ipcMain.handle('opg:set-fullscreen', (_e, flag) => {
  if (win && !win.isDestroyed()) win.setFullScreen(!!flag);
  return win ? win.isFullScreen() : false;
});
ipcMain.handle('opg:is-fullscreen', () => (win && !win.isDestroyed() ? win.isFullScreen() : false));
ipcMain.on('opg:quit', () => app.quit());

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });

  app.whenReady().then(() => {
    buildMenu();
    createWindow();
    // F11 as a fallback fullscreen toggle (the in-game Settings also toggles it).
    globalShortcut.register('F11', toggleFullscreen);
    if (isMac) globalShortcut.register('Ctrl+Cmd+F', toggleFullscreen);

    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
  });

  app.on('will-quit', () => globalShortcut.unregisterAll());
  app.on('window-all-closed', () => app.quit());
}
