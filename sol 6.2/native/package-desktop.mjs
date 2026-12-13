import { packager } from '@electron/packager';
import { execFileSync } from 'node:child_process';
import { copyFile, cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const nativeDirectory = dirname(fileURLToPath(import.meta.url));
const buildDirectory = join(nativeDirectory, '.build');
const webDirectory = join(nativeDirectory, '..', 'dist');
const [platform = process.platform, arch = process.arch] = process.argv.slice(2);
const project = JSON.parse(await readFile(join(nativeDirectory, 'package.json'), 'utf8'));
await readFile(join(webDirectory, 'index.html'));
await mkdir(buildDirectory, { recursive: true });
const staging = await mkdtemp(join(buildDirectory, 'desktop-'));

try {
    await cp(webDirectory, join(staging, 'dist'), { recursive: true });
    await mkdir(join(staging, 'icons'));
    await copyFile(join(nativeDirectory, 'icons', 'icon.png'), join(staging, 'icons', 'icon.png'));
    await Promise.all(['desktop.cjs', 'preload.cjs'].map((file) => {
        return copyFile(join(nativeDirectory, file), join(staging, file));
    }));
    const { name, productName, version, description, main } = project;
    await writeFile(join(staging, 'package.json'), JSON.stringify({
        name, productName, version, description, main
    }));

    const iconName = { darwin: 'icon.icns', win32: 'icon.ico' }[platform];
    const paths = await packager({
        dir: staging,
        out: join(nativeDirectory, 'release'),
        name: productName,
        appBundleId: 'com.opg.sol62',
        appCategoryType: 'public.app-category.games',
        electronVersion: project.devDependencies.electron,
        icon: iconName ? join(nativeDirectory, 'icons', iconName) : undefined,
        platform,
        arch,
        asar: true,
        overwrite: true
    });
    for (const path of paths) {
        if (platform === 'darwin' && process.platform === 'darwin') {
            execFileSync('codesign', ['--force', '--deep', '--sign', '-', join(path, `${productName}.app`)], {
                stdio: 'inherit'
            });
        }
        console.log(path);
    }
} finally {
    await rm(staging, { recursive: true, force: true });
}
