// This build has no driver or debugging port. Start it alongside the test window with data and a home of its own.
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { engineLives } from '../../../apps/window/src/locks.ts'
import { assert, exe, sleep, windows } from './lib.mjs'
import { address } from './test-release.mjs'

export async function ordinary(t) {
  const folder = resolve(process.argv[2], '../window')
  const home = join(t.top, 'ordinary'), data = join(home, 'data')
  const bin = windows ? join(home, 'Jetto') : process.platform === 'darwin' ? join(folder, 'Jetto.app/Contents/MacOS') : folder
  const env = {
    ...process.env, HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: join(home, 'config'), XDG_CACHE_HOME: join(home, 'cache'),
    GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(home, 'none'), JETTO_DATA: data, JETTO_POS: '-6000,60',
    JETTO_UPDATES: address(t.w.at, 50),
  }
  mkdirSync(join(data, 'update'), { mode: 0o700, recursive: true })
  // A live updater would clear this unfinished download on startup, even before asking the engine.
  const part = join(data, 'update/coming.part')
  writeFileSync(part, 'unfinished')
  if (windows) {
    cpSync(folder, bin, { recursive: true })
    writeFileSync(join(bin, 'uninstall.exe'), '')
  } else if (process.platform === 'linux') {
    env.APPIMAGE = join(home, 'Jetto.AppImage')
    env.APPDIR = bin
    writeFileSync(env.APPIMAGE, '')
  }
  const program = join(bin, 'jetto' + exe)
  assert.ok(existsSync(program), 'Pack the ordinary window alongside window-test first.')
  const child = spawn(program, ['--fake'], { env, windowsHide: true, stdio: 'ignore' })
  const exit = once(child, 'exit')
  try {
    const profile = join(data, 'webview/chromium')
    await t.wait(() => {
      assert.equal(child.exitCode ?? child.signalCode, null, 'the ordinary window stays open')
      return existsSync(join(profile, 'Local Storage/leveldb/CURRENT')) && engineLives(data)
    }, 'the ordinary window and engine')
    await sleep(500)
    assert.equal(child.exitCode ?? child.signalCode, null)
    assert.equal(existsSync(join(profile, 'DevToolsActivePort')), false)
    assert.equal(readFileSync(part, 'utf8'), 'unfinished')
    assert.deepEqual(t.w.heard, [])
  } finally {
    child.kill('SIGKILL')
    await exit
    if (engineLives(data)) {
      const result = spawnSync(join(bin, 'jetto-engine' + exe), ['--stop'], { env, windowsHide: true, stdio: 'ignore', timeout: 25_000 })
      assert.equal(result.status, 0, 'stop the second engine')
    }
  }
}
