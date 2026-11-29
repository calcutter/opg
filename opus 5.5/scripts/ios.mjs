// iOS helper for the Capacitor project (simulator only; device builds go through Xcode: `npx cap open ios`).
//   node scripts/ios.mjs build            xcodebuild Debug for the iOS Simulator into ios/build (gitignored)
//   node scripts/ios.mjs run [--device "iPhone 17 Pro"|<udid>] [--console]
//                                         build, boot a simulator if needed, install and launch com.opg.opus55.
//                                         --console streams the app's stdout (Capacitor echoes JS console.* there).
// `npm run ios:sim` runs `cap sync` first so the latest dist/ is copied into the app.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PROJECT = path.join(ROOT, 'ios/App/App.xcodeproj');
const DERIVED = path.join(ROOT, 'ios/build');
const APP = path.join(DERIVED, 'Build/Products/Debug-iphonesimulator/App.app');
const BUNDLE_ID = 'com.opg.opus55';

const args = process.argv.slice(2);
const cmd = args[0] || 'run';
const opt = (n) => { const i = args.indexOf('--' + n); return i < 0 ? undefined : args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : true; };

function sh(file, a, inherit = true) {
    return execFileSync(file, a, { cwd: ROOT, stdio: inherit ? 'inherit' : 'pipe', encoding: 'utf8' });
}

function build() {
    const r = spawnSync('xcodebuild', [
        '-project', PROJECT, '-scheme', 'App', '-configuration', 'Debug',
        '-destination', 'generic/platform=iOS Simulator', '-derivedDataPath', DERIVED,
        'CODE_SIGNING_ALLOWED=NO', '-quiet', 'build',
    ], { cwd: ROOT, stdio: 'inherit' });
    if (r.status !== 0) process.exit(r.status || 1);
    if (!fs.existsSync(APP)) { console.error('Build finished but app not found at ' + APP); process.exit(1); }
    console.log('Built ' + path.relative(ROOT, APP));
}

function pickDevice() {
    const list = JSON.parse(sh('xcrun', ['simctl', 'list', 'devices', 'available', '-j'], false)).devices;
    const all = [];
    for (const [runtime, devs] of Object.entries(list)) for (const d of devs) all.push({ ...d, runtime });
    const want = opt('device') || process.env.OPG_SIM;
    if (want && want !== true) {
        const d = all.find((x) => x.udid === want) || all.filter((x) => x.name === want).sort((a, b) => b.runtime.localeCompare(a.runtime, undefined, { numeric: true }))[0];
        if (!d) { console.error(`Simulator "${want}" not found`); process.exit(1); }
        return d;
    }
    const booted = all.find((x) => x.state === 'Booted' && /iPhone|iPad/.test(x.name));
    if (booted) return booted;
    const iphones = all.filter((x) => /iOS/.test(x.runtime) && /^iPhone/.test(x.name))
        .sort((a, b) => b.runtime.localeCompare(a.runtime, undefined, { numeric: true }));
    return iphones.find((x) => /Pro$/.test(x.name)) || iphones[0];
}

function run() {
    build();
    const dev = pickDevice();
    if (!dev) { console.error('No iOS simulator available'); process.exit(1); }
    console.log(`Simulator: ${dev.name} (${dev.udid})`);
    if (dev.state !== 'Booted') {
        sh('xcrun', ['simctl', 'boot', dev.udid]);
        sh('xcrun', ['simctl', 'bootstatus', dev.udid, '-b']);
    }
    spawnSync('open', ['-a', 'Simulator', '--args', '-CurrentDeviceUDID', dev.udid]);
    sh('xcrun', ['simctl', 'install', dev.udid, APP]);
    spawnSync('xcrun', ['simctl', 'terminate', dev.udid, BUNDLE_ID]);
    const launchArgs = ['simctl', 'launch'];
    if (opt('console')) launchArgs.push('--console-pty');
    launchArgs.push(dev.udid, BUNDLE_ID);
    spawnSync('xcrun', launchArgs, { cwd: ROOT, stdio: 'inherit' });
}

if (cmd === 'build') build();
else if (cmd === 'run') run();
else { console.error('usage: node scripts/ios.mjs build|run [--device name|udid] [--console]'); process.exit(1); }
