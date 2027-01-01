import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import fs, { chmodSync, closeSync, existsSync, linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { setTimeout } from 'node:timers/promises'
import { dataFolder, localSocket, profile } from '../src/data.ts'
import { logError } from '../src/log.ts'
import { turn, windowLock } from '../src/locks.ts'

function temp(t: TestContext) {
  const top = mkdtempSync(join(realpathSync.native(tmpdir()), 'j-'))
  t.after(() => rmSync(top, { recursive: true, force: true }))
  return top
}

const unix = process.platform !== 'win32'
const mode = (path: string) => statSync(path).mode & 0o7777
const check = (JETTO_DATA: string) => dataFolder({ JETTO_DATA })

test('each data folder has its own profile, including after another start', t => {
  const top = temp(t), data = check(join(top, 'nested', 'data'))
  const here = profile(data)
  assert.equal(here, join(data, 'webview', 'chromium'))
  assert.equal(profile(check(data + '/.')), here)
  assert.notEqual(profile(check(join(top, 'other'))), here)
  if (unix) {
    assert.equal(mode(data), 0o700)
    assert.equal(mode(join(top, 'nested')), 0o700)
  }
})

test('a profile leaves a regular file at the Chromium lock name alone', { skip: !unix }, t => {
  const data = check(join(temp(t), 'data')), store = profile(data), lock = join(store, 'SingletonLock')
  writeFileSync(lock, 'keep')
  assert.throws(() => profile(data), /lock file/)
  assert.equal(readFileSync(lock, 'utf8'), 'keep')
  rmSync(lock)
  symlinkSync('host-123', lock)
  assert.equal(profile(data), store)
})

test('only one copy holds the window lock and closing it lets another in', t => {
  const top = temp(t), data = check(join(top, 'data'))
  const lock = windowLock(data)
  try {
    assert.throws(() => closeSync(windowLock(data)))
    closeSync(windowLock(check(join(top, 'other'))))
  } finally { closeSync(lock) }
  closeSync(windowLock(data))
})

test('starts take turns', async t => {
  const folder = temp(t), done = turn(folder)
  const other = spawn(process.execPath, ['-e', `import(${JSON.stringify(new URL('../src/locks.ts', import.meta.url).href)}).then(({ turn }) => { console.log('waits'); turn(${JSON.stringify(folder)})(); console.log('mine') })`], { stdio: ['ignore', 'pipe', 'inherit'] })
  let said = ''
  other.stdout.on('data', bytes => { said += bytes })
  const end = once(other, 'exit')
  while (!said) await once(other.stdout, 'data')
  await setTimeout(150)
  assert.equal(said.trim(), 'waits')
  done()
  assert.deepEqual(await end, [0, null])
  assert.match(said, /mine/)
})

test('an invalid address stops before it creates a parent', { skip: !unix }, t => {
  const top = temp(t), missing = join(top, 'missing')
  assert.throws(() => dataFolder({}), /Set HOME/)
  assert.throws(() => dataFolder({ HOME: 'relative' }), /Set HOME/)
  for (const name of ['../elsewhere', 'a\nb', 'a\rb', 'a\0b', 'é'.repeat(60)]) {
    assert.throws(() => check(missing + '/' + name), /private data folder/)
  }
  assert.ok(!existsSync(missing) && !existsSync(join(top, 'elsewhere')))
})

test('parents behind links are checked before use, including a relocated home', { skip: !unix }, t => {
  const top = temp(t), dir = join(top, 'home'), link = join(top, 'link')
  mkdirSync(dir)
  symlinkSync(dir, link)
  assert.equal(dataFolder({ HOME: link }), join(dir, '.jetto'))
  assert.equal(check(join(link, 'data')), join(dir, 'data'))
  chmodSync(dir, 0o777)
  assert.throws(() => check(join(link, 'nested/data')))
  assert.throws(() => dataFolder({ HOME: link }))
  assert.ok(!existsSync(join(dir, 'nested')))
})

test('a shared folder, an inaccessible one, a file and a final link stay untouched', { skip: !unix }, t => {
  const top = temp(t), dir = join(top, 'data'), alias = join(top, 'alias'), file = join(top, 'file')
  mkdirSync(dir)
  for (const bits of [0o777, 0o755, 0o500, 0o070]) {
    chmodSync(dir, bits)
    assert.throws(() => check(dir))
    assert.equal(mode(dir), bits)
  }
  chmodSync(dir, 0o700)
  symlinkSync(dir, alias)
  assert.throws(() => check(alias + '/'))
  writeFileSync(file, 'kept')
  assert.throws(() => check(file))
  assert.equal(readFileSync(file, 'utf8'), 'kept')
})

test('the data folder must belong to this account', { skip: !unix }, t => {
  const top = temp(t), data = check(join(top, 'data'))
  const caller = process.geteuid!()
  // The same checks have to work on a runner without permission to chown.
  t.mock.method(process as { geteuid(): number }, 'geteuid', () => caller + 1)
  assert.throws(() => check(top), /private data folder/)
  assert.throws(() => check(data), /private data folder/)
  assert.throws(() => dataFolder({ HOME: top }), /private data folder/)
  assert.ok(!existsSync(join(top, '.jetto')))
})

test('only a known old default becomes private and only after checking its contents', { skip: !unix }, t => {
  const HOME = temp(t), data = join(HOME, '.jetto'), chats = join(data, 'chats')
  const old = () => dataFolder({ HOME })
  mkdirSync(data)
  writeFileSync(join(data, 'list.jsonl'), 'kept')
  chmodSync(data, 0o755)
  assert.throws(old)
  mkdirSync(chats)
  chmodSync(chats, 0o777)
  assert.throws(old)
  assert.equal(mode(data), 0o755)
  chmodSync(chats, 0o755)
  chmodSync(data, 0o1755)
  assert.throws(old)
  assert.equal(mode(data), 0o1755)
  chmodSync(data, 0o755)
  assert.equal(old(), data)
  assert.equal(mode(data), 0o700)
  assert.equal(readFileSync(join(data, 'list.jsonl'), 'utf8'), 'kept')
  rmSync(data, { recursive: true })
  mkdirSync(data)
  for (const name of ['engine.log', 'engine.lock']) writeFileSync(join(data, name), '')
  chmodSync(data, 0o755)
  assert.equal(old(), data)
  assert.equal(mode(data), 0o700)
})

test('another start sees windows.json renamed into place after listing the folder', { skip: !unix }, t => {
  const data = check(join(temp(t), 'data')), file = join(data, 'windows.json'), tmp = join(data, 'writing')
  const list = fs.readdirSync
  let listings = 0, hide = false
  const listing = t.mock.method(fs, 'readdirSync', (path: string, options: { encoding: 'buffer' }) => {
    const names = list(path, options)
    if (path !== data) return names
    listings++
    if (names.some(name => name.toString() === 'writing')) renameSync(tmp, file)
    // On a case-insensitive disk the lookup can succeed even when no listing has the exact name.
    return hide ? names.filter(name => name.toString() !== 'windows.json') : names
  })
  syncBuiltinESMExports()
  try {
    writeFileSync(tmp, '[]')
    assert.equal(check(data), data)
    assert.equal(listings, 2)
    hide = true
    listings = 0
    assert.throws(() => check(data), /private data folder/)
    assert.ok(listings <= 3)
    hide = false
    listings = 0
    rmSync(file)
    symlinkSync('other', tmp)
    assert.throws(() => check(data), /private data folder/)
    assert.equal(listings, 2)
  } finally {
    listing.mock.restore()
    syncBuiltinESMExports()
  }
})

test('all known names have the right kind and exact spelling, even in a private folder', { skip: !unix }, t => {
  const top = temp(t), data = check(join(top, 'data')), outside = join(top, 'keep')
  writeFileSync(outside, 'kept')
  const files = ['engine.lock', 'engine.log', 'engine.address', 'window.lock', 'window.name', 'window.json',
    'windows.json', 'format.json', 'format-copy.json', 'started.json', 'list.jsonl', 'closed.once', 'outside.txt']
  const dirs = ['chats', 'files', 'copies', 'webview', 'browser', 'update']
  if (process.platform === 'linux') {
    files.push('accounts.json', 'allowed.json')
    dirs.push('accounts', 'aside', 'auto')
  }
  for (const name of [...files, ...dirs, 'engine.sock']) {
    const path = join(data, name)
    if (files.includes(name)) mkdirSync(path)
    else writeFileSync(path, '')
    assert.throws(() => check(data), name)
    rmSync(path, { recursive: true })
    symlinkSync(outside, path)
    assert.throws(() => check(data), name)
    rmSync(path)
    linkSync(outside, path)
    assert.throws(() => check(data), name)
    rmSync(path)
    const alias = join(data, name.toUpperCase())
    writeFileSync(alias, 'kept')
    if (existsSync(path)) assert.throws(() => check(data), alias)
    else assert.equal(check(data), data)
    rmSync(alias)
  }
  mkdirSync(join(data, 'webview'))
  symlinkSync(top, join(data, 'webview', 'chromium'))
  assert.throws(() => profile(data))
  assert.equal(readFileSync(outside, 'utf8'), 'kept')
})

test('a link with a non-UTF-8 name cannot hide behind a regular file', { skip: !unix }, t => {
  const data = check(join(temp(t), 'data'))
  const link = Buffer.concat([Buffer.from(join(data, 'name-')), Buffer.from([0xff])])
  try { symlinkSync('missing', link) }
  catch (e) {
    // Some Mac volumes require well-formed UTF-8 for every name.
    if (process.platform === 'darwin' && ['EINVAL', 'EILSEQ'].includes((e as NodeJS.ErrnoException).code ?? '')) {
      return t.skip('This volume rejects non-UTF-8 names.')
    }
    throw e
  }
  assert.throws(() => check(data), /private data folder/)
  writeFileSync(link.toString(), 'keep')
  assert.throws(() => check(data), /private data folder/)
  assert.equal(readFileSync(link.toString(), 'utf8'), 'keep')
})

test('a link to a folder whose name is not UTF-8 is refused before anything is made', { skip: !unix }, t => {
  const top = temp(t), bad = Buffer.concat([Buffer.from(join(top, 'home-')), Buffer.from([0xff])]), link = join(top, 'link')
  try { mkdirSync(bad, { mode: 0o700 }) }
  catch (e) {
    if (process.platform === 'darwin' && ['EINVAL', 'EILSEQ'].includes((e as NodeJS.ErrnoException).code ?? '')) {
      return t.skip('This volume rejects non-UTF-8 names.')
    }
    throw e
  }
  symlinkSync(bad, link)
  const before = readdirSync(top).length
  assert.throws(() => check(join(link, 'data')), /single-line UTF-8 path/)
  assert.equal(readdirSync(top).length, before)
  assert.deepEqual(readdirSync(bad), [])
})

test('a copied address cannot lead back to the original socket', { skip: !unix }, async t => {
  const top = temp(t), data = check(join(top, 'a')), other = check(join(top, 'b'))
  const name = join(data, 'engine.sock'), server = createServer()
  await new Promise<void>((yes, no) => server.once('error', no).listen(name, yes))
  try {
    assert.equal(check(data), data)
    assert.ok(localSocket(data, name))
    assert.ok(!localSocket(other, name))
    symlinkSync(name, join(other, 'engine.sock'))
    assert.ok(!localSocket(other, join(other, 'engine.sock')))
  } finally { server.close() }
})

test('a named pipe is local to this computer', { skip: unix }, () => {
  const suffix = 'a'.repeat(32)
  assert.ok(localSocket('', String.raw`\\.\pipe\jetto-${suffix}`))
  assert.ok(!localSocket('', String.raw`\\elsewhere\pipe\jetto-${suffix}`))
  assert.ok(!localSocket('', String.raw`\\.\pipe\other-${suffix}`))
})

test('a log stays small and cannot overwrite another file through a link', t => {
  const top = temp(t), file = join(top, 'window.log'), other = join(top, 'keep')
  writeFileSync(file, 'a'.repeat(1_000_000))
  logError(file)
  assert.match(readFileSync(file, 'utf8'), /^\S+ Unexpected error in the window\.\n$/)
  rmSync(file)
  writeFileSync(other, 'kept')
  linkSync(other, file)
  logError(file)
  if (unix) {
    rmSync(file)
    symlinkSync(other, file)
    logError(file)
  }
  assert.equal(readFileSync(other, 'utf8'), 'kept')
})
