// Android helper for the Capacitor project.
//   node scripts/android.mjs build [--release]   gradle assembleDebug (or assembleRelease, unsigned) -> android/app/build/outputs/apk
//   node scripts/android.mjs run                 build, then adb install + launch on the connected device/emulator
// JDK: uses $JAVA_HOME if it is JDK 17-24, else Android Studio's JBR / any installed JDK in that range.
// SDK: uses $ANDROID_HOME / $ANDROID_SDK_ROOT, else ~/Library/Android/sdk (macOS) / ~/Android/Sdk (Linux).
// `npm run android:build` runs `cap sync` first so the latest dist/ is copied into the app.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ANDROID = path.join(ROOT, 'android');
const args = process.argv.slice(2);
const cmd = args[0] || 'build';
const release = args.includes('--release');

const env = { ...process.env };
// Gradle 8.14 runs on JDK 17-24 (AGP needs >= 17); pick the first suitable JDK.
function javaMajor(home) {
    try {
        const out = spawnSync(path.join(home, 'bin/java'), ['-version'], { encoding: 'utf8' });
        const m = /version "(\d+)/.exec(out.stderr || out.stdout || '');
        return m ? Number(m[1]) : 0;
    } catch { return 0; }
}
if (!env.JAVA_HOME || !(javaMajor(env.JAVA_HOME) >= 17 && javaMajor(env.JAVA_HOME) <= 24)) {
    const candidates = [
        '/Applications/Android Studio.app/Contents/jbr/Contents/Home',
        path.join(os.homedir(), 'Applications/Android Studio.app/Contents/jbr/Contents/Home'),
        '/opt/android-studio/jbr',
    ];
    if (process.platform === 'darwin') {
        const r = spawnSync('/usr/libexec/java_home', ['-V'], { encoding: 'utf8' });
        for (const line of (r.stderr || '').split('\n')) { const m = /(\/\S.*\/Home)\s*$/.exec(line.trim()); if (m) candidates.push(m[1]); }
    }
    const jdk = candidates.find((p) => fs.existsSync(path.join(p, 'bin/java')) && javaMajor(p) >= 17 && javaMajor(p) <= 24);
    if (jdk) env.JAVA_HOME = jdk;
    else console.warn('No JDK 17-24 found; Gradle may fail. Set JAVA_HOME to a JDK 21.');
}
if (!env.ANDROID_HOME && !env.ANDROID_SDK_ROOT) {
    const sdk = [path.join(os.homedir(), 'Library/Android/sdk'), path.join(os.homedir(), 'Android/Sdk')].find((p) => fs.existsSync(p));
    if (sdk) env.ANDROID_HOME = sdk;
}
const sdk = env.ANDROID_HOME || env.ANDROID_SDK_ROOT;
if (sdk && !fs.existsSync(path.join(ANDROID, 'local.properties'))) fs.writeFileSync(path.join(ANDROID, 'local.properties'), `sdk.dir=${sdk}\n`);
console.log(`JAVA_HOME=${env.JAVA_HOME || '(system)'}  ANDROID_HOME=${sdk || '(unset)'}`);

function gradle(task) {
    const gradlew = process.platform === 'win32' ? 'gradlew.bat' : './gradlew';
    const r = spawnSync(gradlew, [task, '--console=plain'], { cwd: ANDROID, env, stdio: 'inherit', shell: process.platform === 'win32' });
    if (r.status !== 0) process.exit(r.status || 1);
}

const apk = path.join(ANDROID, 'app/build/outputs/apk', release ? 'release/app-release-unsigned.apk' : 'debug/app-debug.apk');
gradle(release ? 'assembleRelease' : 'assembleDebug');
console.log('APK: ' + path.relative(ROOT, apk) + (fs.existsSync(apk) ? ` (${(fs.statSync(apk).size / 1048576).toFixed(1)} MB)` : ' (missing!)'));

if (cmd === 'run') {
    const adb = sdk ? path.join(sdk, 'platform-tools/adb') : 'adb';
    let r = spawnSync(adb, ['install', '-r', apk], { stdio: 'inherit' });
    if (r.status !== 0) process.exit(r.status || 1);
    r = spawnSync(adb, ['shell', 'am', 'start', '-n', 'com.opg.opus55/.MainActivity'], { stdio: 'inherit' });
    process.exit(r.status || 0);
}
