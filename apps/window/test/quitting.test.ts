import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Outcome } from '../../../ui/src/protocol.ts'
import type { DraftCheck } from '../src/drafts.ts'
import { Pending, quit, type Question } from '../src/quitting.ts'

test('an update and repeated quits share one decision, and reconnect waits for cancellation', async () => {
  const decision = new Pending()
  await decision.wait()
  const update = decision.claim()!
  assert.ok(decision.taken)
  assert.equal(decision.claim(), undefined)
  update()
  const cancel = decision.claim()!
  let waiting = true
  const reconnect = decision.wait().then(() => { waiting = false })
  update()
  await Promise.resolve()
  assert.ok(waiting)
  assert.equal(decision.claim(), undefined)
  cancel()
  await reconnect
  assert.ok(!waiting && !decision.taken)
  assert.ok(decision.claim())
})

const busy: Outcome = { err: { kind: 'other', text: 'A website still runs.', detail: null } }
const done: Outcome = { ok: { is: 'done' } }
function steps(reply?: Outcome, checks: DraftCheck[] = ['saved', 'saved'], yes = true) {
  const calls: string[] = [], questions: Question[] = []
  return {
    calls, questions,
    check: async (last?: boolean) => { calls.push(last ? 'last' : 'check'); return checks.shift()! },
    thaw: () => { calls.push('thaw') },
    stop: async () => { calls.push('stop'); return reply },
    ask: async (q: Question) => { calls.push(q.title); questions.push(q); return yes },
  }
}

test('only an explicit confirmation from the engine allows an update, after the second save', async () => {
  for (const result of [done, undefined]) {
    const s = steps(result)
    assert.equal(await quit(s), result ? 'stopped' : 'leave')
    assert.deepEqual(s.calls, ['check', 'stop', 'last'])
  }
})

test('a busy engine leaves the choice to the user, then a new draft can still prevent quit', async () => {
  const s = steps(busy, ['saved', 'saving'])
  assert.equal(await quit(s), 'cancel')
  assert.deepEqual(s.calls, ['check', 'stop', 'Jetto', 'last', 'thaw', 'Jetto is still open'])
  assert.deepEqual(s.questions[0].buttons, ['Quit the window', 'Cancel'])
  assert.equal(s.questions[0].message, 'A website still runs.\n\nQuit anyway? Agents go on without the window, and you can open it again.')
  assert.equal(await quit(steps(busy)), 'leave')
  const no = steps(busy, ['saved'], false)
  assert.equal(await quit(no), 'cancel')
  assert.deepEqual(no.calls, ['check', 'stop', 'Jetto'])
})

test('a failed save blocks quitting. A missing reply allows leaving the engine untouched', async () => {
  const failed = steps(done, ['saving'])
  assert.equal(await quit(failed), 'cancel')
  assert.deepEqual(failed.calls, ['check', 'Jetto is still open'])
  for (const yes of [true, false]) {
    const s = steps(done, ['unknown'], yes)
    assert.equal(await quit(s), yes ? 'discard' : 'cancel')
    assert.deepEqual(s.calls, ['check', 'Quit without checking drafts?'])
    assert.deepEqual(s.questions[0].buttons, ['Quit anyway', 'Keep open'])
  }
  const missing = steps(done, ['saved', 'unknown'])
  assert.equal(await quit(missing), 'discard')
  assert.deepEqual(missing.calls, ['check', 'stop', 'last', 'thaw', 'Quit without checking drafts?'])
})

test('at either check, leaving a file unsaved requires consent and skips the update', async () => {
  const file = { file: 'notes.txt' }
  for (const last of [false, true]) for (const yes of [true, false]) {
    const s = steps(done, last ? ['saved', file] : [file], yes)
    assert.equal(await quit(s), yes ? 'discard' : 'cancel')
    assert.deepEqual(s.calls, last ? ['check', 'stop', 'last', 'thaw', 'Unsaved changes'] : ['check', 'Unsaved changes'])
    assert.deepEqual(s.questions[0].buttons, ['Quit anyway', 'Keep open'])
    assert.equal(s.questions[0].message, '“notes.txt” has changes that Jetto can’t save. The disk may be full.\n\nQuit anyway?')
  }
})

test('signing out of a Mac asks only about work. An ordinary Dock quit still asks about a missing page', async () => {
  for (const state of ['saved', 'saving', 'unknown'] as const) {
    const idle = steps(done, [state])
    assert.equal(await quit(idle, true), 'leave')
    assert.deepEqual(idle.calls, ['check', 'stop'])
    for (const yes of [true, false]) {
      const s = steps(busy, [state], yes)
      assert.equal(await quit(s, true), yes ? 'leave' : 'cancel')
      assert.deepEqual(s.calls, ['check', 'stop', 'Jetto'])
      assert.deepEqual(s.questions[0].buttons, ['Stop them', 'Stay signed in'])
      assert.match(s.questions[0].message, /This Mac is about to sign out or turn off/)
    }
  }
  assert.equal(await quit(steps(done, ['unknown'])), 'discard')
})

test('after a turn a running website still gets a question. A Mac sign-out asks only about active work', async () => {
  const site: Outcome = { ok: { is: 'calm', calm: { works: [], waits: [], runs: ['localhost:8080'], soon: false } } }
  const s = steps(site)
  assert.equal(await quit(s), 'leave')
  assert.match(s.questions[0].message, /localhost:8080/)
  const signingOut = steps(site)
  assert.equal(await quit(signingOut, true), 'leave')
  assert.deepEqual(signingOut.questions, [])
})
