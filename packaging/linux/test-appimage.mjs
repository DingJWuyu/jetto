// Drive the actual AppImage. Its runtime must keep the engine's files mounted after Quit.
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { engineLives } from '../../apps/window/src/locks.ts'
import { helpers } from '../../ui/test/e2e/lib.mjs'
import { cdp, gone } from '../../ui/test/window/kit.mjs'

const image = resolve(process.argv[2]), top = mkdtempSync(join(tmpdir(), 'jetto-image-'))
const data = join(top, 'data'), log = join(top, 'window.log'), gate = join(data, 'wait-for-desk')
mkdirSync(data, { mode: 0o700 })
const env = {
  ...process.env, HOME: top, XDG_CONFIG_HOME: join(top, 'config'), XDG_CACHE_HOME: join(top, 'cache'),
  JETTO_DATA: data, JETTO_POS: '20,40', JETTO_TEST_LOG: log, JETTO_TEST_ASK: '1', JETTO_FAKE_COMMAND_GATE: '1',
}
const child = spawn(image, ['--fake'], { env, stdio: 'inherit' })
const trace = () => existsSync(log) ? readFileSync(log, 'utf8') : ''
const command = word => appendFileSync(log + '.commands', word + '\n')
const w = { top, data }
const t = helpers(w)
let engine, window
try {
  await t.wait(() => {
    assert.equal(child.exitCode ?? child.signalCode, null, 'the AppImage ended before opening')
    return trace().includes('Window shown.')
  }, 'the AppImage window', 40_000)
  const pid = Number(/Started engine (\d+)\./.exec(trace())?.[1])
  assert(pid && engineLives(data))
  engine = readlinkSync(`/proc/${pid}/exe`)
  const bin = dirname(engine), mount = resolve(bin, '../../..')
  assert.equal(engine, join(mount, 'usr/lib/jetto/jetto-engine'))
  const mounted = () => readFileSync('/proc/self/mountinfo', 'utf8').split('\n').some(row => row.split(' ')[4] === mount)
  assert(mounted(), 'the AppImage needs a real mount')
  window = Number(/^PPid:\s+(\d+)/m.exec(readFileSync(`/proc/${pid}/status`, 'utf8'))?.[1])
  assert.equal(readlinkSync(`/proc/${window}/exe`), join(bin, 'jetto'))

  // The open flows kill and restart the window while keeping its engine. Use this mount for all of them.
  execFileSync(process.execPath, ['ui/test/e2e/run.mjs', bin, '--electron', '--only', 'open'], {
    env: { ...process.env, APPIMAGE: image, APPDIR: mount }, stdio: 'inherit',
  })

  const port = Number(readFileSync(join(data, 'webview/chromium/DevToolsActivePort'), 'utf8').split('\n')[0])
  w.main = await cdp(port, page => page.url === 'jetto://app/')
  await t.run('window.jetto.call("set_startup", { on: true })')
  assert.equal(readFileSync(join(data, 'startup.txt'), 'utf8'), `"${image}" --tray`)
  await t.run('window.jetto.call("set_startup", { on: false })')
  writeFileSync(gate, '')
  await t.say('first: echo apple\nsay: All done.')
  await t.wait(() => t.events().some(e => e.type === 'turn.started'), 'a working agent')
  command('quit')
  await t.wait(() => trace().includes('quit blocked by active work'), 'the question before quitting')
  command('yes')
  await t.wait(() => !existsSync(`/proc/${window}/exe`), 'the window to end')
  // Give a launcher that simply exits with the window time to drop its mount.
  await wait(1000)
  assert.equal(child.exitCode ?? child.signalCode, null)
  assert(mounted() && engineLives(data))
  assert.equal(readlinkSync(`/proc/${pid}/exe`), engine)
  assert(!t.events().some(e => e.type === 'turn.done'))
  rmSync(gate)
  await t.wait(() => t.events().some(e => e.type === 'turn.done'), 'the agent to finish without the window')
  execFileSync(engine, ['--stop'], { env, timeout: 25_000 })
  await t.wait(() => child.exitCode === 0 && !mounted(), 'the launcher to end and the mount to go away', 30_000)
  assert(!engineLives(data))
  console.log('The AppImage kept the mount for the working engine after Quit and released it after the engine stopped.')
} finally {
  w.main?.close()
  rmSync(gate, { force: true })
  if (child.exitCode === null && !child.signalCode) {
    if (window && existsSync(`/proc/${window}/exe`)) process.kill(window)
    if (engine && existsSync(engine) && engineLives(data)) execFileSync(engine, ['--stop'], { env, timeout: 25_000 })
    child.kill()
  }
  await gone(top)
}
