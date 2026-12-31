import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { detect, onlyRootWrites, owned, tools } from '../src/copy.ts'

function folder(t: TestContext) {
  const at = mkdtempSync(join(tmpdir(), 'jetto-copy-'))
  t.after(() => rmSync(at, { recursive: true, force: true }))
  return (name: string, content = '') => {
    const file = join(at, name)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, content)
    return file
  }
}

test('only a Windows setup has the uninstaller beside it', t => {
  const make = folder(t), exe = make('jetto.exe')
  assert.equal(detect(exe, 'win32').kind, 'none')
  make('uninstall.exe')
  assert.deepEqual(detect(exe, 'win32'), { kind: 'windows', target: dirname(exe) })
})

test('a writable Mac bundle needs its Info.plist and a writable parent', t => {
  const make = folder(t), exe = make('A copy.app/Contents/MacOS/jetto')
  assert.equal(detect(exe, 'darwin').kind, 'none')
  const target = dirname(dirname(make('A copy.app/Contents/Info.plist')))
  assert.deepEqual(detect(exe, 'darwin'), { kind: 'bundle', target })
  for (const blocked of [target, dirname(target)]) assert.equal(detect(exe, 'darwin', {}, p => p !== blocked).kind, 'package')
  assert.equal(detect(make('A copy.app/MacOS/jetto'), 'darwin').kind, 'none')
})

test('the folder of the archive needs its programs, application archive and both notices', t => {
  const make = folder(t), exe = make('Jetto/app/jetto')
  make('Jetto/app/jetto-engine')
  assert.equal(detect(exe, 'linux', {}).kind, 'none')
  const target = dirname(make('Jetto/jetto'))
  make('Jetto/LICENSE.txt', 'my licence')
  make('Jetto/app/resources/app.asar')
  assert.equal(detect(exe, 'linux', {}).kind, 'none')
  const notice = make('Jetto/third-party.txt')
  assert.deepEqual(detect(exe, 'linux', {}), { kind: 'folder', target })
  assert.equal(detect(exe, 'linux', {}, () => false).kind, 'package')
  assert.equal(detect(make('Jetto/app/other'), 'linux', {}).kind, 'none')
  rmSync(notice)
  mkdirSync(notice)
  assert.equal(detect(exe, 'linux', {}).kind, 'none')
})

test('an AppImage must contain this program', t => {
  const make = folder(t), image = make('Jetto.AppImage'), mount = dirname(make('mount/AppRun'))
  const exe = make('mount/usr/lib/jetto/jetto'), env = { APPIMAGE: image, APPDIR: mount }
  assert.deepEqual(detect(exe, 'linux', env), { kind: 'appimage', target: image })
  assert.equal(detect(exe, 'linux', env, () => false).kind, 'package')
  assert.equal(detect(exe, 'linux', { ...env, APPIMAGE: 'Jetto.AppImage' }).kind, 'none')
  assert.equal(detect(make('mount2/jetto'), 'linux', env).kind, 'none')
})

test('dpkg must list this exact executable for jetto', t => {
  const make = folder(t), exe = make('jetto'), info = dirname(exe)
  assert.ok(!owned(exe, info))
  make('jetto.list', exe + '-engine\n/usr/bin/jetto\n')
  make('other.list', exe + '\n')
  assert.ok(!owned(exe, info))
  for (const name of ['jetto.list', 'jetto:amd64.list']) {
    const list = make(name, '/.\n' + exe + '\njetto\n')
    assert.ok(owned(exe, info))
    assert.ok(!owned('jetto', info))
    rmSync(list)
  }
  assert.ok(!onlyRootWrites(exe))
  assert.ok(!onlyRootWrites('jetto'))
  assert.ok(!onlyRootWrites(join(info, 'gone')))
})

test('only system tools can install a deb', () => {
  assert.deepEqual(tools(() => true), { pkexec: '/usr/bin/pkexec', apt: '/usr/bin/apt-get' })
  assert.deepEqual(tools(path => path.startsWith('/bin/')), { pkexec: '/bin/pkexec', apt: '/bin/apt-get' })
  for (const missing of ['pkexec', 'apt-get']) assert.equal(tools(path => !path.endsWith(missing)), undefined)
})
