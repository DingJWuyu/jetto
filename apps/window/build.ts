// Build the same unpacked layout that setup, the Mac bundle and the Linux packages will use.
import { createPackage } from '@electron/asar'
import { flipFuses, FuseV1Options as Fuse, FuseVersion } from '@electron/fuses'
import { build } from 'esbuild'
import { execFileSync } from 'node:child_process'
import { cpSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'

const testing = process.argv.includes('--test')
const mac = process.platform === 'darwin', end = process.platform === 'win32' ? '.exe' : ''
const root = resolve(import.meta.dirname, '../..'), target = join(root, 'target')
const dest = join(target, testing ? 'window-test' : 'window')
const electron: string = createRequire(import.meta.url)('electron')
const version = /^version = "([^"]+)"/m.exec(readFileSync(join(root, 'Cargo.toml'), 'utf8'))![1]
const bundle = mac ? join(dest, 'Jetto.app') : dest
const bin = mac ? join(bundle, 'Contents/MacOS') : dest
const resources = mac ? join(bundle, 'Contents/Resources') : join(dest, 'resources')
const program = join(bin, 'jetto' + end)
const engine = 'jetto-engine' + end
rmSync(dest, { recursive: true, force: true })
mkdirSync(dest, { recursive: true })
// Keep the relative links inside Electron Framework.framework.
cpSync(mac ? resolve(dirname(electron), '../..') : dirname(electron), bundle, { recursive: true, verbatimSymlinks: true })
renameSync(join(bin, (mac ? 'Electron' : 'electron') + end), program)
copyFileSync(join(target, 'release', engine), join(bin, engine))
rmSync(join(resources, 'default_app.asar'), { force: true })

const app = mkdtempSync(join(target, 'archive-'))
try {
  // A sandboxed preload can require electron, but none of our other modules. Bundle each entry into one file.
  await build({
    absWorkingDir: import.meta.dirname, entryPoints: ['src/main.ts', 'src/preload.ts'], outdir: app,
    bundle: true, platform: 'node', format: 'cjs', external: ['electron'], target: 'node24',
    define: { TEST_BUILD: String(testing) },
  })
  writeFileSync(join(app, 'package.json'), JSON.stringify({ name: 'jetto', productName: 'Jetto', version, main: 'main.js' }))
  const icon = process.platform === 'win32' ? 'icon.ico' : 'icon.png'
  copyFileSync(join(root, 'apps/desktop/icons', icon), join(app, icon))
  cpSync(join(import.meta.dirname, 'src/tab/page'), join(app, 'tab'), { recursive: true })
  cpSync(join(import.meta.dirname, 'src/see'), join(app, 'see'), { recursive: true })
  cpSync(join(root, 'ui/dist'), join(app, 'ui'), { recursive: true })
  await createPackage(app, join(resources, 'app.asar'))
} finally { rmSync(app, { recursive: true, force: true }) }

await flipFuses(program, {
  version: FuseVersion.V1, [Fuse.RunAsNode]: false, [Fuse.EnableNodeOptionsEnvironmentVariable]: false,
  [Fuse.EnableNodeCliInspectArguments]: false, [Fuse.OnlyLoadAppFromAsar]: true, [Fuse.GrantFileProtocolExtraPrivileges]: false,
})
if (mac) {
  const info = join(bundle, 'Contents/Info.plist')
  for (const [key, value] of Object.entries({
    CFBundleIdentifier: 'dev.jetto.desktop', CFBundleName: 'Jetto', CFBundleDisplayName: 'Jetto',
    NSCameraUsageDescription: 'A website in the browser tab can use the camera when you allow it.',
    NSMicrophoneUsageDescription: 'You can speak a message or allow a website in the browser tab to use the microphone.',
    CFBundleExecutable: 'jetto', CFBundleShortVersionString: version, CFBundleVersion: version, LSMinimumSystemVersion: '13.3',
  })) execFileSync('/usr/bin/plutil', ['-replace', key, '-string', value, info])
  const sign = (...args: string[]) => execFileSync('/usr/bin/codesign', args, { stdio: 'inherit' })
  sign('--force', '--sign', '-', join(bin, engine))
  sign('--force', '--deep', '--sign', '-', bundle)
  sign('--verify', '--deep', '--strict', bundle)
}
console.log(`Built Jetto ${version} in target/${testing ? 'window-test' : 'window'}`)
