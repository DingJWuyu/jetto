// The user's choice belongs to the system. With either test override it lives in the test folder instead.
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { desktop, mac } from '../window/desktop.mjs'
import { withPanel } from './tray.mjs'
import { assert, exe, fact, hosted, str, windows } from './lib.mjs'

const label = windows ? 'Start Jetto with Windows' : 'Start Jetto when you sign in'
const toggle = `.set-general [role=switch][aria-label="${label}"]`
const checked = (t, on) => t.until(`document.querySelector(${str(toggle)})?.ariaChecked === "${on}"`, label + ' is ' + on)

async function settings(t, on) {
  await t.until('!!document.querySelector(".start textarea")', 'the first message box')
  await t.key(',', { ctrl: true })
  await t.click('button.nav', 'General')
  await t.until('!!document.querySelector(".set-general")', 'General in Settings')
  if (process.env.E2E_INSTALLED === '1') {
    await t.until('!!document.querySelector(".set-version [role=status]")', 'the update status in Settings')
    assert.doesNotMatch(await t.run('document.querySelector(".set-version [role=status]").innerText'), /wasn[’']t installed/)
  }
  assert.equal(await t.run('window.jetto.call("startup")'), on)
  await checked(t, on)
}

async function change(t, on) {
  await t.click(toggle)
  await checked(t, on)
  await t.run(async selector => {
    await Promise.allSettled(document.querySelector(selector).getAnimations({ subtree: true }).map(a => a.finished))
  }, toggle)
  assert.equal(await t.run('window.jetto.call("startup")'), on)
}

async function choice(t) {
  const file = join(t.data, 'startup.txt')
  await settings(t, false)
  assert.ok(!existsSync(file))
  for (const args of [null, {}, { on: 'false' }, { on: 1 }]) {
    assert.ok(await t.run(arg => window.jetto.call('set_startup', arg).then(() => false, () => true), args))
  }
  assert.ok(!existsSync(file))
  await change(t, true)
  const line = `"${join(t.w.bin, 'jetto' + exe)}" --tray`
  assert.equal(readFileSync(file, 'utf8'), line)
  await t.w.again({ close: true })
  await settings(t, true)
  await change(t, false)
  assert.ok(!existsSync(file))

  // A clean-up must work before the profile lock, even while this window runs.
  await change(t, true)
  assert.equal(t.w.tryStart(t.data, ['--uninstall']), 0)
  assert.ok(!existsSync(file))
  assert.equal(await t.run('window.jetto.call("startup")'), false)
  await t.click('button.nav', 'Appearance')
  await t.click('button.nav', 'General')
  await checked(t, false)
  const other = join(t.top, 'another')
  mkdirSync(other, { mode: 0o700 })
  writeFileSync(join(other, 'startup.txt'), line)
  assert.equal(t.w.tryStart(other, ['--uninstall']), 0)
  assert.deepEqual(readdirSync(other), [], 'no Chromium profile, window or engine was started')
}

// Only the hosted runner has a disposable Run key. Query just our value, even there.
const base = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\'
const run = base + 'Run', approved = base + 'Explorer\\StartupApproved\\Run'
function reg(...args) {
  assert.ok(hosted && windows)
  const result = spawnSync(join(process.env.SystemRoot, 'System32/reg.exe'), args, { windowsHide: true, encoding: 'utf8' })
  if (args[0] === 'query' && result.status === 1) return null
  assert.equal(result.status, 0, 'reg.exe ' + args[0])
  return result.stdout.trim()
}
const query = key => reg('query', key, '/v', 'Jetto')
const entry = t => join(t.top, 'home', mac ? 'Library/LaunchAgents/dev.jetto.desktop.plist' : 'config/autostart/dev.jetto.desktop')
const present = t => windows ? query(run) !== null : existsSync(entry(t))

function command(t) {
  if (mac) {
    const file = entry(t)
    assert.match(desktop('/usr/bin/plutil', '-lint', file), /: OK$/)
    const plist = JSON.parse(desktop('/usr/bin/plutil', '-convert', 'json', '-o', '-', file))
    assert.equal(plist.Label, 'dev.jetto.desktop')
    assert.ok(plist.RunAtLoad && plist.AbandonProcessGroup)
    return plist.ProgramArguments
  }
  let line
  if (windows) line = /\sREG_SZ\s+(.+)/.exec(query(run))?.[1]
  else {
    desktop('desktop-file-validate', entry(t))
    line = /^Exec=(.+)$/m.exec(readFileSync(entry(t), 'utf8'))?.[1]
  }
  const parts = /^"([^"]+)" (\S+)$/.exec(line)
  assert.ok(parts, 'one quoted program and one switch')
  return parts.slice(1)
}

async function real(t) {
  assert.ok(hosted)
  const expected = [join(t.w.bin, 'jetto' + exe), '--tray']
  assert.equal(await t.run('window.jetto.call("data_folder")'), t.data)
  await settings(t, false)
  assert.ok(!present(t))
  await change(t, true)
  assert.deepEqual(command(t), expected)
  assert.ok(!existsSync(join(t.data, 'startup.txt')))
  await t.shot('Start at sign-in')
  if (windows) {
    // Windows leaves the command where it was when the user turns it off in Task Manager.
    reg('add', approved, '/v', 'Jetto', '/t', 'REG_BINARY', '/d', '030000000000000000000000', '/f')
    assert.equal(await t.run('window.jetto.call("startup")'), false)
    await t.click('button.nav', 'Appearance')
    await t.click('button.nav', 'General')
    await checked(t, false)
    await change(t, true)
    assert.equal(query(approved), null)
  }
  await change(t, false)
  assert.ok(!present(t))
  await change(t, true)
  const [file, ...args] = command(t)
  assert.deepEqual([file, ...args], expected)
  async function launch(registered) {
    const at = t.w.outside().length
    await t.w.again({ close: true, file, args })
    if (registered) await registered()
    const log = () => t.w.outside().slice(at)
    await t.wait(() => log().includes('Quiet start.') && log().includes('Tray on '), 'the command started Jetto in the tray')
    assert.ok(!log().includes('Window shown.'))
    assert.equal(await t.run('window.jetto.call("startup")'), true)
    assert.equal(t.w.tryStart(t.data, ['--uninstall']), 0)
    assert.ok(!present(t))
    assert.equal(await t.run('window.jetto.call("startup")'), false)
    assert.ok(!log().includes('Window shown.'), 'uninstall left the hidden window alone')
    assert.equal(t.w.tryStart(), 0)
    await t.wait(() => log().includes('Window shown.'), 'the next start reopened the window')
  }
  if (process.platform === 'linux') await withPanel(t, launch)
  else await launch()

  const other = 'A different program'
  if (windows) reg('add', run, '/v', 'Jetto', '/t', 'REG_SZ', '/d', other, '/f')
  else writeFileSync(entry(t), other, { flag: 'wx' })
  try {
    assert.equal(await t.run('window.jetto.call("startup")'), false)
    assert.ok(await t.run(() => window.jetto.call('set_startup', { on: true }).then(() => false, () => true)))
    assert.equal(t.w.tryStart(t.data, ['--uninstall']), 0)
    if (windows) assert.equal(/\sREG_SZ\s+(.+)/.exec(query(run))?.[1], other)
    else assert.equal(readFileSync(entry(t), 'utf8'), other)
  } finally {
    if (windows) reg('delete', run, '/v', 'Jetto', '/f')
  }
  const tool = windows ? 'reg query' : mac ? 'plutil' : 'desktop-file-validate'
  fact(tool + ' checked the entry. Its command opened Jetto quietly. Uninstall removed it and left a different entry alone.')
}

async function moved(t) {
  assert.ok(hosted && windows && !present(t))
  // Read back the native value independently, even on a runner whose console cannot print the path.
  const line = () => JSON.parse(desktop('python', '-I', '-c', `
import json, winreg
with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r'Software\\Microsoft\\Windows\\CurrentVersion\\Run') as key:
    print(json.dumps(winreg.QueryValueEx(key, 'Jetto')[0]))`))
  const here = t.w.bin, old = join(t.top, '软件 路é'), next = join(t.top, '搬家 路é')
  cpSync(here, old, { recursive: true })
  await t.w.swap(old)
  await settings(t, false)
  await change(t, true)
  assert.equal(line(), `"${join(old, 'jetto.exe')}" --tray`)
  await t.w.swap(here)
  assert.equal(await t.run('window.jetto.call("startup")'), true)
  assert.equal(line(), `"${join(old, 'jetto.exe')}" --tray`, 'the other copy is still there')
  // Windows can hold the folder of a program for a moment after its last process ended.
  await t.wait(() => { try { renameSync(old, next); return true } catch (e) { if (e.code !== 'EPERM' && e.code !== 'EBUSY') throw e } }, 'Windows let go of the old copy')
  await t.w.swap(next)
  assert.equal(await t.run('window.jetto.call("startup")'), true)
  assert.equal(line(), `"${join(next, 'jetto.exe')}" --tray`, 'the entry follows the moved copy')
  assert.equal(t.w.tryStart(t.data, ['--uninstall']), 0)
  assert.ok(!present(t))
  assert.ok(!readdirSync(tmpdir()).some(name => name.startsWith('jetto-run-')), 'the Run export is gone')
}

const login = { env: { JETTO_TEST_LOGIN: '1', JETTO_POS: undefined } }
export default [
  ['The sign-in switch starts off, remembers the choice and removes the entry', choice],
  ['The system sign-in command starts Jetto quietly and uninstall leaves other entries alone', real, login],
  ...windows ? [['Windows keeps a copy at a Unicode path and follows it only after a move', moved, login]] : [],
]
