/**
 * OPG — Electron main process (Windows / macOS / Linux).
 *
 * The desktop shell is a single BrowserWindow around the same Vite `dist/`
 * bundle the mobile shells use. In development, set OPG_DEV_URL to attach to a
 * running `npm run dev` server instead of loading from disk:
 *
 *     OPG_DEV_URL=http://127.0.0.1:5273 npx electron .
 */
'use strict';

const { app, BrowserWindow, shell, screen, ipcMain } = require('electron');
const path = require('node:path');
const fs = require('node:fs');

/** Matches index.html's background so there is no white flash on open. */
const BG = '#05070d';
const APP_ROOT = path.join(__dirname, '..', '..');
const INDEX_HTML = path.join(APP_ROOT, 'dist', 'index.html');
const DEV_URL = process.env.OPG_DEV_URL || '';

const WIN = { width: 1440, height: 900, minWidth: 1024, minHeight: 640 };

app.setName('OPG');

// A single lock keeps a second launch from opening a second window; it focuses
// the existing one instead.
if (!app.requestSingleInstanceLock()) {
  app.quit();
}

/* ------------------------------------------------------------------ state -- */

/** Window bounds persist between runs in a tiny JSON file in userData. */
function stateFile() {
  return path.join(app.getPath('userData'), 'window-state.json');
}

function readState() {
  try {
    const raw = JSON.parse(fs.readFileSync(stateFile(), 'utf8'));
    if (typeof raw !== 'object' || raw === null) return null;
    return raw;
  } catch {
    return null;
  }
}

function writeState(win) {
  if (!win || win.isDestroyed()) return;
  try {
    const bounds = win.isMaximized() || win.isFullScreen() ? win.getNormalBounds() : win.getBounds();
    fs.mkdirSync(path.dirname(stateFile()), { recursive: true });
    fs.writeFileSync(
      stateFile(),
      JSON.stringify({ ...bounds, maximized: win.isMaximized(), fullScreen: win.isFullScreen() }),
    );
  } catch {
    /* a lost window position is never worth failing over */
  }
}

/** Only restore a saved rect if it still lands on a connected display. */
function restoredBounds() {
  const saved = readState();
  const fallback = { width: WIN.width, height: WIN.height };
  if (!saved || !Number.isFinite(saved.width) || !Number.isFinite(saved.height)) return fallback;

  const rect = {
    width: Math.max(WIN.minWidth, Math.round(saved.width)),
    height: Math.max(WIN.minHeight, Math.round(saved.height)),
  };
  if (Number.isFinite(saved.x) && Number.isFinite(saved.y)) {
    const visible = screen.getAllDisplays().some((d) => {
      const a = d.workArea;
      return (
        saved.x < a.x + a.width &&
        saved.x + rect.width > a.x &&
        saved.y < a.y + a.height &&
        saved.y + rect.height > a.y
      );
    });
    if (visible) {
      rect.x = Math.round(saved.x);
      rect.y = Math.round(saved.y);
    }
  }
  return rect;
}

/* ----------------------------------------------------------------- window -- */

/** @type {BrowserWindow | null} */
let mainWindow = null;

function createWindow() {
  const saved = readState();

  mainWindow = new BrowserWindow({
    ...restoredBounds(),
    minWidth: WIN.minWidth,
    minHeight: WIN.minHeight,
    show: false,
    backgroundColor: BG,
    title: 'OPG',
    autoHideMenuBar: true,
    darkTheme: true,
    fullscreenable: true,
    // Keep the chrome out of the way on macOS without losing the traffic lights.
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    trafficLightPosition: process.platform === 'darwin' ? { x: 14, y: 14 } : undefined,
    icon:
      process.platform === 'linux' ? path.join(__dirname, 'build', 'icon.png') : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      webgl: true,
      backgroundThrottling: false,
      spellcheck: false,
      devTools: !app.isPackaged,
    },
  });

  // No application menu at all on Windows/Linux; macOS keeps its standard one
  // so Cmd-Q / Cmd-W / Hide behave the way the OS expects.
  if (process.platform !== 'darwin') mainWindow.setMenu(null);
  mainWindow.setMenuBarVisibility(false);

  if (saved?.maximized) mainWindow.maximize();
  if (saved?.fullScreen) mainWindow.setFullScreen(true);

  mainWindow.once('ready-to-show', () => mainWindow && mainWindow.show());

  // --- navigation lockdown: the game is a local bundle and never navigates.
  //     Anything that tries to leave (or open a window) goes to the real browser.
  const allowed = (url) => {
    if (DEV_URL && url.startsWith(DEV_URL)) return true;
    return url.startsWith('file://') || url === 'about:blank';
  };
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (allowed(url)) return;
    event.preventDefault();
    if (/^https?:/.test(url)) shell.openExternal(url);
  });
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-attach-webview', (event) => event.preventDefault());
  // No microphone/camera/etc. — the game needs none of it.
  mainWindow.webContents.session.setPermissionRequestHandler((_wc, _perm, done) => done(false));

  // --- persist geometry (debounced; resize fires per frame while dragging).
  let saveTimer = null;
  const queueSave = () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => writeState(mainWindow), 350);
  };
  for (const ev of ['resize', 'move', 'maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen']) {
    mainWindow.on(ev, queueSave);
  }
  mainWindow.on('close', () => {
    clearTimeout(saveTimer);
    writeState(mainWindow);
  });
  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  // --- tell the renderer when fullscreen changes behind its back (F11, the
  //     green button, Esc), so the Settings screen's toggle stays truthful.
  const emitFullscreen = () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    mainWindow.webContents.send('opg:fullscreen-changed', mainWindow.isFullScreen());
  };
  mainWindow.on('enter-full-screen', emitFullscreen);
  mainWindow.on('leave-full-screen', emitFullscreen);

  if (DEV_URL) {
    mainWindow.loadURL(DEV_URL);
  } else if (fs.existsSync(INDEX_HTML)) {
    mainWindow.loadFile(INDEX_HTML);
  } else {
    mainWindow.loadURL(
      'data:text/html;charset=utf-8,' +
        encodeURIComponent(
          `<body style="background:${BG};color:#8e9bb5;font:14px ui-monospace,monospace;` +
            `display:grid;place-items:center;height:100vh;margin:0;text-align:center">` +
            `<div><h1 style="color:#ffb13b">OPG</h1>` +
            `<p>No web build found.</p><p>Run <code>npm run build</code> first.</p></div></body>`,
        ),
    );
  }

  return mainWindow;
}

/* -------------------------------------------------------------- IPC bridge -- */
// These back window.OPG_NATIVE in preload.cjs. `handle` is used for the
// fullscreen getter so the renderer can read the real BrowserWindow state.

ipcMain.handle('opg:set-fullscreen', (event, on) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (win && !win.isDestroyed()) win.setFullScreen(!!on);
  return win ? win.isFullScreen() : false;
});

ipcMain.on('opg:set-fullscreen-sync', (event, on) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (win && !win.isDestroyed()) win.setFullScreen(!!on);
  event.returnValue = win ? win.isFullScreen() : false;
});

ipcMain.on('opg:is-fullscreen-sync', (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  event.returnValue = !!(win && !win.isDestroyed() && win.isFullScreen());
});

ipcMain.on('opg:quit', () => {
  app.quit();
});

/* ------------------------------------------------------------- app lifecycle -- */

app.on('second-instance', () => {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.focus();
});

app.whenReady().then(() => {
  if (process.platform === 'darwin') app.dock?.setIcon?.(path.join(__dirname, 'build', 'icon.png'));
  createWindow();

  // macOS convention: clicking the dock icon with no windows open re-creates one.
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

// Windows/Linux convention: closing the last window quits. macOS keeps running.
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
