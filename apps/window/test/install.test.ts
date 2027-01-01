import assert from 'node:assert/strict'
import { closeSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { setImmediate as turn, setTimeout as sleep } from 'node:timers/promises'
import type { Calm, Outcome } from '../../../ui/src/protocol.ts'
import type { Saved } from '../src/drafts.ts'
import { begin, type How, reopen, reopenCommand, waitForUpdate } from '../src/install.ts'
import { windowLock, working } from '../src/locks.ts'
import { Pending } from '../src/quitting.ts'
import { day, load } from '../src/update-state.ts'
import { Updater } from '../src/updates.ts'
import { clocks } from './clocks.ts'
import { signer } from './signer.ts'

const owner = signer()
const source = { at: 'https://versions.invalid/', platform: 'linux-x64', keys: [owner.point], every: 60_000 } as const
const release = {
  version: '1.2.3', file: 'Jetto-linux-x64.tar.xz', what: 'jetto linux-x64', news: ['Faster'],
  size: 3, sha256: 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
}
const calm: Calm = { works: [], runs: [], waits: [], soon: false }
const work = { ...calm, works: ['Apples'] }, website = { ...calm, runs: ['The shop'] }
const saved = { any: false, now: false, saving: false }
const click = { do: 'install', anyway: false }, cancel = { do: 'cancel' }, state = { do: 'state' }

const unix = { skip: process.platform === 'win32' }

test('macOS opens the bundle through Launch Services, with arguments for a quiet start', () => {
  const bundle = { kind: 'bundle', target: '/Applications/My Jetto.app' } as const
  const file = '/usr/bin/open'
  assert.deepEqual(reopenCommand(bundle, false), { file, args: ['-n', bundle.target] })
  assert.deepEqual(reopenCommand(bundle, true), { file, args: ['-n', bundle.target, '--args', '--tray'] })
  const env = { JETTO_DATA: '/tmp/test home', JETTO_POS: '20,40', JETTO_TEST_LOG: '/tmp/log', JETTO_FAKE_SPEED: '20',
    JETTO_UPDATES: 'http://127.0.0.1:1234/ key 250', JETTO_OTHER: 'private', HOME: '/tmp' }
  assert.deepEqual(reopenCommand(bundle, true, env), { file, args: [
    '-n', '--env', 'JETTO_DATA=/tmp/test home', '--env', 'JETTO_POS=20,40', '--env', 'JETTO_TEST_LOG=/tmp/log',
    '--env', 'JETTO_FAKE_SPEED=20', '--env', 'JETTO_UPDATES=http://127.0.0.1:1234/ key 250',
    bundle.target, '--args', '--tray', '--fake',
  ] })
  assert.deepEqual(reopenCommand(bundle, false, { JETTO_DATA: '/tmp/test' }), {
    file, args: ['-n', '--env', 'JETTO_DATA=/tmp/test', bundle.target, '--args', '--fake'],
  })
})

test('a bundle that Launch Services refuses still opens, away from a folder that may be gone', unix, async t => {
  const home = mkdtempSync(join(tmpdir(), 'jetto-refused-')), target = join(home, 'Jetto.app')
  const folder = join(target, 'Contents/MacOS'), out = join(home, 'out')
  t.after(() => rmSync(home, { recursive: true, force: true }))
  mkdirSync(folder, { recursive: true })
  // Without Info.plist Launch Services finds no program in this app. Under a name without .app it would open the folder in the Finder
  // and report success. Linux has no Launch Services at all.
  writeFileSync(join(folder, 'jetto'), `#!/bin/sh\n{ pwd; echo "$@"; } > '${out}.new'\nmv '${out}.new' '${out}'\n`, { mode: 0o755 })
  reopen({ kind: 'bundle', target } as const, true)
  while (!existsSync(out)) await sleep(20, undefined, { signal: t.signal })
  assert.equal(readFileSync(out, 'utf8'), '/\n--tray\n')
})

test('a second start waits up to two minutes for the lock even after sleep or without a saved try', unix, t => {
  const data = mkdtempSync(join(tmpdir(), 'jetto-second-')), folder = join(data, 'update')
  t.after(() => rmSync(data, { recursive: true, force: true }))
  mkdirSync(folder)
  let elapsed = 0
  t.mock.method(performance, 'now', () => elapsed)
  t.mock.method(Atomics, 'wait', () => { elapsed += 60_000; return 'timed-out' })
  const lock = windowLock(folder, working)
  try {
    const path = join(folder, 'state.json')
    writeFileSync(path, JSON.stringify({ tried: { at: Date.now() - 10 * 60_000, new: release } }))
    assert.equal(waitForUpdate(data), true)
    assert.equal(elapsed, 120_000)
    rmSync(path)
    assert.equal(waitForUpdate(data), true)
    assert.equal(elapsed, 240_000)
  } finally { closeSync(lock) }
  assert.ok(existsSync(join(folder, working)))
  assert.equal(waitForUpdate(data), false)
  assert.equal(elapsed, 240_000)
})

// The process gives us its group but stays silent on the reply pipe. Hold back even its exit notification.
async function stuck(t: TestContext, how: How, reply = false) {
  const target = mkdtempSync(join(tmpdir(), 'jetto-helper-')), program = join(target, 'jetto')
  const kill = process.kill.bind(process), wait = setTimeout
  writeFileSync(program, '#!/bin/sh\necho $$ > "$0.pid"\n' + (reply ? 'echo waiting\n' : '') + 'exec sleep 60\n', { mode: 0o755 })
  const { advance } = clocks(t)
  const helper = begin('download', how, release, { kind: 'folder', target })!
  let pid = 0
  for (let n = 0; n < 200 && !pid; n++) {
    if (existsSync(program + '.pid')) pid = Number(readFileSync(program + '.pid', 'utf8'))
    if (!pid) await new Promise(done => wait(done, 10))
  }
  assert.ok(pid > 1)
  t.after(() => {
    try { kill(-pid, 'SIGKILL') } catch { /* The helper already left. */ }
    rmSync(target, { recursive: true, force: true })
  })
  const signals = t.mock.method(process, 'kill', () => true)
  return { helper, advance, pid, sent: () => signals.mock.calls.map(call => call.arguments) }
}

for (const [how, limit] of [['quit', 10_000], ['open', 300_000], ['tray', 300_000]] as const) {
  test('a silent helper gives up on ' + how + ' and stops its whole group', unix, async t => {
    const { helper, advance, pid, sent } = await stuck(t, how)
    let ready
    void helper.prepared!.then(value => { ready = value })
    await advance(limit - 1)
    assert.equal(ready, undefined)
    assert.deepEqual(sent(), [])
    await advance(1)
    assert.equal(ready, false)
    assert.deepEqual(sent(), [[-pid, 'SIGKILL']])
    assert.equal(await helper.refused(), true)
  })
}

test('Cancel gives the helper two seconds to leave and two more after stopping its group', unix, async t => {
  const { helper, advance, pid, sent } = await stuck(t, 'open')
  let done = false
  void helper.callOff().then(() => { done = true })
  await advance(1999)
  assert.deepEqual(sent(), [])
  await advance(1)
  assert.deepEqual(sent(), [[-pid, 'SIGKILL']])
  await advance(1999)
  assert.equal(done, false)
  await advance(1)
  assert.ok(done)
  assert.equal(await helper.prepared, false)
  await advance(300_000)
  assert.equal(sent().length, 1)
})

test('after permission neither the timer nor a late Cancel ends the helper', unix, async t => {
  const { helper, advance, sent } = await stuck(t, 'quit', true)
  assert.ok(await helper.prepared)
  helper.commit!()
  void helper.callOff()
  await advance(300_000)
  assert.deepEqual(sent(), [])
})

// Start at the saved offer and record what the window, engine and helper hear, in order.
async function offer(t: TestContext, options: { admin?: boolean; tried?: number } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'jetto-restart-')), folder = join(root, 'update')
  const file = join(folder, release.file)
  mkdirSync(folder)
  writeFileSync(file, 'abc')
  writeFileSync(join(folder, 'ready.txt'), owner.list(release))
  const tried = options.tried === undefined ? null : { at: options.tried, new: release }
  writeFileSync(join(folder, 'state.json'), JSON.stringify({ looked: Date.now(), tried }))
  const found = Promise.withResolvers<void>(), quitting = new Pending(), calls: string[] = []
  const answers = {
    calm: async (): Promise<Calm | undefined> => calm,
    drafts: async (): Promise<Saved | undefined> => saved,
    stop: async (): Promise<Outcome | undefined> => ({ ok: { is: 'done' } }),
    refused: async () => false, starts: true, downloading: false, prepared: undefined as Promise<boolean> | undefined,
  }
  const copy = options.admin ? { kind: 'deb', target: root, tools: { pkexec: '/bin/pkexec', apt: '/bin/apt-get' } } as const
    : { kind: 'folder', target: root } as const
  const u = new Updater(root, '1.0.0', copy, source, {
    quitting, get: async () => assert.fail('the signed download is here'), tell: s => { if (s.ready) found.resolve() },
    calm() { calls.push('calm'); return answers.calm() },
    drafts(last) { assert.ok(quitting.taken); calls.push(last ? 'last' : 'drafts'); return answers.drafts() },
    thaw() { assert.ok(quitting.taken); calls.push('thaw') },
    downloading: () => answers.downloading,
    begin(path, how) {
      assert.ok(quitting.taken)
      assert.equal(path, file)
      assert.equal(load(folder).tried?.new.version, release.version)
      calls.push(how)
      if (answers.starts) return {
        prepared: answers.prepared,
        commit: answers.prepared && (() => calls.push('commit')),
        refused() { calls.push('refused?'); return answers.refused() },
        async callOff() { assert.ok(quitting.taken); calls.push('called off') },
      }
    },
    stop(cmd) { assert.ok(quitting.taken); calls.push(cmd); return answers.stop() },
    end() { assert.ok(quitting.taken); calls.push('end') },
  })
  t.after(() => { u.close(); rmSync(root, { recursive: true, force: true }) })
  await found.promise
  return { u, folder, answers, calls, quitting, tried: () => load(folder).tried }
}

test('the old engine works until preparation succeeds and the last draft precedes permission', async t => {
  for (const action of ['ready', 'cancel', 'refuse']) {
    const { u, answers, calls, folder, tried } = await offer(t)
    const pending = Promise.withResolvers<boolean>()
    answers.prepared = pending.promise
    const done = u.answer(click)
    await turn()
    assert.deepEqual(calls, ['calm', 'drafts', 'open'])
    if (action === 'cancel') await u.answer(cancel)
    if (action === 'refuse') writeFileSync(join(folder, 'refused.txt'), 'start')
    pending.resolve(action !== 'refuse')
    const result = await done
    if (action === 'ready') assert.deepEqual(calls.slice(3), ['engine.stopForUpdate', 'refused?', 'last', 'commit', 'end'])
    if (action === 'cancel') {
      assert.deepEqual(calls.slice(3), ['called off'])
      assert.equal(tried(), null)
    }
    if (action === 'refuse') {
      assert.equal(result.kind, 'install')
      assert.match(result.problem!, /start on this computer/)
      assert.equal(tried()?.told, true)
      assert.equal(calls.length, 3)
    }
  }
})

test('a refusal during Quit survives until the next window can show it', async t => {
  const { u, answers, calls, quitting, tried } = await offer(t)
  answers.prepared = Promise.resolve(false)
  quitting.claim()
  await u.atQuit()
  u.close()
  assert.deepEqual(calls, ['quit'])
  assert.equal(tried()?.new.version, release.version)
  assert.equal(tried()?.told, undefined)
})

test('a restart keeps the claim through both draft checks and the end', async t => {
  for (const anyway of [false, true]) {
    const { u, calls, quitting, tried } = await offer(t)
    await u.answer({ ...click, anyway })
    assert.deepEqual(calls, ['calm', 'drafts', 'open', anyway ? 'engine.stop' : 'engine.stopForUpdate', 'refused?', 'last', 'end'])
    assert.equal(quitting.claim(), undefined)
    assert.equal(tried()?.new.version, release.version)
  }
})

test('a click during Quit leaves its claim alone. A missing engine, draft or helper leaves no claim', async t => {
  const { u, answers, calls, quitting, tried } = await offer(t)
  const release = quitting.claim()!
  assert.equal((await u.answer(click)).kind, 'quitting')
  assert.deepEqual(calls.splice(0), ['calm'])
  assert.ok(quitting.taken)
  release()
  answers.calm = async () => undefined
  assert.equal((await u.answer(click)).kind, 'engine')
  assert.equal(quitting.taken, false)
  answers.calm = async () => calm
  answers.drafts = async () => undefined
  assert.equal((await u.answer(click)).kind, 'drafts')
  assert.equal(quitting.taken, false)
  answers.drafts = async () => saved
  answers.starts = false
  assert.equal((await u.answer(click)).kind, 'start')
  assert.deepEqual(calls, ['calm', 'drafts', 'calm', 'drafts', 'calm', 'drafts', 'open'])
  assert.equal(quitting.taken, false)
  assert.equal(tried(), null)
})

test('a lost stop reply and a website at the stop each call the helper off before releasing the claim', async t => {
  for (const reply of [undefined, { ok: { is: 'calm', calm: website } } as const]) {
    const { u, answers, calls, quitting, tried } = await offer(t)
    answers.stop = async () => reply
    const s = await u.answer(click)
    assert.deepEqual(calls, ['calm', 'drafts', 'open', 'engine.stopForUpdate', 'called off'])
    assert.equal(s.doing, reply ? null : 'waiting')
    assert.deepEqual(s.calm, reply ? website : null)
    assert.equal(quitting.taken, false)
    assert.equal(tried(), null)
  }
})

test('an early refusal keeps the time, but a late draft calls off the helper and clears it', async t => {
  for (const refused of [true, false]) {
    const { u, answers, calls, quitting, tried } = await offer(t)
    let first = true
    answers.drafts = async () => { const saving = !first; first = false; return { ...saved, saving } }
    answers.refused = async () => refused
    const s = await u.answer(click)
    assert.equal(s.kind, refused ? 'install' : 'drafts')
    assert.deepEqual(calls.slice(4), refused ? ['refused?'] : ['refused?', 'last', 'thaw', 'called off'])
    assert.equal(quitting.taken, false)
    assert.equal(!!tried(), refused)
  }
})

test('Cancel at the last check thaws the pages. Ending the session keeps them frozen and calls off the helper', async t => {
  for (const when of ['cancel', 'end during stop', 'end during check']) {
    const { u, answers, calls, quitting, tried } = await offer(t)
    const stopped = Promise.withResolvers<Outcome>(), last = Promise.withResolvers<Saved>()
    answers.stop = () => stopped.promise
    const clickDone = u.answer(click)
    await turn()
    assert.deepEqual(calls.slice(-2), ['open', 'engine.stopForUpdate'])
    if (when === 'end during stop') u.close()
    answers.drafts = () => last.promise
    stopped.resolve({ ok: { is: 'done' } })
    if (when !== 'end during stop') {
      await turn()
      assert.deepEqual(calls.slice(-2), ['refused?', 'last'])
      if (when === 'cancel') await u.answer(cancel)
      else u.close()
    }
    last.resolve(saved)
    await clickDone
    assert.equal(calls.at(-1), when === 'cancel' ? 'thaw' : 'called off')
    assert.equal(calls.filter(call => call === 'called off').length, 1)
    assert.equal(tried(), null)
    assert.equal(quitting.taken, when !== 'cancel')
  }
})

test('the same clock checks a wait every three seconds. Cancel invalidates its late answer and a fresh click can wait again', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { u, answers, calls, quitting } = await offer(t)
  answers.calm = async () => work
  assert.equal((await u.answer(click)).doing, 'waiting')
  assert.equal(quitting.taken, false)
  const late = Promise.withResolvers<Saved>()
  answers.calm = async () => calm
  answers.drafts = () => late.promise
  t.mock.timers.tick(2999)
  await turn()
  assert.deepEqual(calls.splice(0), ['calm', 'drafts'])
  t.mock.timers.tick(1)
  await turn()
  assert.ok(quitting.taken)
  assert.equal((await u.answer(cancel)).doing, null)
  answers.calm = async () => work
  answers.drafts = async () => saved
  const fresh = u.answer(click)
  late.resolve(saved)
  assert.equal((await fresh).doing, 'waiting')
  assert.deepEqual(calls.splice(0), ['calm', 'drafts', 'calm', 'drafts'])
  assert.equal(quitting.taken, false)
  answers.calm = async () => calm
  const release = quitting.claim()!
  t.mock.timers.tick(3000)
  await turn()
  assert.equal((await u.answer(state)).doing, 'waiting')
  assert.deepEqual(calls.splice(0), ['calm'])
  release()
  t.mock.timers.tick(3000)
  await turn()
  assert.deepEqual(calls, ['calm', 'drafts', 'open', 'engine.stopForUpdate', 'refused?', 'drafts', 'last', 'end'])
  assert.ok(quitting.taken)
})

test('typing during the stop postpones a waiting restart without freezing the page', async t => {
  const { advance } = clocks(t)
  const { u, calls, answers, quitting, tried } = await offer(t)
  answers.calm = async () => work
  assert.equal((await u.answer(click)).doing, 'waiting')
  calls.length = 0
  answers.calm = async () => calm
  answers.drafts = async () => ({ ...saved, now: calls.includes('engine.stopForUpdate') })
  await advance(3000)
  assert.deepEqual(calls, ['calm', 'drafts', 'open', 'engine.stopForUpdate', 'refused?', 'drafts', 'called off'])
  assert.equal((await u.answer(state)).doing, 'waiting')
  assert.equal(tried(), null)
  assert.equal(quitting.taken, false)
})

test('typing while the helper unpacks postpones a waiting restart before the engine stops', async t => {
  const { advance } = clocks(t)
  const { u, calls, answers, quitting, tried } = await offer(t)
  answers.calm = async () => work
  assert.equal((await u.answer(click)).doing, 'waiting')
  calls.length = 0
  answers.calm = async () => calm
  const unpacked = Promise.withResolvers<boolean>()
  answers.prepared = unpacked.promise
  await advance(3000)
  assert.deepEqual(calls, ['calm', 'drafts', 'open'])
  answers.drafts = async () => ({ ...saved, now: true })
  unpacked.resolve(true)
  await turn()
  assert.deepEqual(calls.slice(3), ['drafts', 'called off'])
  assert.equal((await u.answer(state)).doing, 'waiting')
  assert.equal(tried(), null)
  assert.equal(quitting.taken, false)
})

test('the tray needs ten uninterrupted ticks, no work or reminders, and no saved draft', async t => {
  const { advance } = clocks(t)
  const { u, calls, answers, quitting } = await offer(t)
  const tick = source.every
  u.away(true)
  await advance(10 * tick - 1)
  u.away(false)
  await advance(2 * tick)
  u.away(true)
  await advance(10 * tick - 1)
  assert.equal(calls.length, 0)
  for (const busy of [work, website, { ...calm, waits: ['Apples'] }, { ...calm, soon: true }, undefined]) {
    answers.calm = async () => busy
    await advance(busy === work ? 1 : tick)
    assert.deepEqual(calls.splice(0), ['calm'])
  }
  answers.calm = async () => calm
  answers.downloading = true
  await advance(tick)
  assert.deepEqual(calls.splice(0), ['calm'], 'an accepted download of the browser tab')
  answers.downloading = false
  answers.drafts = async () => ({ ...saved, any: true })
  await advance(tick)
  assert.deepEqual(calls.splice(0), ['calm', 'drafts'])
  assert.equal(quitting.taken, false)
  answers.drafts = async () => saved
  await advance(tick)
  assert.deepEqual(calls, ['calm', 'drafts', 'tray', 'engine.stopForUpdate', 'refused?', 'drafts', 'last', 'end'])
  assert.ok(quitting.taken)
})

test('coming back, switching off or a new draft calls off a quiet restart, even after the stop', async t => {
  const { advance } = clocks(t)
  for (const when of ['first', 'last', 'off', 'draft', 'typing', 'late draft', 'busy']) {
    const { u, calls, answers, quitting, tried } = await offer(t)
    u.away(true)
    let check = 0
    answers.drafts = async () => {
      check++
      if ((check === 1 && when === 'first') || (check === 3 && when === 'last')) u.away(false)
      if (check === 2 && when === 'off') await u.answer({ do: 'on', on: false })
      const any = (check === 2 && when === 'draft') || (check === 3 && when === 'late draft')
      return { ...saved, any, now: check === 2 && when === 'typing' }
    }
    if (when === 'busy') answers.stop = async () => undefined
    await advance(10 * source.every)
    if (when === 'first') assert.deepEqual(calls, ['calm', 'drafts'])
    else if (when === 'busy') assert.equal(calls.at(-1), 'called off')
    else if (['off', 'draft', 'typing'].includes(when)) assert.deepEqual(calls.slice(-3), ['refused?', 'drafts', 'called off'])
    else assert.deepEqual(calls.slice(-3), ['last', 'thaw', 'called off'])
    assert.equal(tried(), null)
    assert.equal(quitting.taken, false)
    assert.equal((await u.answer(state)).doing, null)
    u.close()
  }
})

test('Quit rechecks the switch and the day of a failed try. A .deb needs a click even after the day', async t => {
  const { advance } = clocks(t)
  for (const why of ['admin', 'off', 'recent', 'future', 'old', 'ready']) {
    const now = Date.now()
    const tried = why === 'recent' ? now - day + 1 : why === 'future' ? now + 1 : why === 'old' ? now - day : undefined
    const { u, calls, quitting } = await offer(t, { admin: why === 'admin', tried })
    const release = quitting.claim()!
    if (why === 'off') await u.answer({ do: 'on', on: false })
    u.atQuit()
    assert.deepEqual(calls, why === 'old' || why === 'ready' ? ['quit'] : [], why)
    if (why === 'admin' || why === 'off') {
      release()
      u.away(true)
      await advance(11 * source.every)
      assert.equal(calls.length, 0)
      await u.answer(click)
      assert.ok(calls.includes('open'))
    }
    u.close()
  }
})

test('a refused helper also defers a quiet retry until a day has passed', async t => {
  const { advance } = clocks(t)
  const { u, calls } = await offer(t, { tried: Date.now() - day + 12 * source.every })
  u.away(true)
  await advance(12 * source.every - 1)
  assert.equal(calls.length, 0)
  await advance(1)
  assert.ok(calls.includes('tray'))
})
