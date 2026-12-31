// The normal Electron package, installed under the disposable account of the job.
import assert from 'node:assert/strict'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { connect, createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { filesIn } from './windows-files.mjs'

const root = join(import.meta.dirname, '..')
const exe = process.platform === 'win32' ? '.exe' : ''
const run = (file, args, env = process.env) => execFileSync(file, args, { env, encoding: 'utf8', windowsHide: true, timeout: 30_000 }).trim()

export async function shortcuts(dir, menu, install) {
  const pin = join(process.env.APPDATA, 'Microsoft/Internet Explorer/Quick Launch/User Pinned/TaskBar/Jetto.lnk')
  const shell = (script, env) => run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    "$ErrorActionPreference = 'Stop'\n" + script], { ...process.env, ...env })
  const id = link => shell(`
    $folder = (New-Object -ComObject Shell.Application).NameSpace($env:JETTO_FOLDER)
    $folder.ParseName('Jetto.lnk').ExtendedProperty('System.AppUserModel.ID')
  `, { JETTO_FOLDER: dirname(link) })
  const pinTo = target => shell(`
    $link = (New-Object -ComObject WScript.Shell).CreateShortcut($env:JETTO_PIN)
    $link.TargetPath = $env:JETTO_TARGET
    $link.Arguments = '--tray'
    $link.Save()
  `, { JETTO_PIN: pin, JETTO_TARGET: target })

  assert.equal(id(menu), 'dev.jetto.desktop')
  assert(!existsSync(pin))
  mkdirSync(dirname(pin), { recursive: true })
  try {
    pinTo(join(dir, 'jetto.exe'))
    assert.equal(await install(), 0)
    assert.equal(id(pin), 'dev.jetto.desktop')
    rmSync(pin)
    pinTo(process.execPath)
    const other = readFileSync(pin)
    assert.equal(await install(), 0)
    assert.deepEqual(readFileSync(pin), other)
  } finally { rmSync(pin, { force: true }) }
}

export function installedFiles(dir) {
  const program = join(dir, 'jetto.exe')
  const names = readFileSync(join(dir, 'jetto-files.txt'), 'utf8').trimEnd().split(/\r?\n/)
  assert.equal(names.shift(), 'Jetto files 1')
  assert.equal(names.at(-1), 'jetto.exe')
  assert.deepEqual(names.sort(), filesIn(dir))
  for (const file of ['locales\\en-US.pak', 'resources\\app.asar', 'jetto-engine.exe', 'jetto-dictation.exe', 'uninstall.exe'])
    assert(names.includes(file), file)
  for (const file of ['LICENSE', 'LICENSES.chromium.html']) {
    assert(readFileSync(join(dir, file)).equals(readFileSync(join(root, 'apps/window/node_modules/electron/dist', file))), file)
  }
  const notices = readFileSync(join(dir, 'third-party.txt'), 'utf8')
  for (const part of ['transcribe-cpp-sys ', 'tokio ', 'react-dom ', 'LICENSES.chromium.html']) assert(notices.includes(part), part)
  assert.doesNotMatch(notices, /\b(?:objc2|linux-raw-sys) \d+\./)
  if (names.some(name => name.endsWith('.bdic'))) assert.match(notices, /resources\/dictionaries \(COPYING, .*LICENSE\)/)

  const version = /^version = "([^"]+)"/m.exec(readFileSync(join(root, 'Cargo.toml'), 'utf8'))[1]
  const fields = JSON.parse(run('pwsh.exe', ['-NoProfile', '-Command',
    '(Get-Item -LiteralPath $env:JETTO_EXE).VersionInfo | Select-Object ProductName, FileDescription, InternalName, LegalCopyright, FileVersion, ProductVersion, FileVersionRaw, ProductVersionRaw | ConvertTo-Json -Compress'],
  { ...process.env, JETTO_EXE: program }))
  for (const name of ['ProductName', 'FileDescription', 'InternalName']) assert.equal(fields[name], 'Jetto', name)
  assert.equal(fields.LegalCopyright, 'Apache-2.0')
  for (const name of ['FileVersion', 'ProductVersion']) {
    assert.equal(fields[name], version, name)
    const { Major, Minor, Build, Revision } = fields[name + 'Raw']
    assert.equal([Major, Minor, Build, Revision].join('.'), version + '.0', name + ' in the fixed version block')
  }
  const { NtExecutable, NtExecutableResource, Data, Resource } = createRequire(join(root, 'apps/window/package.json'))('resedit')
  const { entries } = NtExecutableResource.from(NtExecutable.from(readFileSync(program), { ignoreCert: true }))
  const [group] = Resource.IconGroupEntry.fromEntries(entries)
  const icons = group.getIconItemsFromEntries(entries), wanted = Data.IconFile.from(readFileSync(join(root, 'apps/window/icons/icon.ico')))
  assert.equal(icons.length, wanted.icons.length)
  for (const [i, icon] of icons.entries()) assert(Buffer.from(icon.bin).equals(Buffer.from(wanted.icons[i].data.bin)), 'icon ' + i)

  const vswhere = join(process.env['ProgramFiles(x86)'], 'Microsoft Visual Studio/Installer/vswhere.exe')
  const dumpbin = run(vswhere, ['-latest', '-products', '*', '-requires', 'Microsoft.VisualStudio.Component.VC.Tools.x86.x64',
    '-find', 'VC/Tools/MSVC/*/bin/Hostx64/x64/dumpbin.exe']).split(/\r?\n/)[0]
  assert(existsSync(dumpbin), 'Visual Studio dumpbin')
  const binaries = names.filter(name => /\.(exe|dll)$/i.test(name))
  assert(binaries.some(name => name.endsWith('.dll')))
  for (const file of binaries) {
    const imports = run(dumpbin, ['/dependents', join(dir, file)])
    assert.match(imports, /dependencies|Image has the following/i, file)
    assert.doesNotMatch(imports, /(?:VCRUNTIME|MSVCP|VCOMP)140/i, file)
  }
  console.log('Jetto ' + version + ', ' + names.length + ' files, ' + icons.length + ' icons, checked imports of ' + binaries.length + ' programs and DLLs.')
}

async function stop(child, dir, env) {
  if (child.exitCode === null && !child.signalCode) {
    const done = once(child, 'exit', { signal: AbortSignal.timeout(15_000) })
    child.kill()
    await done
  }
  const data = env.JETTO_DATA ?? join(env.LOCALAPPDATA, 'Jetto')
  if (existsSync(join(data, 'engine.address'))) run(join(dir, 'jetto-engine' + exe), ['--stop'], env)
}

export async function normalWindow(dir, until, inspect) {
  const top = mkdtempSync(join(tmpdir(), 'jetto-installed-')), data = join(top, 'data')
  const program = join(dir, 'jetto' + exe), script = join(top, 'run.cjs'), ran = join(top, 'ran')
  const env = { ...process.env, LOCALAPPDATA: top, JETTO_DATA: data, JETTO_POS: '-6000,60' }
  try {
    const probe = createServer()
    probe.listen(0, '127.0.0.1')
    await once(probe, 'listening')
    const { port } = probe.address()
    await new Promise(done => probe.close(done))
    writeFileSync(script, "require('node:fs').writeFileSync(" + JSON.stringify(ran) + ", 'ran')")
    const child = spawn(program, [script, '--fake', '--remote-debugging-port=' + port], {
      env: { ...env, ELECTRON_RUN_AS_NODE: '1' }, windowsHide: true, stdio: 'ignore',
    })
    try {
      await until(() => {
        assert(!existsSync(ran), 'the program ran a Node script')
        assert.equal(child.exitCode ?? child.signalCode, null, 'the normal window ended before the engine started')
        return existsSync(join(data, 'engine.address')) && existsSync(join(data, 'webview/chromium/Local Storage'))
      }, 'the installed window and its engine')
      await inspect?.(child.pid)
      assert(!existsSync(join(data, 'webview/chromium/DevToolsActivePort')))
      const connection = connect(port, '127.0.0.1')
      try { await assert.rejects(once(connection, 'connect'), { code: 'ECONNREFUSED' }) }
      finally { connection.destroy() }
      assert.equal(child.exitCode, null)
      assert(!existsSync(ran))
    } finally { await stop(child, dir, env) }

    const cleanup = join(top, 'unused')
    run(program, ['--uninstall'], { ...env, JETTO_DATA: cleanup })
    assert(!existsSync(join(cleanup, 'engine.address')) && !existsSync(join(cleanup, 'window.lock')))
  } finally { rmSync(top, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }) }
}

const key = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run'
export function signInEntry() {
  const result = spawnSync('reg.exe', ['query', key, '/v', 'Jetto'], { windowsHide: true, encoding: 'utf8' })
  if (result.error) throw result.error
  return result.status === 0 ? result.stdout.trim().split(/REG_SZ\s+/).at(-1) : null
}

// The window follows a moved copy. Seed an entry that points nowhere and let the installed window correct it.
export async function signIn(dir, until) {
  const program = join(dir, 'jetto.exe')
  assert.equal(signInEntry(), null)
  assert(!process.env.JETTO_DATA && !process.env.JETTO_POS)
  run('reg.exe', ['add', key, '/v', 'Jetto', '/t', 'REG_SZ', '/d', '"' + join(dir, 'moved', 'jetto.exe') + '" --tray', '/f'])
  const child = spawn(program, ['--fake', '--tray'], { stdio: 'ignore', windowsHide: true })
  try {
    await until(() => signInEntry() === '"' + program + '" --tray' && existsSync(join(process.env.LOCALAPPDATA, 'Jetto/engine.address')), 'the installed copy in the Run key')
  } finally { await stop(child, dir, process.env) }
}
