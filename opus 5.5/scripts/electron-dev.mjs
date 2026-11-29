// Starts the Vite dev server and Electron pointed at it (VITE_DEV_SERVER_URL). Ctrl+C / closing the window stops both.
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const PORT = Number(process.env.OPG_DEV_PORT || 8095);

const vite = spawn(process.execPath, [require.resolve('vite/bin/vite.js'), '--config', 'vite/config.dev.mjs', '--port', String(PORT), '--strictPort'], { cwd: ROOT, stdio: 'inherit' });

async function waitForServer(url, ms = 30000) {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
        try { const r = await fetch(url); if (r.ok) return; } catch { /* not up yet */ }
        await new Promise((r) => setTimeout(r, 250));
    }
    throw new Error('Vite dev server did not start');
}

const url = `http://localhost:${PORT}/`;
await waitForServer(url);
const electron = spawn(require('electron'), ['.', ...process.argv.slice(2)], { cwd: ROOT, stdio: 'inherit', env: { ...process.env, VITE_DEV_SERVER_URL: url } });
const stop = (code) => { vite.kill(); process.exit(code ?? 0); };
electron.on('exit', (code) => stop(code));
process.on('SIGINT', () => { electron.kill(); stop(0); });
