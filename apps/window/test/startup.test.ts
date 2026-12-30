import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { launchAgent, stays } from '../src/mac-startup.ts'
import { answer } from '../src/process.ts'
import { choice, startup } from '../src/startup.ts'
import { refused, registered, runKey } from '../src/windows-startup.ts'

function folder(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'jetto-sign-in-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

test('either test override uses startup.txt, off until chosen, following a move and leaving nothing behind', async t => {
  const dir = folder(t), apps = join(dir, 'my apps'), file = join(dir, 'startup.txt')
  mkdirSync(apps)
  for (const env of [{ JETTO_DATA: dir }, { JETTO_POS: '-6000,60' }, { JETTO_POS: '' }, { JETTO_DATA: '' }]) {
    const first = join(apps, 'jetto.exe'), next = join(dir, 'other.exe')
    const here = startup(dir, env, first), there = startup(dir, env, next)
    writeFileSync(first, '')
    here.follow()
    assert.equal(await here.on(), false)
    await here.set(true)
    assert.equal(await here.on(), true)
    assert.equal(readFileSync(file, 'utf8'), `"${first}" --tray`)
    there.follow()
    assert.equal(readFileSync(file, 'utf8'), `"${first}" --tray`)
    rmSync(first)
    there.follow()
    assert.equal(readFileSync(file, 'utf8'), `"${next}" --tray`)
    await there.set(false)
    await there.set(false)
    assert.equal(await there.on(), false)
    assert.deepEqual(readdirSync(dir), ['my apps'])
  }
})

test('Windows reads the exported Run value with its original letters, backslashes and quotes', () => {
  const key = 'HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Run'
  const file = (values: string) => Buffer.from('\uFEFFWindows Registry Editor Version 5.00\r\n\r\n[' + key + ']\r\n' +
    values + '\r\n\r\n[' + key + '\\Child]\r\n"Jetto"="Someone else"\r\n', 'utf16le')
  const exe = 'C:\\软件 路é\\jetto.exe'
  const run = (line: string) => registered(file('"Jetto"=' + JSON.stringify(line)))
  assert.equal(registered(file(`"Other"="Elsewhere"
"Jetto"="\\"C:\\\\软件 路é\\\\jetto.exe\\" --tray"`)), exe)
  assert.equal(run(`"${exe}" --tray`), exe)
  assert.equal(registered(file('"Other"="A different program"')), undefined)
  for (const line of [exe, `"${exe}" --other`, '"C:\\Other.exe" --tray', '"jetto.exe" --tray', '"C:\\a"b\\jetto.exe" --tray']) {
    assert.equal(run(line), null)
  }
  assert.equal(registered(file('"Jetto"=hex(2):00,00')), null)
})

// The real reg.exe can't be made to fail, so a script takes its place where one can run under that name.
test('an unreadable Run key is left alone, a missing one is made, and no export stays behind', { skip: process.platform === 'win32' }, async t => {
  const dir = folder(t), log = join(dir, 'log'), temporary = join(dir, 'tmp'), reg = join(dir, 'System32/reg.exe')
  mkdirSync(join(dir, 'System32'))
  mkdirSync(temporary)
  const before = { SystemRoot: process.env.SystemRoot, TMPDIR: process.env.TMPDIR }
  Object.assign(process.env, { SystemRoot: dir, TMPDIR: temporary })
  t.after(() => {
    for (const [name, value] of Object.entries(before)) {
      if (value === undefined) delete process.env[name]
      else process.env[name] = value
    }
  })
  function fails(query: number | 'late', partly: boolean) {
    writeFileSync(log, '')
    writeFileSync(reg, `#!/bin/sh
printf '%s\\n' "$1 $2" >> '${log}'
case "$1" in
  export) ${partly ? 'printf half > "$3";' : ''} exit 1 ;;
  query) ${query === 'late' ? 'kill -9 $$' : 'exit ' + query} ;;
esac
echo done
`, { mode: 0o755 })
  }
  const login = runKey('C:\\jetto.exe'), changes = () => readFileSync(log, 'utf8').split('\n').filter(line => /^(add|delete)/.test(line))
  // Windows stops a program without an exit code when it takes too long.
  for (const [query, partly] of [[0, false], [0, true], ['late', false]] as const) {
    fails(query, partly)
    await assert.rejects(login.set(true))
    await assert.rejects(login.set(false))
    login.follow()
    if (query === 'late') {
      assert.throws(() => login.uninstall())
      await assert.rejects(login.on())
    } else {
      login.uninstall()
      assert.equal(await login.on(), false)
    }
    assert.deepEqual(changes(), [])
  }
  fails(1, false)
  await login.set(true)
  const key = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\'
  assert.deepEqual(changes(), ['add ' + key + 'Run', 'delete ' + key + 'Explorer\\StartupApproved\\Run'])
  assert.deepEqual(readdirSync(temporary), [])
})

test('Windows honours a refusal in Task Manager', () => {
  assert.equal(refused(''), false)
  for (const [n, off] of [['02', false], ['03', true], ['0b', true], ['0C', false]] as const) {
    assert.equal(refused('    Jetto    REG_BINARY    ' + n + '0000000000000000000000'), off)
  }
})

const mac = '/Applications/Jetto & <co>.app/Contents/MacOS/jetto'
const plist = (home: string) => join(home, 'Library/LaunchAgents/dev.jetto.desktop.plist')

test('a Mac writes a launch agent only after a yes, and takes it away after a no', async t => {
  const home = folder(t), file = plist(home), entry = launchAgent(home), login = choice(entry, mac)
  assert.equal(login.on(), false)
  login.set(false)
  assert.ok(!existsSync(join(home, 'Library')))
  login.set(true)
  assert.ok(login.on())
  assert.equal(entry.read(), `"${mac}" --tray`)
  const text = readFileSync(file, 'utf8')
  assert.ok(text.includes('<string>/Applications/Jetto &amp; &lt;co&gt;.app/Contents/MacOS/jetto</string>'))
  assert.ok(text.includes('<key>AbandonProcessGroup</key>\n\t<true/>'))
  if (process.platform === 'darwin') {
    assert.match(await answer('/usr/bin/plutil', ['-lint', file]), /: OK$/)
    assert.equal(await answer('/usr/bin/plutil', ['-extract', 'ProgramArguments.0', 'raw', '-o', '-', file]), mac)
  }
  login.set(false)
  assert.ok(!existsSync(file) && !login.on())
})

test('a Mac follows a program that moved, leaving one that is still there alone', { skip: process.platform === 'win32' }, t => {
  const home = folder(t), first = join(home, 'first'), entry = launchAgent(home)
  writeFileSync(first, '')
  choice(entry, first).set(true)
  const other = choice(entry, mac)
  other.follow()
  assert.equal(entry.read(), `"${first}" --tray`)
  rmSync(first)
  other.follow()
  assert.equal(entry.read(), `"${mac}" --tray`)
})

test('a launch agent with different contents stays untouched', t => {
  const home = folder(t), file = plist(home), login = choice(launchAgent(home), mac)
  mkdirSync(join(home, 'Library/LaunchAgents'), { recursive: true })
  writeFileSync(file, 'mine')
  assert.equal(login.on(), false)
  assert.throws(() => login.set(true))
  login.set(false)
  login.uninstall()
  assert.equal(readFileSync(file, 'utf8'), 'mine')
})

test('a temporary Mac copy cannot start at sign-in and launchd gets one absolute program', t => {
  assert.ok(stays(mac))
  assert.ok(!stays('/Volumes/Jetto/Jetto.app/Contents/MacOS/jetto'))
  assert.ok(!stays('/private/var/folders/x/T/AppTranslocation/1/d/Jetto.app/Contents/MacOS/jetto'))
  const entry = launchAgent(folder(t))
  for (const bad of ['jetto" --tray', '"rel/jetto" --tray', '"/a\nb" --tray', '"/a"']) assert.throws(() => entry.keep(bad))
  const unsupported = choice(undefined, mac)
  assert.equal(unsupported.on(), null)
  assert.throws(() => unsupported.set(true))
})
