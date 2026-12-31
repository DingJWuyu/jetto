// Builds interface, engine, window and the program for speech, and makes the installer for Windows: target/packaging/Jetto-<version>-setup.exe
// node packaging/build.mjs
//   --electron         packs the Electron window instead of the Tauri window
//   --with <folder>    use the three programs from there, and for Electron the whole unpacked application
//   --try <folder>     an installer for tests: no registry, no start menu, and that folder in place of the user's chats
//   --runonce          with --electron --try on a disposable GitHub runner, exercise the real RunOnce entry
//   --version <1.2.3>  with --try: another version than the one in Cargo.toml
//   --sign <command>   signs the three programs, the uninstaller and the installer: this command gets the file at its end
// SOURCE_DATE_EPOCH (seconds) gives every file in the installer that time, so two builds of one commit can match byte for byte.
// Needs Rust, Node, CMake (Visual Studio has it), and NSIS: set MAKENSIS, or have the copy that Tauri keeps. It downloads nothing but packages of the lock files.
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { buildPrivacy } from './build-privacy.mjs'
import { answers } from './speech.mjs'
import { buildRust } from './windows-rust.mjs'
import { filesIn, inventoryName, needsVisualCpp, payload } from './windows-files.mjs'

const electron = process.argv.includes('--electron'), trying = givenFolder('--try')
const LIMIT = electron ? 160e6 : 40e6
const PROGRAMS = ['jetto.exe', 'jetto-engine.exe', 'jetto-dictation.exe']
const root = join(import.meta.dirname, '..'), out = join(root, 'target/packaging'), app = join(out, trying ? 'app-try' : 'app')
function givenFolder(name) { const i = process.argv.indexOf(name); return i > 0 ? resolve(process.argv[i + 1]) : undefined }
const stop = (why) => { console.error(`\nStopped: ${why}`); process.exit(1) }
const run = (what, program, args) => {
  console.log(`\n== ${what}`)
  const r = spawnSync(program, args, { cwd: root, stdio: 'inherit', windowsHide: true })
  if (r.error || r.status !== 0) stop(`${what} failed. ${r.error?.message ?? `Exit code ${r.status}`}`)
}
if (process.platform !== 'win32') stop('the installer is for Windows and is made on Windows.')

const told = process.argv.indexOf('--version') > 0 && trying ? process.argv[process.argv.indexOf('--version') + 1] : null
const version = told ?? /\[workspace\.package\][^[]*?\nversion = "(.+?)"/.exec(readFileSync(join(root, 'Cargo.toml'), 'utf8').replace(/\r/g, ''))?.[1]
const numbers = /^\d+\.\d+\.\d+/.exec(version ?? '')?.[0] ?? stop('Cargo.toml has no version like 1.2.3.')
const makensis = [process.env.MAKENSIS, join(process.env.LOCALAPPDATA ?? '', 'tauri/NSIS/makensis.exe'), 'C:/Program Files (x86)/NSIS/makensis.exe'].find((f) => f && existsSync(f))
if (!makensis) stop('NSIS is missing. Set MAKENSIS to makensis.exe.')

let from = givenFolder('--with')
const target = resolve(root, process.env.CARGO_TARGET_DIR ?? 'target')
const privacy = buildPrivacy(homedir(), root, target, from)
const checkPaths = (name, bytes) => {
  const problem = privacy.problem(bytes)
  if (problem) stop(name + ' ' + problem + '. Rebuild with the packaging script.')
}
if (!from) {
  // One line, because npm on Windows only starts through cmd. Nothing in it comes from outside.
  const npm = (what, line) => run(what, process.env.ComSpec ?? 'cmd.exe', ['/d', '/s', '/c', `npm --prefix ${line}`])
  if (process.env.CI || !existsSync(join(root, 'ui/node_modules'))) npm('Packages of the interface', 'ui ci --no-audit --no-fund')
  npm('Interface', 'ui run build')
  buildRust(!electron)
  if (electron) {
    if (process.env.CI || !existsSync(join(root, 'apps/window/node_modules'))) npm('Packages of the window', 'apps/window ci --no-audit --no-fund')
    npm('Window', 'apps/window run pack -- --setup')
    from = join(root, 'target/window')
    copyFileSync(join(target, 'release/jetto-dictation.exe'), join(from, 'jetto-dictation.exe'))
  } else from = join(target, 'release')
}

rmSync(app, { recursive: true, force: true })
mkdirSync(app, { recursive: true })
for (const name of PROGRAMS) {
  if (!existsSync(join(from, name))) stop(`${name} doesn't exist in the build folder.`)
}
for (const name of electron ? filesIn(from) : PROGRAMS) {
  const file = join(from, name), dest = join(app, name)
  // A test may use a quick build of the programs. Neither archive needs a path from the build computer.
  if (/\.asar$/i.test(name)) checkPaths(name, readFileSync(file))
  if (!trying && /\.(exe|dll)$/i.test(name)) {
    const bytes = readFileSync(file)
    if (needsVisualCpp(bytes)) stop(`${name} needs Visual C++ files that not every computer has.`)
    checkPaths(name, bytes)
  }
  mkdirSync(dirname(dest), { recursive: true })
  copyFileSync(file, dest)
}
if (!trying) {
  try { await answers(join(app, 'jetto-dictation.exe')) } catch (e) { stop(`jetto-dictation.exe doesn't work: ${e.message}.`) }
}
// Signing changes a file, so this comes before anything that looks at it: first the programs, then the uninstaller while setup is
// made, then setup itself. docs/RELEASE.md says how to get a certificate.
const i = process.argv.indexOf('--sign'), signer = i > 0 ? process.argv[i + 1] : null
const signed = (file) => { if (signer) { const r = spawnSync(`${signer} "${file}"`, { shell: true, stdio: 'inherit', windowsHide: true }); if (r.status !== 0) stop(`${basename(file)} couldn't be signed.`) } }
for (const name of PROGRAMS) {
  signed(join(app, name))
  if (signer && !trying) checkPaths(name, readFileSync(join(app, name)))
}
copyFileSync(join(root, 'LICENSE'), join(app, 'LICENSE.txt'))
const notices = join(app, 'third-party.txt')
if (trying && existsSync(join(from, 'third-party.txt'))) copyFileSync(join(from, 'third-party.txt'), notices)
else run('Licence texts', process.execPath, [join(import.meta.dirname, 'licences.mjs'), '--texts', notices, ...(electron ? ['--electron'] : [])])

const { header, names, inventory } = payload(filesIn(app), electron)
const list = app + '.nsh'
writeFileSync(list, header)
if (electron) writeFileSync(join(app, inventoryName), inventory)

// NSIS keeps the time of each file it packs, and a checkout or copy gets a new one.
const epoch = process.env.SOURCE_DATE_EPOCH
if (epoch) {
  if (!/^\d+$/.test(epoch)) stop('SOURCE_DATE_EPOCH is not a number of seconds.')
  for (const name of names) if (name !== 'uninstall.exe') utimesSync(join(app, name), Number(epoch), Number(epoch))
}

const setup = join(out, `Jetto-${version}-setup${trying ? '-try' : ''}.exe`)
// Windows starts this server for a notification. The window registers it, and uninstall removes it again.
const clsid = electron && /activator = '(\{[\dA-F-]{36}\})'/.exec(readFileSync(join(root, 'apps/window/src/notify-win.ts'), 'utf8'))[1]
const set = { FILES: app, LIST: list, ...(electron && { ELECTRON: 1, CLSID: clsid }), VERSION: version, NUMBERS: `${numbers}.0`, ICON: join(root, 'apps/desktop/icons/icon.ico'), OUT: setup, ...(signer && { SIGN: signer }), ...(trying && { TRY: 1, TRYDATA: trying }) }
if (process.argv.includes('--runonce')) {
  if (!trying || !electron || process.env.GITHUB_ACTIONS !== 'true' || process.env.RUNNER_ENVIRONMENT !== 'github-hosted')
    stop('RunOnce tests need a disposable Windows runner and an Electron test installer.')
  set.TESTUPDATE = 1
}
run('Installer', makensis, ['/V2', '/WX', '/NOCONFIG', '/INPUTCHARSET', 'UTF8', ...Object.entries(set).map(([k, v]) => `/D${k}=${v}`), join(import.meta.dirname, 'setup.nsi')])

signed(setup)
const size = statSync(setup).size
if (size > LIMIT && !trying) stop(`the installer is ${(size / 1e6).toFixed(1)} MB, and the limit is ${LIMIT / 1e6}.`)
const installer = readFileSync(setup)
if (!trying) checkPaths(basename(setup), installer)
console.log(`\ntarget/packaging/${basename(setup)}\n${(size / 1e6).toFixed(2)} MB, the limit is ${LIMIT / 1e6}\nSHA-256 ${createHash('sha256').update(installer).digest('hex')}`)
