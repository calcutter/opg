const { app, BrowserWindow } = require('electron');
const path = require('path');

app.commandLine.appendSwitch('disable-gpu-sandbox');

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, width: 1440, height: 900, webPreferences: { contextIsolation: true } });
  let failed = false;
  win.webContents.on('console-message', (_event, details) => {
    const message = typeof details === 'object' ? details.message : String(details);
    process.stdout.write(`[renderer] ${typeof details === 'object' ? JSON.stringify(details) : message}\n`);
    if (/error|uncaught|exception/i.test(String(message))) failed = true;
  });
  win.webContents.on('render-process-gone', (_event, details) => {
    failed = true;
    process.stderr.write(`[renderer-gone] ${JSON.stringify(details)}\n`);
  });
  await win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  await new Promise((resolve) => setTimeout(resolve, 1400));
  await win.webContents.executeJavaScript(`
    window.__smokeErrors = [];
    window.addEventListener('error', e => window.__smokeErrors.push(String(e.error?.stack || e.message)));
    window.addEventListener('unhandledrejection', e => window.__smokeErrors.push(String(e.reason?.stack || e.reason)));
  `);
  const before = await win.webContents.executeJavaScript(`({ title: document.title, canvas: !!document.querySelector('canvas'), body: document.body.innerText })`);
  process.stdout.write(`[menu] ${JSON.stringify(before)}\n`);
  await win.webContents.executeJavaScript(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true }))`);
  await new Promise((resolve) => setTimeout(resolve, 1600));
  const after = await win.webContents.executeJavaScript(`({ title: document.title, canvas: !!document.querySelector('canvas'), body: document.body.innerText, errors: window.__smokeErrors })`);
  process.stdout.write(`[game] ${JSON.stringify(after)}\n`);
  const image = await win.webContents.capturePage();
  await require('fs/promises').writeFile('/tmp/opg-smoke.png', image.toPNG());
  win.destroy();
  app.quit();
  setTimeout(() => app.exit(failed || after.errors.length ? 1 : 0), 100).unref();
});
