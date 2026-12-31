import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { setImmediate as turn } from 'node:timers/promises'
import type { Calm } from '../../../ui/src/protocol.ts'
import type { Copy } from '../src/copy.ts'
import { Miss } from '../src/fetch.ts'
import { Pending } from '../src/quitting.ts'
import type { Source } from '../src/source.ts'
import { checked, clear, dailyWait, day, hour, type Kept, load, refused } from '../src/update-state.ts'
import { Updater } from '../src/updates.ts'
import { clocks } from './clocks.ts'

const empty = (): Kept => ({ off: false, looked: null, seen: null, tried: null, done: null })
const place: Source = { at: 'https://versions.invalid/', platform: 'windows-x64', every: 60_000, keys: [] }
const quiet: Calm = { works: [], runs: [], waits: [], soon: false }
const state = { do: 'state' }, off = { do: 'on', on: false }
const window = {
  get: async () => { throw new Miss('offline') }, calm: async () => quiet, tell() {},
  quitting: new Pending(), thaw: assert.fail, drafts: async () => undefined, stop: async () => assert.fail(), downloading: () => false, end: assert.fail,
}

function data(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'jetto-updates-'))
  const folder = join(root, 'update')
  const copy: Copy = { kind: 'windows', target: root }
  t.after(() => rmSync(root, { recursive: true, force: true }))
  return { root, folder, copy }
}

test('a missing version list never says the copy is current', () => {
  const kept = empty()
  const asked = checked(kept, 'unlisted', true, false, 1)
  assert.equal(asked.why.kind, 'unlisted')
  assert.match(asked.why.problem!, /couldn’t check for updates/)
  assert.deepEqual(kept, { ...empty(), looked: 1 })
  assert.deepEqual(checked(kept, 'unlisted', false, false, 2).why, clear)
  for (const result of ['current', 'unlisted', 'broken'] as const) {
    assert.deepEqual(checked(kept, result, true, true, 3), { why: clear, retry: false })
    assert.deepEqual(kept, { ...empty(), looked: 2 }, 'a check that was called off says nothing about this copy')
  }
  assert.deepEqual(checked(kept, 'current', true, false, 4).why, clear)
  assert.deepEqual(kept, { ...empty(), looked: 4, seen: 4 })
  checked(kept, 'unlisted', false, false, 5)
  assert.deepEqual(kept, { ...empty(), looked: 5, seen: 4 })
})

test('each failure sends a kind beside the words an older page reads', () => {
  const words = {
    offline: /no connection/, pending: /isn’t available yet/, unlisted: /couldn’t check/, broken: /didn’t come in whole/,
    unsigned: /wasn’t signed/, room: /not enough room/, save: /couldn’t be saved/, manual: /Jetto 0.2.1 is out/,
  }
  for (const kind of Object.keys(words) as (keyof typeof words)[]) {
    const result = kind === 'manual' ? { manual: '0.2.1' } : kind
    const kept = empty(), { why, retry } = checked(kept, result, true, false, 10)
    assert.equal(why.kind, kind)
    assert.match(why.problem!, words[kind])
    assert.equal(retry, kind === 'pending' || kind === 'offline')
    assert.equal(kept.looked, retry ? null : 10)
    assert.deepEqual(checked(kept, result, false, false, 20).why, retry || kind === 'unlisted' ? clear : why)
    assert.deepEqual(checked(kept, result, true, true, 30).why, clear)
    assert.deepEqual(checked(kept, 'current', true, false, 40).why, clear)
  }
})

test('the first answer distinguishes uninstalled, manual and administrator copies', async t => {
  const { root, copy } = data(t)
  const deb = { kind: 'deb', target: root } as const
  const cases: [Copy, boolean, boolean][] = [
    [copy, false, false], [{ kind: 'package' }, true, false], [deb, true, false],
    [{ ...deb, tools: { apt: '/bin/apt-get', pkexec: '/bin/pkexec' } }, false, true],
  ]
  for (const [installed, manual, admin] of cases) {
    const answer = await new Updater(root, '0.2.0', installed, place, window).answer(state)
    assert.equal(answer.can, true)
    assert.equal(answer.manual, manual)
    assert.equal(answer.admin, admin)
    assert.equal(answer.problem, null)
  }
  for (const source of [place, undefined]) {
    const u = new Updater(root, '0.2.0', { kind: 'none' }, source, window)
    const answer = await u.answer({ do: 'look' })
    assert.equal(answer.can, false)
    assert.equal(answer.doing, null)
    assert.equal(answer.problem, null)
    assert.equal(answer.kind, source ? 'uninstalled' : null)
    for (const bad of [null, 'state', {}, { do: 'install' }, { do: 'on', on: 1 }, { do: 'other' }]) await assert.rejects(u.answer(bad))
  }
})

test('a backup link to state.json leaves automatic checks off', async t => {
  const { root, folder, copy } = data(t)
  const { advance } = clocks(t)
  mkdirSync(folder)
  const file = join(folder, 'state.json')
  writeFileSync(file, JSON.stringify({ off: true }))
  linkSync(file, join(root, 'backup.json'))
  let asks = 0
  const u = new Updater(root, '0.2.0', copy, place, {
    ...window, async calm() { asks++; return quiet },
  })
  assert.equal((await u.answer(state)).on, false)
  await advance(day)
  assert.equal(asks, 0)
})

test('a failed save can be retried with automatic checks still off', async t => {
  const { root, folder, copy } = data(t)
  writeFileSync(folder, 'blocked')
  const u = new Updater(root, '0.2.0', copy, place, window)
  await turn()
  const failed = await u.answer(off)
  assert.equal(failed.unsaved, true)
  assert.equal(failed.on, false)
  rmSync(folder)
  const retry = await u.answer(off)
  assert.equal(retry.unsaved, false)
  assert.equal(retry.on, false)
  assert.deepEqual(load(folder), { ...empty(), off: true })
  assert.equal((await new Updater(root, '0.2.0', copy, place, window).answer(state)).on, false)
})

test('setup and the helper leave only known reasons, which are read once', t => {
  const { folder } = data(t)
  mkdirSync(folder)
  const read = () => refused(folder, '0.2.1', '0.2.0')
  const none = read()
  const setup = readFileSync(new URL('../../../packaging/setup.nsi', import.meta.url), 'utf8')
  const words = new Set([...setup.matchAll(/(?:!insertmacro Tell|StrCpy \$Refused) "([^"$]+)"/g)].map(m => m[1]))
  assert.ok(words.size >= 6)
  for (const word of [...words, 'permission', 'data', 'foreign', 'archive', 'incomplete', 'start', 'mac', 'quarantine', 'signature', 'password', 'deb']) {
    writeFileSync(join(folder, 'refused.txt'), word + '\n')
    const why = read()
    assert.equal(why.kind, 'install')
    assert.match(why.problem!, /couldn’t be installed, because .+\. You still have 0\.2\.0/, word)
    assert.deepEqual(read(), none)
  }
  writeFileSync(join(folder, 'refused.txt'), '<b>hello</b>')
  assert.deepEqual(read(), none)
  assert.deepEqual(readdirSync(folder), [])
})

test('the last try leaves news or a reason, and only state.json remains', async t => {
  for (const installed of [true, false]) {
    const { root, folder, copy } = data(t)
    const news = { version: '0.2.1', news: ['Faster'] }
    mkdirSync(folder)
    writeFileSync(join(folder, 'coming.part'), 'unfinished')
    writeFileSync(join(folder, 'refused.txt'), 'busy\n')
    writeFileSync(join(folder, 'state.json'), JSON.stringify({ tried: { at: 1, new: news }, off: true, seen: 2 }))
    const u = new Updater(root, installed ? '0.2.1' : '0.2.0', copy, place, window)
    await turn()
    const s = await u.answer(state)
    assert.equal(s.looked, 2)
    assert.equal(s.kind, installed ? null : 'install')
    if (!installed) assert.match(s.problem!, /because Jetto was still working\. You still have 0\.2\.0/)
    assert.deepEqual(s.done, installed ? news : null)
    assert.equal(load(folder).tried, null)
    assert.deepEqual(readdirSync(folder), ['state.json'])
    await u.answer({ do: 'seen' })
    assert.equal(load(folder).done, null)
  }
})

test('one clock asks the engine when due, then waits an hour or a day', async t => {
  const { root, copy } = data(t)
  const { advance } = clocks(t)
  let asks = 0, checks = 0
  const u = new Updater(root, '0.2.0', copy, place, {
    ...window,
    async calm() { return ++asks === 1 ? { ...quiet, works: ['Garden'] } : asks === 2 ? undefined : quiet },
    async get() { throw new Miss(++checks === 1 ? 'offline' : 'missing') },
  })
  await advance(3 * place.every - 1)
  assert.equal(asks, 0)
  await advance(1)
  assert.equal(asks, 1)
  await advance(place.every)
  assert.equal(asks, 2)
  assert.equal(checks, 0)
  await advance(place.every)
  assert.equal(checks, 1)
  assert.equal((await u.answer(state)).problem, null)
  await advance(hour - 1)
  assert.equal(asks, 3)
  await advance(1)
  assert.equal(checks, 2)
  await advance(day - 1)
  assert.equal(asks, 4)
  await advance(1)
  assert.equal(checks, 3)
  await u.answer(off)
  await advance(day)
  assert.equal(asks, 5)
  assert.equal((await u.answer({ do: 'look' })).doing, 'looking')
  await turn()
  assert.equal(checks, 4)
  assert.equal((await u.answer(state)).kind, 'unlisted')
  assert.equal(dailyWait(5, 10), 0, 'a clock put back cannot disable checks')
})

test('a late answer from the engine cannot start a second check or undo Off', async t => {
  const { advance } = clocks(t)
  for (const click of [false, true]) {
    const { root, copy } = data(t)
    const reply = Promise.withResolvers<Calm>()
    const power = new EventEmitter()
    let checks = 0, questions = 0
    const u = new Updater(root, '0.2.0', copy, place, {
      ...window, power, calm: () => { questions++; return reply.promise },
      async get() { checks++; throw new Miss('missing') },
    })
    await advance(3 * place.every)
    power.emit('resume')
    await advance(1)
    assert.equal(questions, 1)
    await u.answer(click ? { do: 'look' } : off)
    await turn()
    reply.resolve(quiet)
    await turn()
    assert.equal(checks, click ? 1 : 0)
    await u.answer(off)
  }
})

for (const jump of [-31 * day, -hour, 31 * day]) {
  test(`a date change of ${jump / hour} hours leaves the first wait and the retry alone`, async t => {
    const { root, copy } = data(t)
    const { advance, moveDate } = clocks(t)
    const timers = t.mock.method(globalThis, 'setTimeout')
    const power = new EventEmitter()
    let asks = 0, checks = 0
    const u = new Updater(root, '0.2.0', copy, place, {
      ...window, power,
      async calm() { asks++; return quiet },
      async get() { throw new Miss(++checks === 1 ? 'offline' : 'missing') },
    })
    moveDate(jump)
    power.emit('resume')
    await advance(3 * place.every - 1)
    assert.equal(asks, 0)
    await advance(1)
    assert.ok(timers.mock.calls.every(call => Number(call.arguments[1]) <= 0x7fffffff))
    assert.equal(checks, 1)
    moveDate(jump)
    if (jump < 0) power.emit('resume')
    await advance(hour - 1)
    assert.equal(asks, 1)
    await advance(1)
    assert.equal(checks, 2)
    assert.equal(asks, 2)
    assert.equal(load(join(root, 'update')).looked, Date.now())
    await u.answer(off)
  })
}

test('ten resumes after a long sleep bring an offline retry forward just once', async t => {
  const { root, copy } = data(t)
  const { advance, moveDate } = clocks(t)
  const power = new EventEmitter()
  let checks = 0
  const u = new Updater(root, '0.2.0', copy, place, {
    ...window, power, async get() { checks++; throw new Miss('offline') },
  })
  await advance(3 * place.every)
  assert.equal(checks, 1)
  moveDate(25 * hour)
  await advance(1)
  assert.equal(checks, 1)
  for (let i = 0; i < 10; i++) power.emit('resume')
  await advance(place.every - 1)
  assert.equal(checks, 1, 'the network gets a moment to come back')
  await advance(1)
  assert.equal(checks, 2)
  for (let i = 0; i < 10; i++) power.emit('resume')
  await advance(hour - 1)
  assert.equal(checks, 2)
  await u.answer(off)
})

test('a sleep that ends within the hour counts toward the retry', async t => {
  const { root, copy } = data(t)
  const { advance, moveDate } = clocks(t)
  const power = new EventEmitter()
  let checks = 0
  const u = new Updater(root, '0.2.0', copy, place, {
    ...window, power, async get() { checks++; throw new Miss('offline') },
  })
  await advance(3 * place.every)
  await advance(hour / 6)
  moveDate(hour / 2)
  power.emit('resume')
  await advance(hour / 3 - 1)
  assert.equal(checks, 1)
  await advance(1)
  assert.equal(checks, 2)
  await u.answer(off)
})

test('checks that were switched off and on again start over', async t => {
  const { root, folder, copy } = data(t)
  const { advance } = clocks(t)
  const answers = [Promise.withResolvers<void>(), Promise.withResolvers<void>()]
  let checks = 0
  const u = new Updater(root, '0.2.0', copy, place, {
    ...window, async get() { await answers[checks++].promise; throw new Miss('missing') },
  })
  await advance(3 * place.every)
  assert.equal(checks, 1)
  await u.answer(off)
  await u.answer({ do: 'on', on: true })
  answers[0].resolve()
  await turn()
  assert.equal((await u.answer(state)).looked, null)
  assert.equal(load(folder).looked, null)
  await advance(1)
  assert.equal(checks, 2)
  await u.answer(off)
  answers[1].resolve()
  await turn()
})

test('a wait beyond the timer limit gets another timer before it asks the engine', async t => {
  const { root, copy } = data(t)
  const { advance } = clocks(t)
  const timers = t.mock.method(globalThis, 'setTimeout')
  let asks = 0
  const every = 10 * day
  const u = new Updater(root, '0.2.0', copy, { ...place, every }, {
    ...window, async calm() { asks++; return quiet },
  })
  assert.equal(timers.mock.calls[0].arguments[1], 0x7fffffff)
  await advance(0x7fffffff)
  assert.equal(asks, 0)
  await advance(3 * every - 0x7fffffff)
  assert.equal(asks, 1)
  await u.answer(off)
})

test('resume after a day checks a minute later if the engine is quiet', async t => {
  const { root, folder, copy } = data(t)
  const { advance, moveDate } = clocks(t)
  const power = new EventEmitter()
  let asks = 0, checks = 0
  mkdirSync(folder)
  writeFileSync(join(folder, 'state.json'), JSON.stringify({ looked: Date.now() }))
  const u = new Updater(root, '0.2.0', copy, place, {
    ...window, power,
    async calm() { asks++; return quiet },
    async get() { checks++; throw new Miss('missing') },
  })
  await advance(4 * place.every)
  assert.equal(asks, 0)
  moveDate(25 * hour)
  power.emit('resume')
  await advance(place.every - 1)
  assert.equal(asks, 0)
  await advance(1)
  assert.equal(asks, 1)
  assert.equal(checks, 1)
  power.emit('resume')
  await advance(1)
  assert.equal(asks, 1)
  await u.answer(off)
  moveDate(25 * hour)
  power.emit('resume')
  await advance(day)
  assert.equal(asks, 1)
})
