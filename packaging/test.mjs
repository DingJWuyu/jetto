// Tests the installer: node packaging/test.mjs
// It runs in a temporary folder with stand-ins for the programs, and never touches the registry, the start menu or your chats.
// --electron          runs the same tests on a payload with resources and locales
// --open <setup-try.exe>  runs the open flows against the installed Electron test build on GitHub
// --startup           with --real and --electron, check the real sign-in entry once M4b is present
// --real <setup.exe>  installs the real one for this account, and removes it and its data again. Only on GitHub's computers.
import './test-downgrade.mjs'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmdirSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { answers } from './speech.mjs'
import { installedFiles, normalWindow, signIn, signInEntry } from './test-installed.mjs'

const here = import.meta.dirname, root = join(here, '..')
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const until = async (f, what, s = 30) => { for (const end = Date.now() + s * 1000; !f();) { if (Date.now() > end) throw new Error(`Waited too long: ${what}`); await wait(100) } }
// NSIS reads the folder from the end of the line, without quotes.
const start = (file, args = []) => { const p = spawn(file, args, { windowsHide: true, windowsVerbatimArguments: true, argv0: `"${file}"`, stdio: 'ignore', env }); p.end = new Promise((r) => p.on('exit', r)); return p }
const step = async (name, f) => { const t = Date.now(); await f(); console.log(`ok  ${name} (${((Date.now() - t) / 1000).toFixed(1)} s)`) }

const electron = process.argv.includes('--electron')
let env = process.env
const programs = ['jetto.exe', 'jetto-engine.exe', 'jetto-dictation.exe']
const real = process.argv.indexOf('--real'), open = process.argv.indexOf('--open')
if (real > 0 || open > 0) {
  if (!process.env.GITHUB_ACTIONS) { console.error('This installs Jetto and deletes its data. It only runs on GitHub\'s computers.'); process.exit(1) }
  if (open > 0) await openTest(resolve(process.argv[open + 1]))
  else await realTest(resolve(process.argv[real + 1]))
  process.exit(0)
}

// A space, an accent and an & on purpose. Node's rmSync does nothing in such a folder and doesn't say so, hence unlinkSync.
const top = join(mkdtempSync(join(tmpdir(), 'jetto-setup-')), 'a é & b')
const dir = join(top, 'program'), data = join(top, 'data'), project = join(top, 'my project'), busy = join(top, 'busy')
const running = []
const copy = (from, to) => { mkdirSync(dirname(to), { recursive: true }); copyFileSync(from, to) }
function standIn(top, version) {
  const csc = join(process.env.WINDIR, 'Microsoft.NET/Framework64/v4.0.30319/csc.exe')
  const d = join(top, `v${version}`), source = join(top, 'stand-in.cs')
  mkdirSync(d)
  writeFileSync(source, readFileSync(join(here, 'stand-in.cs'), 'utf8').replace('0.0.0.0', version))
  execFileSync(csc, ['/nologo', '/target:winexe', `/out:${join(d, 'jetto.exe')}`, source], { windowsHide: true })
  for (const name of programs.slice(1)) copyFileSync(join(d, 'jetto.exe'), join(d, name))
  writeFileSync(join(d, 'third-party.txt'), 'Stand-in notices')
  return d
}
function build(from, number, data, useElectron) {
  execFileSync(process.execPath, [join(here, 'build.mjs'), '--with', from, '--try', data, '--version', number, ...(useElectron ? ['--electron'] : [])],
    { windowsHide: true, stdio: ['ignore', 'ignore', 'inherit'] })
  return join(root, 'target/packaging/Jetto-' + number + '-setup-try.exe')
}
function contents(folder) {
  return readdirSync(folder, { withFileTypes: true }).flatMap(entry => {
    if (!entry.isDirectory()) return [entry.name]
    const below = contents(join(folder, entry.name))
    return below.length ? below.map(name => join(entry.name, name)) : [entry.name]
  }).sort()
}
try {
  for (const d of [top, project]) mkdirSync(d, { recursive: true })
  const version = /\nversion = "(\d+\.\d+\.\d+)/.exec(readFileSync(join(root, 'Cargo.toml'), 'utf8').replace(/\r/g, ''))[1]
  const now = standIn(top, `${version}.0`), before = standIn(top, '0.0.1.0'), later = standIn(top, '99.0.0.0')
  const extra = electron ? ['LICENSE', 'LICENSES.chromium.html', 'locales\\de.pak', 'locales\\en-GB.pak', 'resources\\app.asar', 'resources\\dictionaries\\COPYING', 'resources\\dictionaries\\de.bdic'] : []
  for (const name of extra) {
    const file = join(now, name)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, 'Stand-in ' + name)
  }
  if (electron) await step('a local path inside app.asar stops the build without printing it', async () => {
    const file = join(now, 'resources/app.asar'), before = readFileSync(file)
    writeFileSync(file, JSON.stringify({ source: join(now, 'private.ts') }))
    const result = spawnSync(process.execPath, [join(here, 'build.mjs'), '--electron', '--with', now, '--try', data],
      { windowsHide: true, encoding: 'utf8' })
    assert.equal(result.status, 1)
    assert.match(result.stderr, /app\.asar contains a local build path/)
    assert(!(result.stdout + result.stderr).includes('private.ts'))
    writeFileSync(file, before)
  })
  const setup = build(now, version, data, electron)

  const install = (...more) => start(setup, ['/S', ...more, `/D=${dir}`])
  const uninstall = (more = '') => start(join(dir, 'uninstall.exe'), ['/S', more])
  const same = (a, b) => readFileSync(a).equals(readFileSync(b))
  const put = (from) => { for (const f of programs) copyFileSync(join(from, f), join(dir, f)) }
  const is = (from) => programs.every((f) => same(join(from, f), join(dir, f)))
  const order = ['jetto-engine.exe', 'uninstall.exe', 'LICENSE.txt', 'third-party.txt', 'jetto-dictation.exe', ...extra, ...(electron ? ['files.txt'] : []), 'jetto.exe']
  const all = [...order].sort()
  // The stand-in works until `busy` is gone.
  const work = async (name, file = join(dir, name === 'window' ? 'jetto.exe' : 'jetto-engine.exe'), where = data) => {
    writeFileSync(busy, '')
    const p = start(file, [`"${where}" ${name} "${busy}"`]); running.push(p)
    await wait(700); assert.equal(p.exitCode, null, 'the stand-in should be running')
    return p
  }
  const waits = async (p, worker, unchanged) => {
    await wait(3000)
    assert.equal(p.exitCode, null, 'it should wait'); assert.equal(worker.exitCode, null, 'the agent should still work'); unchanged()
    unlinkSync(busy)
    assert.equal(await worker.end, 0, 'the agent should end by itself')
  }
  const chats = join(data, 'chats/1/events.jsonl')
  const makeData = () => {
    mkdirSync(join(data, 'chats/1'), { recursive: true }); writeFileSync(chats, '{}\n')
    // What an agent can leave behind: a link to the user's own project, a locked file and a very long path.
    mkdirSync(join(data, 'copies/1'), { recursive: true }); symlinkSync(project, join(data, 'copies/1/link'), 'junction')
    writeFileSync(join(data, 'copies/1/read-only'), 'x', { mode: 0o444 })
    mkdirSync(`\\\\?\\${join(data, 'copies/1', ...Array(8).fill('n'.repeat(40)))}`, { recursive: true })
  }
  await step('first install before either folder exists', async () => {
    const fresh = join(top, 'Programs', 'Jetto')
    assert(!existsSync(data) && !existsSync(fresh))
    assert.equal(await start(setup, ['/S', `/D=${fresh}`]).end, 0)
    assert.deepEqual(contents(fresh), all)
    if (electron) assert.deepEqual(readFileSync(join(fresh, 'files.txt'), 'utf8').trimEnd().split(/\r?\n/), order)
  })
  writeFileSync(join(project, 'mine.txt'), 'mine'); makeData()

  if (electron) {
    await step('the six-file Tauri setup can be upgraded and cannot silently downgrade Electron', async () => {
      const folder = join(top, 'from Tauri'), previous = build(before, '0.0.1', data, false)
      const putHere = file => start(file, ['/S', '/UPDATE', '/D=' + folder]).end
      assert.equal(await putHere(previous), 0)
      assert.deepEqual(contents(folder), ['LICENSE.txt', ...programs, 'third-party.txt', 'uninstall.exe'].sort())
      const other = join(folder, 'resources/app.asar')
      mkdirSync(dirname(other))
      writeFileSync(other, 'mine')
      assert.equal(await putHere(setup), 6)
      assert.equal(readFileSync(other, 'utf8'), 'mine')
      unlinkSync(other)
      assert.equal(await putHere(setup), 0)
      assert.deepEqual(contents(folder), all)
      assert.equal(await putHere(previous), 4)
      for (const name of all) assert(same(join(top, 'Programs', 'Jetto', name), join(folder, name)), name)
    })
    await step('only earlier files absent from the new list go, and only after a successful swap', async () => {
      const folder = join(top, 'earlier files'), list = join(folder, 'files.txt'), retired = join(folder, 'resources/retired/old.pak')
      const update = () => start(setup, ['/S', '/D=' + folder]).end
      assert.equal(await update(), 0)
      mkdirSync(dirname(retired))
      writeFileSync(retired, 'old')
      const mine = join(top, 'outside.txt'), inside = join(folder, 'locales/mine.txt')
      writeFileSync(mine, 'mine')
      writeFileSync(inside, 'keep')
      symlinkSync(project, join(folder, 'linked'), 'junction')
      const more = ['resources\\retired\\old.pak', '..\\outside.txt', '../outside.txt', mine, 'linked\\mine.txt', 'locales\\*.txt', 'locales\\mine.txt:stream', '\\outside.txt']
      writeFileSync(list, readFileSync(list, 'utf8') + more.join('\r\n') + '\r\n')
      const locked = join(folder, 'resources/app.asar'), held = join(top, 'held')
      writeFileSync(locked, 'earlier archive')
      writeFileSync(join(folder, 'locales/de.pak'), 'earlier translation')
      const hold = start(join(now, 'jetto.exe'), ['--hold', '"' + locked + '"', '"' + held + '"']); running.push(hold)
      await until(() => existsSync(held), 'the archive is held')
      try { assert.equal(await update(), 5) } finally { unlinkSync(held); await hold.end }
      assert.equal(readFileSync(retired, 'utf8'), 'old')
      assert.equal(readFileSync(locked, 'utf8'), 'earlier archive')
      assert.equal(readFileSync(join(folder, 'locales/de.pak'), 'utf8'), 'earlier translation')
      assert.equal(await update(), 0)
      assert(!existsSync(dirname(retired)))
      assert.equal(readFileSync(mine, 'utf8'), 'mine')
      assert.equal(readFileSync(inside, 'utf8'), 'keep')
      assert.equal(readFileSync(join(project, 'mine.txt'), 'utf8'), 'mine')
      unlinkSync(join(folder, 'linked'))
      for (const name of all) assert(same(join(top, 'Programs', 'Jetto', name), join(folder, name)), name)
    })
    await step('a retry finishes retiring files after the last move and before cleanup', async () => {
      const folder = join(top, 'after the last move'), fresh = join(folder, '.jetto-new'), old = join(folder, '.jetto-old')
      const update = () => start(setup, ['/S', '/D=' + folder]).end
      assert.equal(await update(), 0)
      mkdirSync(fresh); mkdirSync(old)
      writeFileSync(join(fresh, 'installing'), 'Jetto setup')
      // jetto.exe has moved. The previous list still names a file that this version left out.
      const retired = join(folder, 'locales/retired.pak')
      writeFileSync(retired, 'old')
      writeFileSync(join(old, 'files.txt'), readFileSync(join(folder, 'files.txt'), 'utf8') + 'locales\\retired.pak\r\n')
      assert.equal(await update(), 0)
      assert(!existsSync(retired))
      assert.deepEqual(contents(folder), all)
    })
    await step('a junction at resources or a staging subfolder is refused, also during recovery', async () => {
      writeFileSync(join(project, 'app.asar'), 'mine')
      for (const parent of ['', '.jetto-new', '.jetto-old']) {
        const folder = join(top, 'linked ' + (parent || 'installed'))
        mkdirSync(join(folder, parent), { recursive: true })
        if (parent) {
          mkdirSync(join(folder, '.jetto-new'), { recursive: true })
          writeFileSync(join(folder, '.jetto-new/installing'), 'Jetto setup')
        }
        const link = join(folder, parent, 'resources')
        symlinkSync(project, link, 'junction')
        assert.equal(await start(setup, ['/S', '/D=' + folder]).end, 6, parent)
        assert.equal(readFileSync(join(project, 'app.asar'), 'utf8'), 'mine')
        unlinkSync(link)
      }
    })
    await step('uninstall keeps a foreign file in locales and leaves a replaced resources folder alone', async () => {
      const folder = join(top, 'foreign')
      assert.equal(await start(setup, ['/S', '/D=' + folder]).end, 0)
      const mine = join(folder, 'locales/mine.txt')
      writeFileSync(mine, 'mine')
      // An edited installed list must not control the uninstaller.
      writeFileSync(join(folder, 'files.txt'), 'locales\\mine.txt\r\n')
      renameSync(join(folder, 'resources'), join(top, 'replaced-resources'))
      symlinkSync(project, join(folder, 'resources'), 'junction')
      start(join(folder, 'uninstall.exe'), ['/S'])
      await until(() => !existsSync(join(folder, 'jetto.exe')), 'the window is gone')
      assert.equal(readFileSync(mine, 'utf8'), 'mine')
      assert.equal(readFileSync(join(project, 'app.asar'), 'utf8'), 'mine')
      assert.deepEqual(contents(folder), ['locales\\mine.txt', 'resources'])
      unlinkSync(join(folder, 'resources'))
    })
  }

  for (const blocked of ['folder', 'marker', 'leftover', 'unpack']) await step(`an update restarts the previous tray app after blocked staging: ${blocked}`, async () => {
    const folder = join(top, 'blocked-' + blocked), fresh = join(folder, '.jetto-new')
    const began = join(data, 'began'), held = join(top, 'held')
    mkdirSync(folder)
    for (const f of all) copy(join(f.startsWith('jetto') ? before : join(top, 'Programs', 'Jetto'), f), join(folder, f))
    const originals = all.map(f => readFileSync(join(folder, f)))
    let hold
    if (blocked === 'folder') writeFileSync(fresh, 'mine')
    else if (blocked !== 'unpack') {
      mkdirSync(fresh)
      const marker = join(fresh, 'installing')
      writeFileSync(marker, 'Jetto setup')
      const file = blocked === 'marker' ? marker : join(fresh, 'LICENSE.txt')
      if (file !== marker) writeFileSync(file, 'leftover')
      hold = start(join(now, 'jetto.exe'), ['--hold', `"${file}"`, `"${held}"`]); running.push(hold)
      await until(() => existsSync(held), 'staging lock')
    }
    env = { ...process.env, JETTO_DATA: data, JETTO_TEST_ABORT_UNPACK: blocked === 'unpack' ? '1' : '0' }
    try {
      // The updater launches setup before its own window has released window.lock.
      const owner = blocked === 'folder' ? await work('window', join(now, 'jetto.exe')) : null
      const setupProcess = start(setup, ['/S', '/UPDATE', '/R', '/TRAY', `/D=${folder}`])
      if (owner) await waits(setupProcess, owner, () => assert(!existsSync(began), 'the old window still owns the tray'))
      const code = await setupProcess.end
      assert.equal(code, blocked === 'folder' || blocked === 'marker' ? 6 : 5)
      await until(() => existsSync(began) && readFileSync(began, 'utf8') === '--fake --tray', 'old tray app restarted', 5)
      unlinkSync(began)
      assert.deepEqual(all.map(f => readFileSync(join(folder, f))), originals)
      if (blocked === 'folder') assert.equal(readFileSync(fresh, 'utf8'), 'mine')
    } finally {
      env = process.env
      if (hold) { unlinkSync(held); await hold.end }
    }
  })

  await step('a blocked update cannot start an unverified app or bypass a backup', async () => {
    env = { ...process.env, JETTO_DATA: data }
    try {
      for (const backup of [false, true]) {
        const folder = join(top, backup ? 'pending-recovery' : 'unknown-owner')
        mkdirSync(folder)
        for (const f of all) copy(join(top, 'Programs', 'Jetto', f), join(folder, f))
        if (backup) mkdirSync(join(folder, '.jetto-old'))
        else writeFileSync(join(folder, 'uninstall.exe'), 'unrelated')
        writeFileSync(join(folder, '.jetto-new'), 'mine')
        assert.equal(await start(setup, ['/S', '/UPDATE', '/R', `/D=${folder}`]).end, 6)
        await wait(700)
        assert(!existsSync(join(data, 'began')), 'unsafe restart')
        assert.equal(readFileSync(join(folder, '.jetto-new'), 'utf8'), 'mine')
      }
    } finally { env = process.env }
  })

  await step('a file arriving after the destination check survives a first install', async () => {
    const mine = Buffer.from('created while setup ran\r\n')
    for (const when of ['unpacked', 'backed-up']) {
      const folder = join(top, 'late ' + when), arriving = join(data, 'arriving-' + when)
      writeFileSync(arriving, mine)
      const code = await start(setup, ['/S', `/D=${folder}`]).end
      unlinkSync(arriving)
      assert(readFileSync(join(folder, 'LICENSE.txt')).equals(mine), `file replaced after ${when}`)
      assert.equal(code, 5, 'setup reported a failed write')
      assert.deepEqual(readdirSync(folder), ['LICENSE.txt'], 'undo only files placed by setup')
    }
  })
  await step('a retry after an interrupted first install leaves a new license alone', async () => {
    const folder = join(top, 'retry conflict'), fresh = join(folder, '.jetto-new')
    mkdirSync(fresh, { recursive: true })
    writeFileSync(join(fresh, 'installing'), 'Jetto setup')
    const file = join(folder, 'LICENSE.txt'), mine = Buffer.from('my own license\r\n')
    writeFileSync(file, mine)
    const code = await start(setup, ['/S', `/D=${folder}`]).end
    assert(readFileSync(file).equals(mine), 'a new file in the destination was replaced')
    assert.equal(code, 6)
    assert.equal(readFileSync(join(fresh, 'installing'), 'utf8'), 'Jetto setup')
  })
  await step('retry recognises files moved during a first install, but leaves changed files alone', async () => {
    const original = join(top, 'Programs', 'Jetto')
    for (let moved = 0; moved < order.length; moved++) {
      const folder = join(top, 'cut ' + moved), fresh = join(folder, '.jetto-new')
      mkdirSync(fresh, { recursive: true }); mkdirSync(join(folder, '.jetto-old'))
      writeFileSync(join(fresh, 'installing'), 'Jetto setup')
      order.forEach((f, i) => copy(join(original, f), join(i < moved ? folder : fresh, f)))
      const retry = () => start(setup, ['/S', `/D=${folder}`]).end
      if (moved === 3) {
        const file = join(folder, 'LICENSE.txt'), changed = readFileSync(file)
        changed[changed.length - 1] ^= 1
        writeFileSync(file, changed)
        assert.equal(await retry(), 6)
        assert(readFileSync(file).equals(changed))
        copy(join(original, 'LICENSE.txt'), file)
      }
      assert.equal(await retry(), 0, `after moving ${moved} files`)
      assert.deepEqual(contents(folder), all)
      for (const name of all) assert(same(join(original, name), join(folder, name)), name)
    }
  })
  await step('a first install can be interrupted again during recovery', async () => {
    const folder = join(top, 'two cuts'), fresh = join(folder, '.jetto-new'), old = join(folder, '.jetto-old')
    const original = join(top, 'Programs', 'Jetto'), engine = 'jetto-engine.exe'
    mkdirSync(fresh, { recursive: true }); mkdirSync(old)
    writeFileSync(join(fresh, 'installing'), 'Jetto setup')
    writeFileSync(join(folder, 'mine.txt'), 'keep this')
    for (const f of all) copy(join(original, f), join(f === engine ? folder : fresh, f))
    const retry = () => start(setup, ['/S', `/D=${folder}`]).end
    const cut = join(data, 'cut-before-swap')
    writeFileSync(cut, '')
    try { assert.equal(await retry(), 88) } finally { unlinkSync(cut) }
    assert.equal(await retry(), 0, 'third attempt should finish')
    assert.deepEqual(contents(folder), [...all, 'mine.txt'].sort())
    assert.equal(readFileSync(join(folder, 'mine.txt'), 'utf8'), 'keep this')
    for (const f of all) assert(same(join(original, f), join(folder, f)), f)
  })
  await step('a locked staging file during first-install recovery can be retried', async () => {
    const folder = join(top, 'locked retry'), fresh = join(folder, '.jetto-new')
    const original = join(top, 'Programs', 'Jetto'), held = join(top, 'held-retry')
    mkdirSync(fresh, { recursive: true }); mkdirSync(join(folder, '.jetto-old'))
    writeFileSync(join(fresh, 'installing'), 'Jetto setup')
    for (const f of all) copy(join(original, f), join(f === 'jetto-engine.exe' ? folder : fresh, f))
    const retry = () => start(setup, ['/S', `/D=${folder}`]).end
    const file = join(fresh, 'third-party.txt')
    const lock = start(join(now, 'jetto.exe'), ['--hold', `"${file}"`, `"${held}"`]); running.push(lock)
    await until(() => existsSync(held), 'the staged file is held')
    try {
      assert.equal(await retry(), 5)
      assert.equal(readFileSync(join(fresh, 'installing'), 'utf8'), 'Jetto setup')
    } finally { unlinkSync(held); assert.equal(await lock.end, 0) }
    assert(same(file, join(original, 'third-party.txt')))
    assert.equal(await retry(), 0)
    assert.deepEqual(contents(folder), all)
    for (const f of all) assert(same(join(original, f), join(folder, f)), f)
  })
  await step('a different setup leaves an interrupted first install intact and can update it once complete', async () => {
    const folder = join(top, 'earlier setup'), fresh = join(folder, '.jetto-new'), old = join(folder, '.jetto-old')
    const engine = 'jetto-engine.exe', pending = order.slice(1)
    const source = (f) => f.startsWith('jetto') ? join(before, f) : join(top, 'Programs', 'Jetto', f)
    mkdirSync(fresh, { recursive: true }); mkdirSync(old)
    writeFileSync(join(fresh, 'installing'), 'Jetto setup')
    copy(source(engine), join(folder, engine))
    for (const f of pending) copy(source(f), join(fresh, f))
    const update = () => start(setup, ['/S', '/UPDATE', `/D=${folder}`]).end
    assert.equal(await update(), 6)
    assert.deepEqual(readdirSync(folder).sort(), ['.jetto-new', '.jetto-old', engine])
    assert.deepEqual(readdirSync(old), [])
    assert.deepEqual(contents(fresh), [...pending, 'installing'].sort())
    assert.equal(readFileSync(join(fresh, 'installing'), 'utf8'), 'Jetto setup')
    assert(same(source(engine), join(folder, engine)))
    for (const f of pending) assert(same(source(f), join(fresh, f)), f)
    // Finish the earlier swap using its staged files, with the window last.
    for (const f of pending) { copy(join(fresh, f), join(folder, f)); unlinkSync(join(fresh, f)) }
    unlinkSync(join(fresh, 'installing'))
    if (electron) for (const folder of ['resources/dictionaries', 'resources', 'locales']) rmdirSync(join(fresh, folder))
    rmdirSync(fresh); rmdirSync(old)
    assert.equal(await update(), 0)
    assert.deepEqual(contents(folder), all)
    for (const f of all) assert(same(join(top, 'Programs', 'Jetto', f), join(folder, f)), f)
  })
  await step('an update leaves a portable pair of programs alone without restarting them', async () => {
    const folder = join(top, 'portable'), pair = ['jetto-engine.exe', 'jetto.exe'], began = join(data, 'began')
    mkdirSync(folder)
    for (const f of pair) copy(join(before, f), join(folder, f))
    env = { ...process.env, JETTO_DATA: data }
    try {
      assert.equal(await start(setup, ['/S', '/UPDATE', '/R', `/D=${folder}`]).end, 6)
      assert.deepEqual(readdirSync(folder).sort(), pair)
      for (const f of pair) assert(same(join(before, f), join(folder, f)), f)
      await wait(700)
      assert(!existsSync(began), 'setup started a program from an unverified folder')
    } finally { env = process.env }
  })
  await step('a first install leaves conflicting files and recovery folders alone', async () => {
    for (const name of [...all, '.jetto-old', '.jetto-new']) {
      const folder = join(top, 'occupied ' + name.replaceAll('\\', '-'))
      mkdirSync(folder)
      if (name.startsWith('.')) mkdirSync(join(folder, name))
      const file = name.startsWith('.') ? join(folder, name, 'LICENSE.txt') : join(folder, name)
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(file, 'mine')
      assert.equal(await start(setup, ['/S', `/D=${folder}`]).end, 6, name)
      assert.deepEqual(name.startsWith('.') ? readdirSync(folder) : contents(folder), [name])
      assert.equal(readFileSync(file, 'utf8'), 'mine')
    }
    const other = join(top, 'other program')
    mkdirSync(other)
    for (const name of all) copy(join(before, 'jetto.exe'), join(other, name))
    assert.equal(await start(setup, ['/S', `/D=${other}`]).end, 6)
    for (const name of all) assert(same(join(before, 'jetto.exe'), join(other, name)))
    assert.equal(await start(setup, ['/S', `/D=${join(data, 'chats')}`]).end, 6)
    assert.equal(readFileSync(chats, 'utf8'), '{}\n')
  })
  await step('uninstall leaves a project behind a linked staging folder alone', async () => {
    assert.equal(await install().end, 0)
    const sentinel = join(project, 'LICENSE.txt')
    writeFileSync(sentinel, 'mine')
    const links = ['.jetto-new', '.jetto-old'].map(name => join(dir, name))
    for (const link of links) symlinkSync(project, link, 'junction')
    uninstall()
    await until(() => !existsSync(join(dir, 'uninstall.exe')), 'the program is gone')
    await wait(1000)
    assert.equal(readFileSync(sentinel, 'utf8'), 'mine')
    for (const link of links) if (existsSync(link)) unlinkSync(link)
  })
  await step('a first install puts ' + all.length + ' files in the folder', async () => { assert.equal(await install().end, 0); assert.deepEqual(contents(dir), all); assert(is(now)) })
  await step('an installed copy gives no permission to overwrite unmarked staging folders', async () => {
    const old = join(dir, '.jetto-old'), fresh = join(dir, '.jetto-new')
    mkdirSync(old); mkdirSync(fresh)
    writeFileSync(join(old, 'LICENSE.txt'), 'mine')
    for (const text of [null, 'not setup', 'Jetto setup\nother']) {
      if (text) writeFileSync(join(fresh, 'installing'), text)
      assert.equal(await install().end, 6)
      assert.equal(readFileSync(join(old, 'LICENSE.txt'), 'utf8'), 'mine')
    }
    unlinkSync(join(old, 'LICENSE.txt')); unlinkSync(join(fresh, 'installing'))
    rmdirSync(old); rmdirSync(fresh)
    assert.deepEqual(contents(dir), all)
  })
  await step('an inaccessible lock stops setup until it can check again', async () => {
    put(before)
    const file = join(data, 'window.lock'), held = join(top, 'held')
    writeFileSync(file, '')
    const hold = start(join(now, 'jetto.exe'), ['--hold', `"${file}"`, `"${held}"`]); running.push(hold)
    await until(() => existsSync(held), 'the lock file is held')
    assert.equal(await install().end, 3); assert(is(before))
    unlinkSync(held); assert.equal(await hold.end, 0)
    assert.equal(await install().end, 0); assert(is(now))
  })
  await step('an update waits for an agent that works', async () => {
    put(before); const w = await work('engine'), p = install()
    await waits(p, w, () => assert(is(before))); assert.equal(await p.end, 0); assert(is(now))
  })
  await step('an update stops an engine where no agent works, at once', async () => {
    put(before); const w = await work('engine'); writeFileSync(join(data, 'idle'), '')
    const t = Date.now(), p = install()
    assert.equal(await p.end, 0); assert(Date.now() - t < 6000, 'it should not wait'); assert.equal(await w.end, 0); assert(is(now))
    unlinkSync(join(data, 'idle')); unlinkSync(busy)
  })
  await step('an update waits for an open window', async () => {
    put(before); const w = await work('window'), p = install()
    await waits(p, w, () => assert(is(before))); assert.equal(await p.end, 0); assert(is(now))
  })
  await step('an update waits for an engine that keeps its data elsewhere', async () => {
    put(before); const other = join(top, 'other data'); mkdirSync(other)
    const w = await work('engine', undefined, other), p = install()
    await waits(p, w, () => assert(is(before))); assert.equal(await p.end, 0); assert(is(now))
  })
  await step('an update of a version without the program for speech brings it', async () => {
    put(before); unlinkSync(join(dir, 'jetto-dictation.exe'))
    assert.equal(await install().end, 0); assert(is(now)); assert.deepEqual(contents(dir), all)
    // And when it can't finish, the old version stays as it was, without it.
    put(before); unlinkSync(join(dir, 'jetto-dictation.exe'))
    const held = join(top, 'held'), hold = start(join(now, 'jetto.exe'), ['--hold', `"${join(dir, 'third-party.txt')}"`, `"${held}"`]); running.push(hold)
    await until(() => existsSync(held), 'the file is held')
    try { assert.equal(await install().end, 5) } finally { unlinkSync(held); await hold.end }
    assert.deepEqual(contents(dir), all.filter((f) => f !== 'jetto-dictation.exe'))
    assert.equal(await install().end, 0); assert(is(now))
  })
  await step('it gives up with code 3 and changes nothing', async () => {
    put(before); const w = await work('engine'); assert.equal(await install().end, 3); assert(is(before)); assert.equal(w.exitCode, null)
    unlinkSync(busy); await w.end
  })
  await step('an older version never replaces a newer one by itself', async () => { put(later); assert.equal(await install().end, 4); assert(is(later)) })
  await step('when one file can\'t be changed, the old version is put back', async () => {
    put(before); writeFileSync(join(dir, 'third-party.txt'), 'old')
    // Nobody else may touch the file while this runs.
    const held = join(top, 'held'), hold = start(join(now, 'jetto.exe'), ['--hold', `"${join(dir, 'third-party.txt')}"`, `"${held}"`]); running.push(hold)
    await until(() => existsSync(held), 'the file is held')
    assert.equal(await install().end, 5); assert(is(before)); unlinkSync(held); assert.equal(await hold.end, 0)
    assert.equal(readFileSync(join(dir, 'third-party.txt'), 'utf8'), 'old'); assert.deepEqual(contents(dir), all)
  })
  await step('a setup that was cut off halfway is repaired by the next one', async () => {
    mkdirSync(join(dir, '.jetto-new'))
    writeFileSync(join(dir, '.jetto-new/installing'), 'Jetto setup')
    mkdirSync(join(dir, '.jetto-old')); copy(join(before, 'jetto.exe'), join(dir, '.jetto-old/jetto.exe')); unlinkSync(join(dir, 'jetto.exe'))
    assert.equal(await install().end, 0); assert(is(now)); assert.deepEqual(contents(dir), all)
  })
  await step('a failed restore keeps the backup and can be retried', async () => {
    put(before)
    const old = join(dir, '.jetto-old'), fresh = join(dir, '.jetto-new')
    mkdirSync(old); mkdirSync(fresh)
    writeFileSync(join(fresh, 'installing'), 'Jetto setup')
    copy(join(now, 'jetto.exe'), join(fresh, 'jetto.exe'))
    writeFileSync(join(old, 'LICENSE.txt'), 'original')
    writeFileSync(join(dir, 'LICENSE.txt'), 'replacement')
    const held = join(top, 'held'), hold = start(join(now, 'jetto.exe'), ['--hold', `"${join(dir, 'LICENSE.txt')}"`, `"${held}"`]); running.push(hold)
    await until(() => existsSync(held), 'the replacement file is held')
    env = { ...process.env, JETTO_DATA: data }
    try { assert.equal(await install('/UPDATE', '/R', '/TRAY').end, 5) } finally { env = process.env }
    await wait(500)
    assert(!existsSync(join(data, 'began')), 'failed recovery must not start a mixed install')
    assert.equal(readFileSync(join(old, 'LICENSE.txt'), 'utf8'), 'original')
    assert(same(join(fresh, 'jetto.exe'), join(now, 'jetto.exe')))
    assert(existsSync(join(fresh, 'installing')))
    unlinkSync(held); assert.equal(await hold.end, 0)
    // Hold a later file during the next swap so we can inspect the restored version.
    const laterFile = start(join(now, 'jetto.exe'), ['--hold', `"${join(dir, 'third-party.txt')}"`, `"${held}"`]); running.push(laterFile)
    await until(() => existsSync(held), 'a later file is held')
    assert.equal(await install().end, 5)
    assert.equal(readFileSync(join(dir, 'LICENSE.txt'), 'utf8'), 'original')
    assert(is(before))
    unlinkSync(held); assert.equal(await laterFile.end, 0)
    assert.equal(await install().end, 0); assert(is(now)); assert.deepEqual(contents(dir), all)
  })
  await step('on a disk without hard links a failed copy leaves the old files', async () => {
    put(before)
    const file = join(dir, 'LICENSE.txt'), held = join(top, 'held')
    writeFileSync(file, 'original')
    const hold = start(join(now, 'jetto.exe'), ['--hold', `"${file}"`, `"${held}"`]); running.push(hold)
    await until(() => existsSync(held), 'the old file is held')
    env = { ...process.env, JETTO_TEST_COPY_BACKUP: '1' }
    try {
      assert.equal(await install().end, 5); assert(is(before))
      unlinkSync(held); assert.equal(await hold.end, 0)
      assert.equal(readFileSync(file, 'utf8'), 'original')
      assert.deepEqual(contents(dir), all)
      assert.equal(await install().end, 0); assert(is(now))
    } finally { env = process.env }
  })
  await step('what Jetto starts by itself brings Jetto back, also when it didn\'t work', async () => {
    env = { ...process.env, JETTO_DATA: data }
    const began = join(data, 'began'), came = async (how, code, want) => { assert.equal(await install('/UPDATE', '/R', ...how).end, code); await until(() => existsSync(began) && readFileSync(began, 'utf8') === want, want); unlinkSync(began) }
    put(before); await came([], 0, '--fake'); assert(is(now))
    put(before); await came(['/TRAY'], 0, '--fake --tray'); assert(is(now))
    put(later); await came(['/TRAY'], 4, '--fake --tray'); assert(is(later))
    put(before); const held = join(top, 'held'), hold = start(join(now, 'jetto.exe'), ['--hold', `"${join(dir, 'third-party.txt')}"`, `"${held}"`]); running.push(hold)
    await until(() => existsSync(held), 'the file is held'); await came([], 5, '--fake'); assert(is(before)); unlinkSync(held); await hold.end
    assert.deepEqual(contents(dir), all); env = process.env
  })
  await step('an update that is refused opens the old version again and leaves the reason', async () => {
    env = { ...process.env, JETTO_DATA: data }
    const began = join(data, 'began'), why = join(data, 'update/refused.txt'), held = join(top, 'held'), lock = join(data, 'window.lock')
    const hold = async (file) => { const p = start(join(now, 'jetto.exe'), ['--hold', `"${file}"`, `"${held}"`]); running.push(p); await until(() => existsSync(held), 'the file is held'); return p }
    const back = async (reason) => {
      await until(() => existsSync(began), 'the old version is opened again: ' + reason, 5)
      assert.equal(readFileSync(began, 'utf8'), '--fake --tray'); assert.equal(readFileSync(why, 'utf8'), reason)
      unlinkSync(began); unlinkSync(why); assert.deepEqual(contents(dir), all)
    }
    const update = () => install('/UPDATE', '/R', '/TRAY')
    mkdirSync(join(data, 'update'))
    try {
      // The updater starts setup while its own window is still there. A second Jetto would only find that window, and end.
      put(later)
      const owner = await work('window', join(now, 'jetto.exe')), p = update()
      await waits(p, owner, () => { assert(is(later)); assert(!existsSync(began), 'the old window is still there') })
      assert.equal(await p.end, 4); await back('older'); assert(is(later))
      // Another program has the lock, so setup can't tell whether Jetto runs.
      put(before); writeFileSync(lock, '')
      let h = await hold(lock)
      assert.equal(await update().end, 3); await back('locked'); assert(is(before))
      unlinkSync(held); await h.end
      const w = await work('engine')
      assert.equal(await update().end, 3); await back('busy'); assert(is(before))
      unlinkSync(busy); await w.end
      h = await hold(join(dir, 'third-party.txt'))
      assert.equal(await update().end, 5); await back('files'); assert(is(before))
      unlinkSync(held); await h.end
      writeFileSync(join(dir, '.jetto-new'), 'mine')
      assert.equal(await update().end, 6); await until(() => existsSync(began), 'the old version is opened again', 5)
      assert.equal(readFileSync(why, 'utf8'), 'folder'); assert(is(before))
      unlinkSync(join(dir, '.jetto-new')); unlinkSync(began); unlinkSync(why)
      // Someone who starts setup without the updater gets no such file, and one that worked leaves none.
      put(later); assert.equal(await install().end, 4); assert(!existsSync(why))
      put(before); assert.equal(await update().end, 0); assert(is(now)); assert(!existsSync(why))
      await until(() => existsSync(began), 'the new version is opened'); unlinkSync(began)
    } finally { env = process.env; rmdirSync(join(data, 'update')) }
  })
  await step('after a cut in the middle the next setup starts from whole files', async () => {
    // Two of the new files were in place already.
    put(before); for (const d of ['.jetto-old', '.jetto-new']) mkdirSync(join(dir, d))
    writeFileSync(join(dir, '.jetto-new/installing'), 'Jetto setup')
    copy(join(before, 'jetto-engine.exe'), join(dir, '.jetto-old/jetto-engine.exe')); copy(join(now, 'jetto-engine.exe'), join(dir, 'jetto-engine.exe')); copy(join(now, 'jetto.exe'), join(dir, '.jetto-new/jetto.exe'))
    // And now it can't be changed, so what comes back has to be the old version, both of them.
    const held = join(top, 'held'), hold = start(join(now, 'jetto.exe'), ['--hold', `"${join(dir, 'third-party.txt')}"`, `"${held}"`]); running.push(hold)
    await until(() => existsSync(held), 'the file is held'); assert.equal(await install().end, 5); assert(is(before)); unlinkSync(held); await hold.end
    assert.equal(await install().end, 0); assert(is(now)); assert.deepEqual(contents(dir), all)
  })
  await step('uninstalling waits for an agent, and keeps the chats and files that aren\'t ours', async () => {
    writeFileSync(join(data, 'startup.txt'), 'x'); mkdirSync(join(data, 'update')); writeFileSync(join(data, 'update/setup.exe'), 'x')
    mkdirSync(join(data, 'dictation')); writeFileSync(join(data, 'dictation/model.gguf'), 'x')
    const alternate = join(top, 'uninstall override')
    mkdirSync(alternate); writeFileSync(join(alternate, 'startup.txt'), 'keep')
    writeFileSync(join(dir, 'theirs.txt'), 'x'); const w = await work('engine')
    env = { ...process.env, JETTO_DATA: alternate, JETTO_POS: '-6000,60' }
    try { uninstall() } finally { env = process.env }
    await wait(3000); assert(existsSync(join(dir, 'jetto.exe'))); assert.equal(w.exitCode, null)
    unlinkSync(busy); assert.equal(await w.end, 0)
    await until(() => !existsSync(join(dir, 'uninstall.exe')), 'the program is gone'); await wait(1000)
    assert.deepEqual(readdirSync(dir), ['theirs.txt']); assert(existsSync(chats)); unlinkSync(join(dir, 'theirs.txt'))
    assert.equal(readFileSync(join(alternate, 'startup.txt'), 'utf8'), 'keep')
    assert(!existsSync(join(data, 'startup.txt')), 'it doesn\'t start with Windows anymore'); assert(!existsSync(join(data, 'update')), 'a new version that was fetched')
    assert(!existsSync(join(data, 'dictation')), 'what was fetched to write down speech')
  })
  const aside = join(data, 'aside'), film = join(aside, '1/17-0/film.mov')
  const makeHeld = () => { mkdirSync(join(aside, 'list'), { recursive: true }); mkdirSync(join(film, '..'), { recursive: true }); writeFileSync(film, 'film'); writeFileSync(join(aside, 'list/17-0.json'), '{}') }
  const left = () => readdirSync(data)
  await step('uninstalling with /DELETECHATS leaves what was kept after a delete, and the project behind a link', async () => {
    makeHeld(); writeFileSync(join(data, 'a file & more.txt'), 'x', { mode: 0o444 }); symlinkSync(project, join(data, 'a link'), 'junction')
    assert.equal(await install().end, 0); uninstall('/DELETECHATS')
    await until(() => !existsSync(dir) && left().length === 1, 'the chats are gone'); await wait(1000)
    assert.deepEqual(left(), ['aside']); assert.equal(readFileSync(film, 'utf8'), 'film'); assert(existsSync(join(aside, 'list/17-0.json')), 'a new install still finds it')
    assert.equal(readFileSync(join(project, 'mine.txt'), 'utf8'), 'mine')
  })
  await step('/DELETEHELD alone deletes nothing', async () => {
    makeData(); assert.equal(await install().end, 0); uninstall('/DELETEHELD')
    await until(() => !existsSync(dir), 'the program is gone'); await wait(1000); assert(existsSync(chats) && existsSync(film))
  })
  await step('what can\'t be deleted stays, with its list', async () => {
    writeFileSync(join(aside, 'stuck'), ''); assert.equal(await install().end, 0); uninstall('/DELETECHATS /DELETEHELD')
    await until(() => !existsSync(dir) && left().length === 1, 'the chats are gone'); await wait(1000); assert(existsSync(film)); unlinkSync(join(aside, 'stuck'))
  })
  await step('with /DELETECHATS and /DELETEHELD everything is gone, and not the project behind a link', async () => {
    makeData(); assert.equal(await install().end, 0); uninstall('/DELETECHATS /DELETEHELD')
    await until(() => !existsSync(data) && !existsSync(dir), 'everything is gone')
    assert.equal(readFileSync(join(project, 'mine.txt'), 'utf8'), 'mine')
  })
  await step('with nothing kept, /DELETECHATS is enough', async () => {
    makeData(); mkdirSync(join(aside, 'list'), { recursive: true }); assert.equal(await install().end, 0); uninstall('/DELETECHATS')
    await until(() => !existsSync(data) && !existsSync(dir), 'everything is gone')
  })
  console.log('The installer works.')
} finally {
  if (existsSync(busy)) unlinkSync(busy)
  for (const p of running) if (p.exitCode === null) p.kill()
  await wait(500)
  rmSync(join(top, '..'), { recursive: true, force: true, maxRetries: 5, retryDelay: 300 })
}

async function realTest(setup) {
  const local = process.env.LOCALAPPDATA, dir = join(local, 'Programs/Jetto'), data = join(local, 'Jetto')
  const link = join(process.env.APPDATA, 'Microsoft/Windows/Start Menu/Programs/Jetto.lnk')
  const listed = () => spawnSync('reg.exe', ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Jetto'], { windowsHide: true }).status === 0
  assert(!existsSync(data), 'Jetto was used on this computer')
  await step('install', async () => { assert.equal(await start(setup, ['/S']).end, 0); assert(existsSync(link)); assert(listed()) })
  if (electron) {
    await step('the installed files, licences, Windows version, icon and DLL imports', () => installedFiles(dir))
    await step('the normal program starts its engine, keeps debugging and Node off and ends on --uninstall', () => normalWindow(dir, until))
  }
  await step('the installed program for speech starts and answers', () => answers(join(dir, 'jetto-dictation.exe')))
  await step('an update stops an engine where no agent works, at once', async () => {
    const engine = start(join(dir, 'jetto-engine.exe'), ['--fake', '--idle', '600'])
    await until(() => existsSync(join(data, 'engine.address')), 'the engine is ready')
    const t = Date.now(), p = start(setup, ['/S'])
    assert.equal(await engine.end, 0); assert.equal(await p.end, 0); assert(Date.now() - t < 20000, 'it should not wait for the idle time')
  })
  const startup = electron && process.argv.includes('--startup')
  if (startup) await step('Windows starts the installed copy at sign-in', () => signIn(dir, until))
  await step('uninstall keeps the data', async () => {
    start(join(dir, 'uninstall.exe'), ['/S']); await until(() => !existsSync(dir) && !listed() && !existsSync(link), 'it is gone'); assert(existsSync(data))
    if (startup) assert.equal(signInEntry(), null, 'uninstall removed the entry for sign-in')
  })
  await step('uninstall with the data', async () => {
    assert.equal(await start(setup, ['/S']).end, 0); start(join(dir, 'uninstall.exe'), ['/S', '/DELETECHATS'])
    await until(() => !existsSync(dir) && !existsSync(data), 'everything is gone')
  })
}

async function openTest(setup) {
  const top = mkdtempSync(join(tmpdir(), 'jetto-open-')), dir = join(top, 'Jetto')
  try {
    const previous = build(standIn(top, '0.0.1.0'), '0.0.1', join(top, 'data'), false)
    const install = file => start(file, ['/S', '/UPDATE', '/D=' + dir]).end
    await step('upgrade a six-file installation, refuse the older setup and keep the installed test build', async () => {
      assert.equal(await install(previous), 0)
      assert.deepEqual(contents(dir), ['LICENSE.txt', ...programs, 'third-party.txt', 'uninstall.exe'].sort())
      assert.equal(await install(setup), 0)
      assert.equal(await install(previous), 4)
      assert(existsSync(join(dir, 'resources/app.asar')))
    })
    execFileSync(process.execPath, [join(root, 'ui/test/e2e/run.mjs'), dir, '--electron', '--only', 'open'],
      { windowsHide: true, stdio: 'inherit' })
  } finally {
    if (existsSync(join(dir, 'uninstall.exe'))) {
      start(join(dir, 'uninstall.exe'), ['/S'])
      await until(() => !existsSync(dir), 'the test build is gone')
    }
    rmSync(top, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 })
  }
}
