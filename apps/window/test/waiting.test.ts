import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Change, Task, World } from '../../../ui/src/protocol.ts'
import { badge } from '../src/badge.ts'
import { waiting } from '../src/waiting.ts'

test('the first list and later changes give the newest questions, failures and ready tasks once per batch', () => {
  const lists: string[][] = []
  const hear = waiting(list => lists.push(list.map(t => t.title)))
  const task = (id: string, state: Task['state'], since: string, title = id) => ({ id, state, since, title, deleted: null } as Task)
  const first = (...tasks: Task[]) => hear({ t: 'snapshot', snapshot: { tasks } as World })
  const change = (...changes: Change[]) => hear({ t: 'changes', changes })
  const a = task('a', 'question', '1'), b = task('b', 'failed', '3'), c = task('c', 'ready', '2')
  first()
  first(a, b, c, task('d', 'answered', '4'), { ...a, id: 'e', deleted: '5' })
  change({ is: 'task', task: a }, { is: 'task', task: { ...b, since: '4' } })
  change({ is: 'task', task: { ...a, title: 'New name' } }, { is: 'task', task: { ...c, since: '5' } })
  change({ is: 'task_gone', id: 'c' }, { is: 'task', task: { ...b, deleted: '6' } })
  change({ is: 'task', task: { ...a, state: 'working' } })
  first(c)
  first(c)
  first()
  assert.deepEqual(lists, [['b', 'c', 'a'], ['c', 'b', 'New name'], ['New name'], [], ['c'], []])
})

test('the number can be read, with two digits at most, and leaves the other corner of the icon untouched', () => {
  const white = (bytes: Buffer) => {
    let count = 0
    for (let i = 0; i < bytes.length; i += 4) if (bytes.readUInt32BE(i) === 0xffffffff) count++
    return count
  }
  const one = badge(1, 32)
  assert.ok(white(one) > 10)
  assert.ok(white(badge(88, 32)) > white(one))
  assert.deepEqual(badge(100, 32), badge(99, 32))
  assert.equal(one.readUInt32BE(0), 0)
  assert.equal(one.readUInt32BE(16 * 4), 0x1c2bc4ff)
  const icon = Buffer.alloc(16 * 16 * 4, 7)
  const both = badge(3, 16, icon)
  assert.equal(both.readUInt32BE(0), 0x07070707)
  assert.notDeepEqual(both, icon)
  assert.ok(icon.every(byte => byte === 7))
})
