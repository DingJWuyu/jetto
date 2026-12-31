// Run only with the two disposable --runonce installers made in pack-for-test.sh.
import assert from 'node:assert/strict'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { appendFileSync, closeSync, constants, existsSync, lstatSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { helpers } from '../ui/test/e2e/lib.mjs'
import { cdp, gone, hosted, sleep } from '../ui/test/window/kit.mjs'
import { digest } from './release-file.mjs'
import { options, windowsCopies } from './windows-update.mjs'

assert.ok(hosted && process.platform === 'win32', 'This test changes RunOnce on a disposable Windows runner.')
const temp = process.env.RUNNER_TEMP
const work = mkdtempSync(join(temp, 'Jetto repair ')), target = join(work, 'Jetto & test')
const program = join(target, 'jetto.exe'), stage = join(target, '.jetto-new')
const top = join(temp, 'jetto-trial'), data = join(top, 'Jetto'), update = join(data, 'update')
const log = join(top, 'test.log'), mend = join(update, 'mend.exe'), pause = join(update, 'paused')
const trace = () => existsSync(log) ? readFileSync(log, 'utf8') : ''
const installer = folder => resolve(folder, readdirSync(folder).find(name => name.endsWith('-setup.exe')))
const first = installer(process.argv[2]), next = installer(process.argv[3])
const env = {
  ...process.env, USERPROFILE: top, HOME: top, APPDATA: top, LOCALAPPDATA: top, GIT_CONFIG_NOSYSTEM: '1',
  // Enable the updater's startup cleanup. Checks are off in state.json.
  JETTO_UPDATES: 'http://127.0.0.1:1/ unused',
  GIT_CONFIG_GLOBAL: join(top, 'none'), JETTO_POS: '20,40', JETTO_DATA: data, JETTO_TEST_LOG: log,
}
const registry = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\RunOnce'
const command = '"' + mend + '" /S /UPDATE /MEND /D=' + target
function runOnce() {
  const out = spawnSync('reg.exe', ['query', registry, '/v', '!Jetto', '/reg:64'], { windowsHide: true, encoding: 'utf8' })
  if (out.status === 1) return
  assert.equal(out.status, 0)
  const line = /^\s*!Jetto\s+REG_SZ\s+(.+)$/m.exec(out.stdout)?.[1]
  assert.equal(line, command)
  return line
}
function inventory(folder) {
  return readdirSync(folder, { recursive: true }).sort().map(name => {
    const path = join(folder, name), info = lstatSync(path)
    return [name, info.mode, info.isDirectory() ? null : digest(path).sha256]
  })
}

async function wait(test, what) {
  for (const end = Date.now() + 120_000; !test(); await sleep(60)) {
    if (Date.now() > end) throw Error('Waited too long for ' + what + '. ' + trace())
  }
}
function live(id) {
  try { process.kill(id, 0); return true } catch { return false }
}
function report(line) {
  console.log('ok ' + line)
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, '- ' + line + '\n')
}

// Read the real command back. NSIS consumes the rest of the line after /D=, including spaces and ampersands.
function signIn(line) {
  const [, file, switches, folder] = /^"([^"]+)" (.+) \/D=(.+)$/.exec(line)
  execFileSync(file, [...switches.split(' '), '/D=' + folder], { ...options(file), env, stdio: 'ignore' })
  assert.equal(runOnce(), undefined)
  assert.equal(trace(), '', 'RunOnce opened no window')
}

async function checkWindow({ start, quiet = false, click = false } = {}) {
  const opened = quiet ? 'Quiet start.' : 'Window shown.'
  const unexpected = quiet ? 'Window shown.' : 'Quiet start.'
  await wait(() => {
    const text = trace()
    if (start) assert.equal(start.exitCode, null, text)
    assert.ok((text.match(/^Started setup /gm) ?? []).length <= 1, 'a single start asked for repair twice')
    assert.ok(!text.includes(unexpected), text)
    return text.includes(opened) && text.includes('Started engine ')
  }, 'one window')
  const line = trace(), pid = Number(/^Started window (\d+)\./m.exec(line)?.[1])
  assert.ok(pid > 1 && live(pid))
  if (click) {
    startAgain()
    assert.equal(trace().match(/^Started setup /gm)?.length, 1, 'a second click started setup again')
    await wait(() => trace().includes('Window shown.'), 'the existing tray window to come forward')
    assert.ok(live(pid))
  }
  appendFileSync(log + '.commands', 'quit\n')
  await wait(() => !live(pid), 'the window to quit')
  const end = trace()
  if (click) assert.equal(end.split('Window shown.').length, 2, end)
  else assert.ok(!end.includes(unexpected), end)
  for (const prefix of ['Started window ', 'Started engine ', opened]) assert.equal(end.split(prefix).length, 2, end)
}

const startArgs = quiet => quiet ? ['--fake', '--tray'] : ['--fake']

function startAgain(environment = env, quiet = false) {
  const start = spawnSync(program, startArgs(quiet), { env: environment, windowsHide: true, stdio: 'ignore', timeout: 20_000 })
  assert.equal(start.status, 0, trace())
}

function button(child, name, waitOnly = false) {
  return execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-File', join(import.meta.dirname, 'setup-page.ps1'),
    String(child.pid), name, ...waitOnly ? ['-WaitOnly'] : []], { windowsHide: true, encoding: 'utf8', timeout: 60_000 })
}

async function manualUpdate(problem) {
  const child = spawn(next, ['/D=' + target], {
    ...options(next), windowsHide: false, env: { ...env, JETTO_TEST_PAUSE_AFTER: 'before' }, stdio: 'ignore',
  })
  const end = once(child, 'exit')
  try {
    button(child, 'Next|Install')
    if (problem) {
      assert.match(button(child, 'OK'), problem)
      assert.equal((await end)[0], 3)
      return
    }
    await wait(() => {
      assert.equal(child.exitCode, null)
      return existsSync(pause)
    }, 'the manual update')
    startAgain()
    assert.ok(existsSync(join(update, 'open')))
    unlinkSync(pause)
    button(child, 'Finish', true)
    assert.ok(!existsSync(join(update, 'working.lock')), 'the last setup page still holds the lock')
    await checkWindow()
    assert.equal(child.exitCode, null)
    writeFileSync(log, '')
    button(child, 'Finish')
    assert.equal((await end)[0], 0)
    await checkWindow()
  } finally {
    if (child.exitCode === null && !child.signalCode) child.kill()
  }
}

async function startAndRepair({ environment = env, quiet = false, click = false } = {}) {
  writeFileSync(log, '')
  const child = spawn(program, startArgs(quiet), { env: environment, stdio: 'ignore', windowsHide: true })
  assert.equal((await once(child, 'exit'))[0], 0, trace())
  assert.match(trace(), /Started setup /)
  await checkWindow({ quiet, click })
}

// Quit only the window. A pending cleanup must not keep the user from answering the same agent.
async function returnToQuestion() {
  const command = word => appendFileSync(log + '.commands', word + '\n')
  const w = { data: join(top, 'agent profile'), top }, t = helpers(w)
  const environment = { ...env, JETTO_DATA: w.data, JETTO_TEST_ASK: '1', JETTO_FAKE_SPEED: '20' }
  async function connect() {
    const port = +readFileSync(join(w.data, 'webview/chromium/DevToolsActivePort'), 'utf8').split('\n')[0]
    w.main = await cdp(port, page => page.url === 'jetto://app/')
    await w.main.send('Emulation.setFocusEmulationEnabled', { enabled: true })
  }
  writeFileSync(log, '')
  startAgain(environment)
  await wait(() => trace().includes('Window shown.') && trace().includes('Started engine '), 'cleanup to open Jetto')
  const pid = +/^Started window (\d+)/m.exec(trace())[1], engine = +/^Started engine (\d+)/m.exec(trace())[1]
  await connect()
  await t.say('A question please')
  const q = await t.wait(() => t.events().find(e => e.type === 'question.asked'), 'the agent to ask')
  command('quit')
  await wait(() => trace().includes('Quit the window'), 'the choice to leave the agent working')
  command('yes')
  await wait(() => !live(pid), 'only the window to quit')
  assert.ok(live(engine))
  w.main.close()
  const again = spawn(program, ['--fake'], { env: environment, windowsHide: true, stdio: 'ignore' })
  const end = once(again, 'exit')
  try {
    await wait(() => {
      assert.equal(trace().match(/^Started setup /gm)?.length, 1, 'cleanup tried to stop the working engine')
      assert.equal(again.exitCode, null, trace())
      return trace().match(/^Window shown\./gm)?.length === 2
    }, 'the window to return to the working agent')
    await connect()
    await t.click('.nav.task')
    await t.until('!!document.querySelector("section.card")', 'the same question on screen')
    const { id, parts } = q.data.question
    await t.engine('task.answer', { task: q.task, question: id, given: parts.map(p => ({ answers: [p.answers[0].id], text: null })) })
    await t.wait(() => t.events().some(e => e.type === 'question.answered' && e.data.question === id), 'the answer')
    await t.calm()
    assert.ok(live(engine))
    assert.equal(trace().match(/^Started engine /gm)?.length, 1)
    command('quit')
    assert.equal((await end)[0], 0)
    await wait(() => !live(engine), 'the engine to quit')
  } finally {
    w.main.close()
    if (again.exitCode === null && !again.signalCode) again.kill()
  }
}

// A click can hand off to /MEND just before RunOnce takes the lock or finishes the repair.
function requestWindow(quiet = false) {
  const result = spawnSync(mend, ['/S', '/UPDATE', '/MEND', '/R', ...quiet ? ['/TRAY'] : [], '/D=' + target], {
    ...options(mend), env, stdio: 'ignore',
  })
  assert.equal(result.status, 0, 'a second repair must pass the start on')
  assert.ok(!existsSync(join(update, 'refused.txt')))
}

async function failedRestore(end, { rollback, dialog } = {}) {
  startAgain()
  assert.equal(trace().trim(), 'Waiting for the update.')
  assert.ok(existsSync(join(update, 'open')))
  const held = []
  try {
    // LICENSE.txt has moved. Block its return, and in an ordinary update also block the next replacement.
    for (const name of rollback ? ['LICENSE.txt', 'third-party.txt'] : ['LICENSE.txt']) {
      held.push(openSync(join(target, name), constants.O_RDWR | 0x10000000))
    }
    unlinkSync(pause)
    if (dialog) assert.match(button(dialog, 'OK'), /Keep both recovery folders/)
    assert.equal((await end)[0], 5)
    if (!dialog) assert.equal(readFileSync(join(update, 'refused.txt'), 'utf8'), 'files')
    assert.equal(existsSync(join(update, 'restore-failed')), !dialog, 'only silent setup needs a separate warning')
    assert.ok(!existsSync(join(update, 'open')))
    assert.doesNotMatch(trace(), /Started (engine|window)/)
  } finally { held.forEach(fd => closeSync(fd)) }
  writeFileSync(log, '')
  signIn(runOnce())
}

async function duringSignIn(how) {
  const quiet = how === 'tray-race', fail = how === 'failed'
  const first = spawn(mend, ['/S', '/UPDATE', '/MEND', '/D=' + target], {
    ...options(mend), env: { ...env, JETTO_TEST_PAUSE_AFTER: fail ? 'undo:jetto-engine.exe' : 'clean:old' }, stdio: 'ignore',
  })
  const end = once(first, 'exit')
  try {
    await wait(() => {
      assert.equal(first.exitCode, null)
      return existsSync(pause)
    }, 'RunOnce to hold the setup lock')
    if (fail) return await failedRestore(end)
    requestWindow(quiet)
    assert.ok(existsSync(join(update, quiet ? 'open-tray' : 'open')))
    assert.equal(trace(), '')
    unlinkSync(pause)
    assert.equal((await end)[0], 0)
    await checkWindow({ quiet })
  } finally {
    if (first.exitCode === null && !first.signalCode) first.kill()
  }
}

async function interrupted(point, how, want) {
  // Both the saved program and a running setup's lock belong to the installation, even with another profile.
  const profile = how === 'profile' || how === 'wait' ? join(top, 'other profile') : data
  const environment = { ...env, JETTO_DATA: profile }
  if (how === 'refused') environment.JETTO_TEST_FAIL_FLUSH = '1'
  if (profile !== data) {
    mkdirSync(join(profile, 'update'), { recursive: true })
    writeFileSync(join(profile, 'update/state.json'), JSON.stringify({ off: true }))
  }
  const manual = how === 'manual-rollback'
  const child = spawn(next, [...manual ? [] : ['/S', '/UPDATE'], '/D=' + target], {
    ...options(next), windowsHide: !manual, stdio: 'ignore', env: { ...environment, JETTO_TEST_PAUSE_AFTER: point },
  })
  const end = once(child, 'exit')
  try {
    if (manual) button(child, 'Next|Install')
    await wait(() => {
      assert.equal(child.exitCode, null, 'setup left before ' + point)
      return existsSync(pause)
    }, 'pause at ' + point)
    const line = runOnce()
    if (how === 'rollback' || manual) {
      assert.equal(line, command)
      await failedRestore(end, { rollback: true, dialog: manual ? child : undefined })
    } else if (how === 'refused') {
      const staged = join(stage, 'third-party.txt')
      const held = openSync(staged, constants.O_RDWR | 0x10000000)
      try {
        assert.throws(() => readFileSync(staged), { code: 'EBUSY' })
        unlinkSync(pause)
        assert.equal((await end)[0], 5)
        assert.equal(readFileSync(join(update, 'refused.txt'), 'utf8'), 'files')
        assert.equal(runOnce(), undefined)
        assert.ok(existsSync(staged) && existsSync(join(stage, 'installing')))
      } finally { closeSync(held) }
      signIn(command)
      assert.ok(existsSync(join(target, 'resources/retired.pak')), 'repair retired a file of the version that stayed')
    } else if (how === 'held') {
      // The last executable has moved. Keep a backup open while setup finishes and through two starts.
      const backup = join(target, '.jetto-old/LICENSE.txt')
      const held = openSync(backup, constants.O_RDWR | 0x10000000)
      try {
        assert.throws(() => readFileSync(backup), { code: 'EBUSY' })
        unlinkSync(pause)
        assert.equal((await end)[0], 0)
        assert.equal(runOnce(), undefined)
        for (const options of [{ quiet: true, click: true }, {}]) {
          assert.ok(existsSync(join(stage, 'installing')) && existsSync(mend))
          writeFileSync(join(update, 'obsolete'), 'old download')
          await startAndRepair(options)
          assert.ok(!existsSync(join(update, 'obsolete')))
          assert.ok(existsSync(backup) && existsSync(mend))
        }
        await returnToQuestion()
      } finally { closeSync(held) }
      await startAndRepair()
      assert.ok(!existsSync(join(target, '.jetto-old')) && !existsSync(stage))
    } else if (how.startsWith('wait')) {
      assert.equal(line, command)
      const requests = how === 'wait-both' ? [true, false, true] : [how === 'wait-tray']
      for (const quiet of requests) startAgain(environment, quiet)
      assert.equal(trace().match(/Waiting for the update\./g)?.length, requests.length)
      assert.doesNotMatch(trace(), /Started (engine|window)/)
      unlinkSync(pause)
      assert.equal((await end)[0], 0)
      await checkWindow({ quiet: how === 'wait-tray' })
    } else {
      execFileSync('taskkill.exe', ['/PID', String(child.pid), '/F'], { windowsHide: true, stdio: 'ignore' })
      await end
      unlinkSync(pause)
      assert.equal(runOnce(), line)
      if (how === 'race' || how === 'tray-race' || how === 'failed') {
        assert.equal(line, command)
        await duringSignIn(how)
      } else if (how === 'login' || how === 'missing') {
        assert.equal(line, command)
        if (how === 'missing') {
          // The installed file and its backup can be hard links. Remove only the installed name.
          unlinkSync(program)
          assert.equal(spawnSync(program, ['--version'], { windowsHide: true }).error?.code, 'ENOENT')
        }
        signIn(line)
        assert.deepEqual(inventory(target), want)
        // A repeated command after completion must neither install again nor open the app.
        signIn(line)
        if (point === 'jetto.exe') {
          requestWindow()
          await checkWindow()
        }
      } else {
        assert.equal(line, how === 'marked' ? command : undefined)
        await startAndRepair({ environment, quiet: how === 'tray' })
      }
    }
    if (profile !== data) {
      assert.ok(existsSync(join(profile, 'webview/chromium')))
      assert.ok(!existsSync(join(data, 'webview')))
    }
    assert.deepEqual(inventory(target), want, point)
    assert.equal(runOnce(), undefined)
    assert.equal(existsSync(join(update, 'working.lock')), false)
    assert.ok(!existsSync(join(update, 'open')) && !existsSync(join(update, 'open-tray')))
    assert.equal(readFileSync(join(data, 'keep'), 'utf8'), 'mine')
    report('At ' + point + ', ' + how + ' left a complete installation.')
  } finally {
    if (child.exitCode === null && !child.signalCode) child.kill()
    for (const [, id] of trace().matchAll(/^Started (?:window|engine|setup) (\d+)\./gm)) {
      if (live(+id)) process.kill(+id, 'SIGKILL')
    }
  }
}

assert.equal(runOnce(), undefined, 'leave any existing RunOnce entry alone')
assert.ok(!existsSync(top))
try {
  const { old, current, install } = await windowsCopies({ first, next, expected: join(work, 'expected'), work, target, inventory })
  await install()
  mkdirSync(update, { recursive: true })
  const refused = spawnSync(next, ['/S', '/UPDATE', '/D=' + target], {
    ...options(next), env: { ...env, JETTO_TEST_FAIL_FLUSH: '1', JETTO_TEST_CUT_AFTER: 'jetto-engine.exe' },
  })
  assert.equal(refused.status, 5, 'a failed RunOnce flush must stop setup before the first replacement')
  assert.equal(readFileSync(join(update, 'refused.txt'), 'utf8'), 'files')
  assert.equal(runOnce(), undefined)
  assert.deepEqual(inventory(target), old)
  report('A failed RunOnce flush refused the update and kept every old file.')
  await gone(top)

  await install()
  mkdirSync(update, { recursive: true })
  await manualUpdate()
  assert.deepEqual(inventory(target), current)
  report('A click during a manual update opened Jetto before Finish.')
  await gone(top)

  await install()
  mkdirSync(update, { recursive: true })
  const working = join(update, 'working.lock')
  const busy = openSync(working, constants.O_CREAT | constants.O_RDWR | 0x10000000)
  try { await manualUpdate(/Another Jetto setup is running/) }
  finally { closeSync(busy) }
  unlinkSync(working)
  mkdirSync(working)
  await manualUpdate(/Setup can't check whether Jetto is still working/)
  assert.deepEqual(inventory(target), old)
  report('A manual update explained both a running setup and an inaccessible lock.')
  await gone(top)

  for (const [point, how, want] of [
    ['unpacked', 'refused', old], ['LICENSE.txt', 'rollback', old], ['LICENSE.txt', 'manual-rollback', old],
    ['record', 'tray', old], ['before', 'tray-race', old],
    ['before', 'wait-tray', current], ['before', 'wait-both', current],
    ['jetto.exe', 'held', current], ['third-party.txt', 'failed', old],
    ['writing', 'profile', old], ['before', 'race', old], ['record', 'start', old], ['unpacked', 'start', old],
    ['backup:jetto.exe', 'start', old], ['before', 'marked', old], ['jetto-engine.exe', 'missing', old],
    ['uninstall.exe', 'login', old], ['resources\\app.asar', 'marked', old], ['jetto-files.txt', 'login', old],
    ['jetto.exe', 'login', current], ['retire:resources\\retired.pak', 'marked', current],
    ['clean:old', 'start', current], ['clean:record', 'start', current], ['before', 'wait', current],
  ]) {
    await install()
    mkdirSync(update, { recursive: true })
    writeFileSync(join(data, 'keep'), 'mine')
    writeFileSync(join(update, 'state.json'), JSON.stringify({ off: true }))
    await interrupted(point, how, want)
    await gone(top)
  }

  await install()
  mkdirSync(update, { recursive: true })
  const cut = spawnSync(next, ['/S', '/UPDATE', '/D=' + target], {
    ...options(next), env: { ...env, JETTO_TEST_CUT_AFTER: 'writing' },
  })
  assert.equal(cut.status, 88)
  assert.ok(existsSync(mend) && !existsSync(join(target, '.jetto-old')))
  const marker = join(stage, 'installing')
  writeFileSync(join(update, 'state.json'), JSON.stringify({ off: true }))
  writeFileSync(join(update, 'obsolete'), 'old download')
  const held = openSync(marker, constants.O_RDWR | 0x10000000)
  const start = spawn(program, ['--fake'], { env, stdio: 'ignore', windowsHide: true })
  const ended = once(start, 'exit')
  try {
    assert.throws(() => readFileSync(marker), { code: 'EBUSY' })
    await checkWindow({ start })
    assert.equal((await ended)[0], 0)
    assert.doesNotMatch(trace(), /Started setup /)
  } finally {
    closeSync(held)
    if (start.exitCode === null && !start.signalCode) start.kill()
  }
  assert.equal(readFileSync(marker, 'utf8'), 'Jetto setup')
  assert.ok(!existsSync(join(update, 'obsolete')))
  assert.ok(existsSync(mend), 'startup cleanup must keep the helper while the marker is locked')
  await startAndRepair()
  assert.deepEqual(inventory(target), old)
  report('With the marker locked and no backup, the first start kept the helper and the next finished recovery.')
  await gone(top)

  mkdirSync(update, { recursive: true })
  mkdirSync(stage)
  writeFileSync(marker, 'Jetto setup')
  const result = spawnSync(program, ['--fake'], { env, stdio: 'ignore', windowsHide: true, timeout: 20_000 })
  assert.equal(result.status, 1)
  assert.equal(trace().trim(), "Jetto couldn't finish restoring the previous version. Close any programs using its files and open Jetto again.")
  assert.ok(existsSync(marker))
  report('A missing recovery program stopped the start before the profile or engine opened.')
} finally {
  if (runOnce() === command) execFileSync('reg.exe', ['delete', registry, '/v', '!Jetto', '/f', '/reg:64'], { windowsHide: true })
  await gone(top)
  await gone(work)
}
