// Build the same unpacked layout that setup, the Mac bundle and the Linux packages will use.
import { downloadArtifact } from '@electron/get'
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
const load = createRequire(import.meta.url)
const electron: string = load('electron')

// Use the installer's own release checksums and cache. A cached zip is checked again on each build.
async function dictionaries() {
  const { version } = load('electron/package.json'), artifactName = 'hunspell_dictionaries.zip'
  try {
    return await downloadArtifact({
      version, artifactName, isGeneric: true, cacheRoot: process.env.electron_config_cache,
      checksums: load('electron/checksums.json'),
    })
  } catch (error) {
    throw new Error(`Jetto needs a verified ${artifactName} for Electron ${version}. Connect to the internet and run the build again.`, { cause: error })
  }
}
const words = mac ? undefined : await dictionaries()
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
if (words) {
  const { extract } = await import('@electron-internal/extract-zip')
  await extract(words, { dir: join(resources, 'dictionaries') })
}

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

if (process.platform === 'win32') {
  const { windowsProgram } = await import('./windows.ts')
  windowsProgram(program, join(root, 'apps/desktop/icons/icon.ico'), version, process.argv.includes('--setup'))
}
await flipFuses(program, {
  version: FuseVersion.V1, [Fuse.RunAsNode]: false, [Fuse.EnableNodeOptionsEnvironmentVariable]: false,
  [Fuse.EnableNodeCliInspectArguments]: false, [Fuse.OnlyLoadAppFromAsar]: true, [Fuse.GrantFileProtocolExtraPrivileges]: false,
})
// Downloads get their signature only after bundle.mjs has added speech and the licence texts.
if (mac && !process.argv.includes('--unsigned'))
  execFileSync('/bin/bash', [join(root, 'packaging/mac/sign.sh'), bundle], { stdio: 'inherit' })
console.log(`Built Jetto ${version} in target/${testing ? 'window-test' : 'window'}`)
