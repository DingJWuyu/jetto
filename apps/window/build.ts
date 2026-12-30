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
if (mac) {
  const { prepare } = await import('../../packaging/mac/bundle.mjs')
  prepare(bundle, electron)
} else {
  cpSync(dirname(electron), bundle, { recursive: true, verbatimSymlinks: true })
  renameSync(join(bin, 'electron' + end), program)
  rmSync(join(resources, 'default_app.asar'), { force: true })
}
copyFileSync(join(resolve(root, process.env.CARGO_TARGET_DIR ?? 'target'), 'release', engine), join(bin, engine))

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
  cpSync(join(root, 'ui/dist'), join(app, 'ui'), { recursive: true })
  await createPackage(app, join(resources, 'app.asar'))
} finally { rmSync(app, { recursive: true, force: true }) }

if (process.platform === 'win32') {
  const { windowsProgram } = await import('./windows.ts')
  windowsProgram(program, join(root, 'apps/desktop/icons/icon.ico'), version)
}
await flipFuses(program, {
  version: FuseVersion.V1, [Fuse.RunAsNode]: false, [Fuse.EnableNodeOptionsEnvironmentVariable]: false,
  [Fuse.EnableNodeCliInspectArguments]: false, [Fuse.OnlyLoadAppFromAsar]: true, [Fuse.GrantFileProtocolExtraPrivileges]: false,
})
// Downloads get their signature only after bundle.mjs has added speech and the licence texts.
if (mac && !process.argv.includes('--unsigned'))
  execFileSync('/bin/bash', [join(root, 'packaging/mac/sign.sh'), bundle], { stdio: 'inherit' })
console.log(`Built Jetto ${version} in target/${testing ? 'window-test' : 'window'}`)
