import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Calm } from '../../../ui/src/protocol.ts'
import { canExit, lastDraft, prepare, quitting, refusedStop, type Restart, stopCall } from '../src/restart.ts'

const click = { how: 'click', round: 0, anyway: false } as const
const anyway = { ...click, anyway: true } as const
const delayed = { how: 'delayed', round: 0 } as const
const quiet = { how: 'quiet' } as const
const all = [click, anyway, delayed, quiet]
const ready = { on: true, doing: null }, waiting = { on: true, doing: 'waiting' } as const
const before = (request: Restart) => request.how === 'delayed' ? waiting : ready
const saved = { any: false, now: false, saving: false }
const calm: Calm = { works: [], runs: [], waits: [], soon: false }
const work = { ...calm, works: ['Fix the total'] }, website = { ...calm, runs: ['npm run dev'] }
const install = { doing: 'installing', kind: null, problem: null, calm: null }

test('a missing reply or an unfinished save stops even a click, before and after stopping the engine', () => {
  for (const request of all) {
    for (const drafts of [undefined, { ...saved, saving: true }, { ...saved, file: 'notes.txt' }]) {
      const change = prepare(request, before(request), 0, calm, drafts)
      if (request.how === 'click') {
        assert.equal(change?.kind, 'drafts')
        assert.equal(change?.problem, drafts ? 'A draft hasn’t been saved yet. Try again in a moment.' : 'Couldn’t check your drafts. Try again.')
      } else assert.equal(change, undefined)
      assert.equal(canExit(request, drafts), false)
      assert.deepEqual(prepare(request, before(request), 0, calm, saved), install)
    }
  }
  assert.deepEqual(lastDraft(click), { doing: null, kind: 'drafts', problem: 'Check your drafts before trying the update again.' })
  assert.deepEqual(lastDraft(delayed), { doing: 'waiting' })
  assert.deepEqual(lastDraft(quiet), { doing: null })
})

test('the same typing rule holds at both checks, also for a saved draft', () => {
  for (const any of [false, true]) for (const now of [false, true]) {
    const drafts = { ...saved, any, now }
    for (const request of all) {
      const yes = request.how === 'click' || (request.how === 'delayed' ? !now : !now && !any)
      assert.equal(prepare(request, before(request), 0, calm, drafts)?.doing === 'installing', yes)
      assert.equal(canExit(request, drafts), yes)
    }
  }
})

test('a waiting restart stops naming finished work while typing, and forgets an earlier Anyway', () => {
  const typing = { ...saved, now: true }
  for (const request of [click, anyway]) {
    const busy = prepare(request, ready, 0, work, typing)
    assert.equal(busy?.doing, 'waiting')
    assert.deepEqual(busy?.calm, work)
  }
  assert.deepEqual(prepare(delayed, waiting, 0, calm, typing), { calm })
  for (const request of [click, delayed]) {
    const warn = prepare(request, before(request), 0, website, saved)
    assert.equal(warn?.doing, null)
    assert.deepEqual(warn?.calm, website)
  }
  assert.deepEqual(prepare(anyway, ready, 0, website, saved), install)
})

test('a cancelled click or wait cannot resume, even during a new wait', () => {
  for (const current of [ready, waiting]) for (const reply of [work, calm]) {
    for (const old of [click, delayed]) assert.equal(prepare(old, current, 1, reply, saved), undefined)
  }
  assert.equal(prepare({ ...click, round: 1 }, ready, 1, work, saved)?.doing, 'waiting')
  assert.deepEqual(prepare({ ...delayed, round: 1 }, waiting, 1, calm, saved), install)
  for (const request of all) for (const doing of ['installing', 'getting', 'looking'] as const) {
    assert.equal(prepare(request, { ...ready, doing }, 0, calm, saved), undefined)
  }
})

test('a quiet restart waits for every kind of work and cannot turn into a requested one', () => {
  for (const busy of [work, website, { ...calm, waits: ['Lunch'] }, { ...calm, soon: true }]) {
    assert.equal(prepare(quiet, ready, 0, busy, saved), undefined)
  }
  const off = { ...ready, on: false }
  assert.equal(prepare(quiet, off, 0, calm, saved), undefined)
  assert.deepEqual(prepare(click, off, 0, calm, saved), install)
  assert.deepEqual(prepare(delayed, { ...waiting, on: false }, 0, calm, saved), install)
  assert.deepEqual(refusedStop(quiet), { doing: null, calm: null })
  assert.equal(prepare(delayed, off, 0, calm, saved), undefined)
})

test('a website at the last stop brings the question back, and only Anyway agrees to stop it', () => {
  for (const request of all) {
    assert.equal(stopCall(request), request === anyway ? 'engine.stop' : 'engine.stopForUpdate')
    assert.deepEqual(refusedStop(request, { ok: { is: 'calm', calm: website } }), { doing: null, calm: website })
    assert.deepEqual(refusedStop(request), { doing: request === quiet ? null : 'waiting', calm: null })
    assert.deepEqual(refusedStop(request, { err: { kind: 'other', text: 'Busy', detail: null } }), refusedStop(request))
    assert.equal(refusedStop(request, { ok: { is: 'done' } }), undefined)
  }
})

test('a click names a missing engine or a pending Quit, and a waiting restart stays queued during Quit', () => {
  assert.deepEqual(prepare(click, ready, 0, undefined, saved), {
    doing: null, kind: 'engine', problem: 'Jetto’s engine doesn’t answer, so nothing was installed. Try it again.',
  })
  assert.deepEqual(quitting(click), {
    kind: 'quitting', problem: 'Jetto is busy quitting. Finish or cancel that first, then try the update again.',
  })
  assert.equal(quitting(delayed), undefined)
  assert.equal(quitting(quiet), undefined)
})
