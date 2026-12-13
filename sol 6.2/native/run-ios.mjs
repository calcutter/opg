import { readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const nativeDirectory = dirname(fileURLToPath(import.meta.url));
const derivedData = join(nativeDirectory, '.build', 'ios');
const requestedDevice = process.argv[2];

function run(command, args, capture = false) {
    const result = spawnSync(command, args, {
        cwd: nativeDirectory,
        encoding: 'utf8',
        stdio: capture ? ['ignore', 'pipe', 'inherit'] : 'inherit'
    });
    if (result.error) throw result.error;
    if (result.status !== 0) process.exit(result.status || 1);
    return result.stdout;
}

const { devices } = JSON.parse(run('xcrun', ['simctl', 'list', 'devices', 'booted', '--json'], true));
const booted = Object.entries(devices)
    .filter(([runtime]) => runtime.includes('.iOS-'))
    .flatMap(([, simulators]) => simulators);
const device = requestedDevice ? booted.find(({ udid }) => udid === requestedDevice) : booted[0];
if (!device) {
    console.error('Boot an iOS simulator first. Pass its UUID to select a specific booted device.');
    process.exit(1);
}

await readFile(join(nativeDirectory, '..', 'dist', 'index.html'));
run('npm', ['exec', '--', 'cap', 'sync', 'ios']);
run('xcodebuild', [
    '-project', 'ios/App/App.xcodeproj', '-scheme', 'App',
    '-destination', `id=${device.udid}`,
    '-derivedDataPath', derivedData, '-quiet',
    'CODE_SIGNING_ALLOWED=NO', 'build'
]);
run('xcrun', ['simctl', 'install', device.udid, join(derivedData, 'Build/Products/Debug-iphonesimulator/App.app')]);
run('xcrun', ['simctl', 'launch', '--terminate-running-process', device.udid, 'com.opg.sol62']);
