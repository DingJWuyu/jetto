import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { setImmediate as turn } from 'node:timers/promises'
import type { Calm } from '../../../ui/src/protocol.ts'
import type { Copy } from '../src/copy.ts'
import { Miss } from '../src/fetch.ts'
import type { Source } from '../src/source.ts'
import { checked, clear, day, hour, type Kept, load, nextCheck } from '../src/update-state.ts'
import { Updater } from '../src/updates.ts'

const empty = (): Kept => ({ off: false, looked: null, seen: null, tried: null, done: null })
const place: Source = { at: 'https://versions.invalid/', platform: 'windows-x64', every: 60_000, keys: [] }
const quiet: Calm = { works: [], runs: [], waits: [], soon: false }
const state = { do: 'state' }, off = { do: 'on', on: false }
const window = { get: async () => { throw new Miss('offline') }, calm: async () => quiet, tell() {} }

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
  assert.deepEqual(checked(kept, 'unlisted', true, true, 3).why, clear)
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
    const kept = empty(), { why, notBefore } = checked(kept, result, true, false, 10)
    assert.equal(why.kind, kind)
    assert.match(why.problem!, words[kind])
    const retry = kind === 'pending' || kind === 'offline'
    assert.equal(notBefore, retry ? 10 + hour : 0)
    assert.equal(kept.looked, retry ? null : 10)
    assert.deepEqual(checked(kept, result, false, false, 20).why, retry || kind === 'unlisted' ? clear : why)
    if (kind !== 'manual') assert.deepEqual(checked(kept, result, true, true, 30).why, clear)
    assert.deepEqual(checked(kept, 'current', true, false, 40).why, clear)
  }
})

test('the first answer distinguishes uninstalled, manual and administrator copies', t => {
  const { root, copy } = data(t)
  const deb = { kind: 'deb', target: root } as const
  const cases: [Copy, boolean, boolean][] = [
    [copy, false, false], [{ kind: 'package' }, true, false], [deb, true, false],
    [{ ...deb, tools: { apt: '/bin/apt-get', pkexec: '/bin/pkexec' } }, false, true],
  ]
  for (const [installed, manual, admin] of cases) {
    const answer = new Updater(root, '0.2.0', installed, place, window).answer(state)
    assert.equal(answer.can, true)
    assert.equal(answer.manual, manual)
    assert.equal(answer.admin, admin)
    assert.equal(answer.problem, null)
  }
  for (const source of [place, undefined]) {
    const u = new Updater(root, '0.2.0', { kind: 'none' }, source, window)
    const answer = u.answer({ do: 'look' })
    assert.equal(answer.can, false)
    assert.equal(answer.doing, null)
    assert.equal(answer.problem, null)
    assert.equal(answer.kind, source ? 'uninstalled' : null)
    for (const bad of [null, 'state', {}, { do: 'install' }, { do: 'on', on: 1 }, { do: 'other' }]) assert.throws(() => u.answer(bad))
  }
})

test('a failed save can be retried with automatic checks still off', async t => {
  const { root, folder, copy } = data(t)
  writeFileSync(folder, 'blocked')
  const u = new Updater(root, '0.2.0', copy, place, window)
  await turn()
  const failed = u.answer(off)
  assert.equal(failed.unsaved, true)
  assert.equal(failed.on, false)
  rmSync(folder)
  const retry = u.answer(off)
  assert.equal(retry.unsaved, false)
  assert.equal(retry.on, false)
  assert.deepEqual(load(folder), { ...empty(), off: true })
  assert.equal(new Updater(root, '0.2.0', copy, place, window).answer(state).on, false)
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
    const s = u.answer(state)
    assert.equal(s.looked, 2)
    assert.equal(s.kind, installed ? null : 'install')
    if (!installed) assert.match(s.problem!, /because Jetto was still working\. You still have 0\.2\.0/)
    assert.deepEqual(s.done, installed ? news : null)
    assert.equal(load(folder).tried, null)
    assert.deepEqual(readdirSync(folder), ['state.json'])
    u.answer({ do: 'seen' })
    assert.equal(load(folder).done, null)
  }
})

test('one clock asks the engine when due, then waits an hour or a day', async t => {
  const { root, copy } = data(t)
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 10 })
  const advance = async (ms: number) => { t.mock.timers.tick(ms); await turn() }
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
  assert.equal(u.answer(state).problem, null)
  await advance(hour - 1)
  assert.equal(asks, 3)
  await advance(1)
  assert.equal(checks, 2)
  await advance(day - 1)
  assert.equal(asks, 4)
  await advance(1)
  assert.equal(checks, 3)
  u.answer(off)
  await advance(day)
  assert.equal(asks, 5)
  assert.equal(u.answer({ do: 'look' }).doing, 'looking')
  await turn()
  assert.equal(checks, 4)
  assert.equal(u.answer(state).kind, 'unlisted')
  assert.equal(nextCheck(5, 10, 0), 5, 'a clock put back cannot disable checks')
})

test('a late answer from the engine cannot start a second check or undo Off', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 10 })
  for (const click of [false, true]) {
    const { root, copy } = data(t)
    const reply = Promise.withResolvers<Calm>()
    let checks = 0, questions = 0
    const u = new Updater(root, '0.2.0', copy, place, {
      ...window, calm: () => { questions++; return reply.promise },
      async get() { checks++; throw new Miss('missing') },
    })
    t.mock.timers.tick(3 * place.every)
    assert.equal(questions, 1)
    u.answer(click ? { do: 'look' } : off)
    await turn()
    reply.resolve(quiet)
    await turn()
    assert.equal(checks, click ? 1 : 0)
    u.answer(off)
  }
})
