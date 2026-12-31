// This build has no driver or debugging port. Start it alongside the test window with data and a home of its own.
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { engineLives } from '../../../apps/window/src/locks.ts'
import { LIST, platform, RELEASES } from '../../../apps/window/src/source.ts'
import { assert, exe, sleep, windows } from './lib.mjs'
import { installed, next, signer } from './test-release.mjs'

// Neither window should contact a release server, even if the test takes a long time.
function prepare(data) {
  const folder = join(data, 'update')
  mkdirSync(folder, { mode: 0o700, recursive: true })
  if (RELEASES) writeFileSync(join(folder, 'state.json'), JSON.stringify({ off: true }))
  return folder
}

export function builtIn({ top, data }) {
  prepare(data)
  return { JETTO_TEST_PROGRAM: installed(top), JETTO_UPDATES: '' }
}

export async function ordinary(t) {
  const folder = resolve(process.argv[2], '../window')
  const home = join(t.top, 'ordinary'), data = join(home, 'data')
  const bin = windows ? join(home, 'Jetto') : process.platform === 'darwin' ? join(folder, 'Jetto.app/Contents/MacOS') : folder
  const update = prepare(data), owner = signer(home, 'override')
  const env = {
    ...process.env, HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: join(home, 'config'), XDG_CACHE_HOME: join(home, 'cache'),
    GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(home, 'none'), JETTO_DATA: data, JETTO_POS: '-6000,60',
    ...(windows && { LOCALAPPDATA: join(home, 'local') }),
    JETTO_UPDATES: `${t.w.at}/ ${owner.key} 50`,
  }
  // The built-in key must reject an offer signed by the key in JETTO_UPDATES.
  const part = join(update, 'coming.part'), ready = join(update, 'ready.txt')
  writeFileSync(part, 'unfinished')
  if (RELEASES) {
    const signed = owner.release(next)
    // On Linux the ordinary copy below has the marks of an AppImage.
    cpSync(join(signed, platform('appimage') + LIST), ready)
    const { file } = JSON.parse(readFileSync(ready, 'utf8').split('\n')[1])
    cpSync(join(signed, file), join(update, file))
  }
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
    if (RELEASES) assert.deepEqual(readdirSync(update), ['state.json'], 'the test key is refused')
    else assert.equal(readFileSync(part, 'utf8'), 'unfinished')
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
