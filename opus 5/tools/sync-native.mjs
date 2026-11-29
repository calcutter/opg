#!/usr/bin/env node
/**
 * OPG — copy the built web bundle into the native shells.
 *
 *     node tools/sync-native.mjs ios
 *     node tools/sync-native.mjs android
 *     node tools/sync-native.mjs all        (default)
 *
 * The iOS project references `platforms/ios/www` as a *folder reference*, and
 * the Android project packages `app/src/main/assets/www` verbatim, so in both
 * cases the bundle's relative asset paths (vite `base: './'`) just work and
 * neither project file has to change when the asset list does.
 *
 * Each destination is wiped first, so a renamed or deleted asset never lingers.
 */

import { cp, mkdir, rm, readdir, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');

const TARGETS = {
  ios: path.join(ROOT, 'platforms', 'ios', 'www'),
  android: path.join(ROOT, 'platforms', 'android', 'app', 'src', 'main', 'assets', 'www'),
};

/** Recursively total the files and bytes under `dir`. */
async function measure(dir) {
  let files = 0;
  let bytes = 0;
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const sub = await measure(full);
      files += sub.files;
      bytes += sub.bytes;
    } else if (entry.isFile()) {
      files += 1;
      bytes += (await stat(full)).size;
    }
  }
  return { files, bytes };
}

const mb = (bytes) => `${(bytes / 1024 / 1024).toFixed(2)} MB`;

async function syncOne(name) {
  const dest = TARGETS[name];
  process.stdout.write(`  ${name.padEnd(7)} -> ${path.relative(ROOT, dest)} ... `);
  await rm(dest, { recursive: true, force: true });
  await mkdir(dest, { recursive: true });
  await cp(DIST, dest, { recursive: true });
  const { files, bytes } = await measure(dest);
  console.log(`${files} files, ${mb(bytes)}`);
  return { files, bytes };
}

async function main() {
  const arg = (process.argv[2] || 'all').toLowerCase();
  const names = arg === 'all' ? Object.keys(TARGETS) : [arg];

  for (const n of names) {
    if (!TARGETS[n]) {
      console.error(`sync-native: unknown target "${n}". Use: ios | android | all`);
      process.exit(1);
    }
  }

  if (!existsSync(path.join(DIST, 'index.html'))) {
    console.error(
      'sync-native: dist/index.html is missing. Run `npm run build` (or `npm run build:fast`) first.',
    );
    process.exit(1);
  }

  console.log('OPG sync-native:');
  for (const n of names) await syncOne(n);
  console.log('done.');
}

main().catch((err) => {
  console.error('sync-native failed:', err);
  process.exit(1);
});
