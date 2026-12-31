import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { test } from 'node:test'
import { setImmediate as turn } from 'node:timers/promises'
import type { WebContents } from 'electron'
import { response } from '../src/tab/response.ts'

function renderer() {
  const lines: string[] = [], replies: (() => void)[] = []
  const page = Object.assign(new EventEmitter(), {
    isDestroyed: () => false,
    debugger: {
      isAttached: () => true,
      sendCommand: () => new Promise<void>(resolve => replies.push(resolve)),
    },
  })
  const dialog = Promise.withResolvers<void>()
  page.on('-run-dialog', () => dialog.promise)
  const answers = response(page as unknown as WebContents, message => lines.push(message.is), () => true)
  const open = () => page.emit('-run-dialog', {}, () => {})
  const input = (type: string) => page.emit('input-event', {}, { type })
  return { answers, input, replies, lines, open, dismiss: dialog.resolve }
}

test('the last click gets a check even when Chromium answers before delivering it', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { answers, input, replies, lines } = renderer()
  input('mouseDown')
  input('mouseUp')
  await turn()
  assert.equal(replies.length, 1)
  replies.shift()!()
  await turn()
  // Chromium has only now delivered the click. Its handler loops, so the next check cannot return.
  t.mock.timers.tick(500)
  await turn()
  assert.equal(replies.length, 1)
  for (let i = 0; i < 20; i++) input('mouseMove')
  t.mock.timers.tick(5000)
  await turn()
  assert.equal(replies.length, 1)
  assert.deepEqual(lines, ['stuck'])
  replies.shift()!()
  await turn()
  await turn()
  assert.deepEqual(lines, ['stuck', 'over'])
  assert.equal(replies.length, 1)
  replies.shift()!()
  await turn()
  t.mock.timers.tick(60_000)
  await turn()
  assert.equal(replies.length, 0)
  assert.deepEqual(lines, ['stuck', 'over'])
  answers.close()
})

for (const early of [true, false]) {
  test('a dialog suspends the deadline when the page answers ' + (early ? 'during it' : 'afterwards'), async t => {
    t.mock.timers.enable({ apis: ['setTimeout'] })
    const { answers, input, replies, lines, open, dismiss } = renderer()
    input('mouseUp')
    await turn()
    assert.equal(replies.length, 1)
    t.mock.timers.tick(4000)
    open()
    if (early) replies.shift()!()
    await turn()
    input('keyUp')
    await turn()
    t.mock.timers.tick(60_000)
    await turn()
    assert.deepEqual(lines, [])
    assert.equal(replies.length, early ? 0 : 1)
    dismiss()
    await turn()
    await turn()
    assert.equal(replies.length, 1)
    t.mock.timers.tick(4999)
    assert.deepEqual(lines, [])
    t.mock.timers.tick(1)
    assert.deepEqual(lines, ['stuck'])
    replies.shift()!()
    await turn()
    assert.deepEqual(lines, ['stuck', 'over'])
    answers.close()
  })
}
