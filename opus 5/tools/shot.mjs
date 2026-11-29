#!/usr/bin/env node
/**
 * Headless screenshot + console capture for OPG.
 *
 *   node tools/shot.mjs out.png [--wait 4000] [--w 1440] [--h 900]
 *        [--click x,y]... [--key K]... [--seed N] [--url URL] [--touch]
 *
 * Boots a private vite preview of `dist/` (or an explicit --url), drives the page,
 * writes a PNG and prints every console message and page error. This is the project's
 * own verification loop — it never touches the shared browser preview.
 */
import { createServer } from 'vite';
import puppeteer from 'puppeteer';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const args = process.argv.slice(2);
const out = args[0] && !args[0].startsWith('--') ? args[0] : 'shot.png';

function opt(name, def) {
  const i = args.indexOf('--' + name);
  return i >= 0 ? args[i + 1] : def;
}
function all(name) {
  const v = [];
  args.forEach((a, i) => { if (a === '--' + name) v.push(args[i + 1]); });
  return v;
}
const has = (name) => args.includes('--' + name);

const W = parseInt(opt('w', '1440'), 10);
const H = parseInt(opt('h', '900'), 10);
const WAIT = parseInt(opt('wait', '4500'), 10);

let server = null;
let url = opt('url', null);
if (!url) {
  server = await createServer({
    configFile: path.join(ROOT, 'vite.config.ts'),
    root: ROOT,
    logLevel: 'error',
    server: { host: '127.0.0.1', port: 0, strictPort: false },
  });
  await server.listen();
  const addr = server.httpServer.address();
  url = `http://127.0.0.1:${addr.port}/`;
}
const seed = opt('seed', null);
const q = [];
if (seed) q.push('seed=' + seed);
if (has('touch')) q.push('touch=1');
if (has('debug')) q.push('debug=1');
for (const extra of all('q')) q.push(extra); // raw query params, e.g. --q t=265
if (q.length) url += (url.includes('?') ? '&' : '?') + q.join('&');

const browser = await puppeteer.launch({
  headless: 'new',
  args: [
    '--use-gl=angle', '--use-angle=metal', '--enable-webgl',
    '--ignore-gpu-blocklist', '--enable-gpu-rasterization',
    '--autoplay-policy=no-user-gesture-required',
    '--mute-audio', '--no-sandbox',
  ],
});
const page = await browser.newPage();
await page.setViewport({ width: W, height: H, deviceScaleFactor: 1 });

const logs = [];
page.on('console', (m) => logs.push(`[${m.type()}] ${m.text()}`));
page.on('pageerror', (e) => logs.push(`[PAGEERROR] ${e.message}\n${e.stack ?? ''}`));
page.on('requestfailed', (r) => logs.push(`[REQFAIL] ${r.url()} ${r.failure()?.errorText}`));

await page.goto(url, { waitUntil: 'networkidle2', timeout: 60000 });
await new Promise((r) => setTimeout(r, WAIT));

for (const c of all('click')) {
  const [x, y] = c.split(',').map(Number);
  await page.mouse.click(x, y);
  await new Promise((r) => setTimeout(r, 900));
}
for (const k of all('key')) {
  await page.keyboard.down(k);
  await new Promise((r) => setTimeout(r, 450));
  await page.keyboard.up(k);
}
const hold = parseInt(opt('hold', '0'), 10);
if (hold) await new Promise((r) => setTimeout(r, hold));

await page.screenshot({ path: path.isAbsolute(out) ? out : path.join(process.cwd(), out) });

const unique = [...new Set(logs)];
console.log('--- console (%d unique) ---', unique.length);
for (const l of unique.slice(0, 60)) console.log(l);
console.log('--- screenshot:', out, '---');

await browser.close();
if (server) await server.close();
