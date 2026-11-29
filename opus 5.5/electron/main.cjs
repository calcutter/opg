// OPG — Electron main process.
// Serves the Vite build (dist/) from a privileged custom scheme `app://opg/` so that ES module scripts, fetch/XHR
// audio loading and localStorage all behave exactly like on the web (file:// has a null origin and breaks some of that).
// In development set VITE_DEV_SERVER_URL (see scripts/electron-dev.mjs) to load the Vite dev server instead.
//
// Smoke-test mode (used by `npm run electron:smoke`):
//   electron . --smoke[=<seconds>] [--smoke-out=<file.png>] [--smoke-eval=<js>]
// logs every renderer console message to stdout, captures the page to a PNG after <seconds> (default 6) and quits
// with exit code 1 if a renderer error (uncaught exception / console.error / failed load / crash) was seen.
'use strict';

const { app, BrowserWindow, Menu, ipcMain, protocol, net, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');

const SCHEME = 'app';
const HOST = 'opg';
const DIST = path.join(__dirname, '..', 'dist');
const DEV_URL = process.env.VITE_DEV_SERVER_URL;
const isMac = process.platform === 'darwin';

// ---------- CLI ----------
function arg(name) {
    const pre = `--${name}`;
    for (const a of process.argv) {
        if (a === pre) return true;
        if (a.startsWith(pre + '=')) return a.slice(pre.length + 1);
    }
    return undefined;
}
const smoke = arg('smoke');
const SMOKE = smoke !== undefined;
const SMOKE_SECONDS = SMOKE && smoke !== true ? Number(smoke) || 6 : 6;
const SMOKE_OUT = arg('smoke-out') || path.join(process.cwd(), 'electron-smoke.png');
const SMOKE_EVAL = arg('smoke-eval');

// Let the game start audio without waiting for a click (desktop app, not a web page).
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
// The game stores nothing secret; avoid the macOS Keychain "Safe Storage" access prompt on first launch.
if (isMac) app.commandLine.appendSwitch('use-mock-keychain');

protocol.registerSchemesAsPrivileged([
    { scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true, codeCache: true } },
]);

if (!SMOKE && !app.requestSingleInstanceLock()) {
    app.exit(0);
}

let win = null;
let smokeErrors = 0;

function registerAppProtocol() {
    const root = path.resolve(DIST);
    protocol.handle(SCHEME, async (request) => {
        const url = new URL(request.url);
        let rel = decodeURIComponent(url.pathname);
        if (rel === '/' || rel === '') rel = '/index.html';
        const file = path.resolve(path.join(root, rel));
        if (!file.startsWith(root + path.sep) && file !== root) return new Response('Forbidden', { status: 403 });
        try {
            await fs.promises.access(file, fs.constants.R_OK);
        } catch {
            return new Response('Not found', { status: 404 });
        }
        return net.fetch(pathToFileURL(file).toString());
    });
}

function buildMenu() {
    if (!isMac) { Menu.setApplicationMenu(null); return; }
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
                { role: 'quit' },
            ],
        },
        {
            label: 'View',
            submenu: [
                { role: 'togglefullscreen' },
                ...(app.isPackaged ? [] : [{ type: 'separator' }, { role: 'reload' }, { role: 'toggleDevTools' }]),
            ],
        },
        { role: 'windowMenu' },
    ];
    Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createWindow() {
    win = new BrowserWindow({
        width: 1440,
        height: 900,
        minWidth: 960,
        minHeight: 600,
        backgroundColor: '#05060a',
        title: 'OPG',
        show: false,
        autoHideMenuBar: true,
        icon: path.join(__dirname, '..', 'build', 'icon.png'),
        webPreferences: {
            preload: path.join(__dirname, 'preload.cjs'),
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
            spellcheck: false,
            backgroundThrottling: true,
        },
    });
    win.removeMenu?.();
    if (isMac) buildMenu();

    win.once('ready-to-show', () => { if (!SMOKE) win.show(); else win.showInactive(); });
    win.on('page-title-updated', (e) => e.preventDefault());

    const sendFs = () => { if (win && !win.isDestroyed()) win.webContents.send('opg:fullscreen-changed', win.isFullScreen()); };
    win.on('enter-full-screen', sendFs);
    win.on('leave-full-screen', sendFs);

    // Keyboard: F11 / Alt+Enter toggle fullscreen on Win/Linux (macOS has the menu item ^⌘F); devtools in dev builds.
    win.webContents.on('before-input-event', (event, input) => {
        if (input.type !== 'keyDown') return;
        if (!isMac && (input.key === 'F11' || (input.alt && input.key === 'Enter'))) {
            win.setFullScreen(!win.isFullScreen());
            event.preventDefault();
        } else if (!app.isPackaged && input.key === 'I' && input.shift && (input.control || input.meta)) {
            win.webContents.toggleDevTools();
            event.preventDefault();
        }
    });

    // Never open new windows / navigate away from the game; open external links in the browser.
    win.webContents.setWindowOpenHandler(({ url }) => {
        if (/^https?:/.test(url)) shell.openExternal(url);
        return { action: 'deny' };
    });
    win.webContents.on('will-navigate', (e, url) => {
        const ok = url.startsWith(`${SCHEME}://${HOST}/`) || (DEV_URL && url.startsWith(DEV_URL));
        if (!ok) e.preventDefault();
    });

    if (SMOKE) attachSmoke(win);

    if (DEV_URL) win.loadURL(DEV_URL);
    else win.loadURL(`${SCHEME}://${HOST}/index.html`);
}

function attachSmoke(w) {
    const LEVELS = ['verbose', 'info', 'warning', 'error'];
    w.webContents.on('console-message', (e, ...legacy) => {
        // Electron >= 35 passes a details object on the event; older versions pass (level, message, line, sourceId).
        const level = typeof e.level === 'string' ? e.level : LEVELS[legacy[0]] || 'info';
        const message = e.message !== undefined ? e.message : legacy[1];
        const line = e.lineNumber !== undefined ? e.lineNumber : legacy[2];
        const src = e.sourceId !== undefined ? e.sourceId : legacy[3];
        if (level === 'error') smokeErrors++;
        console.log(`[renderer:${level}] ${message}${src ? `  (${src}:${line})` : ''}`);
    });
    w.webContents.on('did-fail-load', (_e, code, desc, url) => { smokeErrors++; console.log(`[did-fail-load] ${code} ${desc} ${url}`); });
    w.webContents.on('render-process-gone', (_e, d) => { smokeErrors++; console.log(`[render-process-gone] ${d.reason}`); });
    w.webContents.on('preload-error', (_e, p, err) => { smokeErrors++; console.log(`[preload-error] ${p} ${err}`); });
    w.webContents.once('did-finish-load', async () => {
        console.log(`[smoke] loaded ${w.webContents.getURL()}`);
        try {
            const info = await w.webContents.executeJavaScript(
                `({ ua: navigator.userAgent, native: !!window.opgNative, platform: window.opgNative && window.opgNative.platform,
                    canvas: !!document.querySelector('canvas'), w: innerWidth, h: innerHeight })`);
            console.log('[smoke] page', JSON.stringify(info));
        } catch (err) { console.log('[smoke] eval failed', err.message); }
        if (SMOKE_EVAL) setTimeout(() => w.webContents.executeJavaScript(SMOKE_EVAL).then(
            (r) => console.log('[smoke] eval ->', JSON.stringify(r)), (err) => console.log('[smoke] eval error', err.message)), Math.max(0, SMOKE_SECONDS * 1000 - 1500));
        setTimeout(async () => {
            try {
                const img = await w.webContents.capturePage();
                fs.mkdirSync(path.dirname(SMOKE_OUT), { recursive: true });
                fs.writeFileSync(SMOKE_OUT, img.toPNG());
                const s = img.getSize();
                console.log(`[smoke] captured ${s.width}x${s.height} -> ${SMOKE_OUT}`);
            } catch (err) { smokeErrors++; console.log('[smoke] capture failed', err.message); }
            console.log(`[smoke] done, errors=${smokeErrors}`);
            app.exit(smokeErrors ? 1 : 0);
        }, SMOKE_SECONDS * 1000);
    });
}

// ---------- IPC (window.opgNative) ----------
ipcMain.handle('opg:set-fullscreen', (e, on) => {
    const w = BrowserWindow.fromWebContents(e.sender);
    if (w) w.setFullScreen(!!on);
    return !!on;
});
ipcMain.handle('opg:is-fullscreen', (e) => {
    const w = BrowserWindow.fromWebContents(e.sender);
    return !!(w && w.isFullScreen());
});
ipcMain.on('opg:quit', () => app.quit());

app.on('second-instance', () => {
    if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
});

app.whenReady().then(() => {
    app.setName('OPG');
    if (!DEV_URL) registerAppProtocol();
    if (!isMac) Menu.setApplicationMenu(null);
    createWindow();
    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('window-all-closed', () => app.quit());
