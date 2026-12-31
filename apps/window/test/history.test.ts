import assert from 'node:assert/strict'
import { test } from 'node:test'
import { History } from '../src/history.ts'

test('reconnects suppress only the exact occurrence', () => {
  const h = new History()
  assert.ok(h.first('a', ['question', 'c', 'q1']))
  assert.ok(h.first('a', ['question', 'c', 'q2']))
  assert.ok(!h.first('a', ['question', 'c', 'q1']))
  assert.ok(h.first('b', ['question', 'c', 'q1']))
  assert.ok(h.first('a', ['result', 'c', 't', 10, 'done']))
  assert.ok(!h.first('a', ['result', 'c', 't', 10, 'done']))
  assert.ok(h.first('a', ['result', 'c', 't', 11, 'done']))
  assert.ok(h.first('a', ['result', 'c', 't', 10, 'failed']))
  assert.ok(h.first('a', ['result', 'c', 'u', 10, 'done']))
  assert.ok(h.first('a', ['result', 'd', 't', 10, 'done']))
  assert.ok(h.first('auto:a', ['run', '1']))
  assert.ok(h.first('auto:a', ['run', '2']))
  assert.ok(!h.first('auto:a', ['run', '1']))
  h.forget('a')
  assert.ok(h.first('a', ['question', 'c', 'q1']))
})

test('completed task ids can be retired without scanning the rest', () => {
  const h = new History()
  for (let i = 0; i < 5000; i++) assert.ok(h.first(String(i), ['run', '1']))
  for (let i = 0; i < 5000; i++) {
    assert.ok(!h.first(String(i), ['run', '1']))
    h.forget(String(i))
  }
  assert.equal(h.size, 0)
})
