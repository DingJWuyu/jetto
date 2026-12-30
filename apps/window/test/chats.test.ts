import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type TestContext, test } from 'node:test'
import { Chats, command, patience, type Saved } from '../src/chats.ts'
import { allowed, calls, unavailable } from '../src/contract.ts'

function folder(t: TestContext) {
  const data = mkdtempSync(join(tmpdir(), 'jetto-chats-'))
  t.after(() => rmSync(data, { recursive: true, force: true }))
  return data
}
const saved = (task: string): Saved => ({
  task, kept: { x: -1800, y: 40, width: 700, height: 600, maximised: false }, top: true, wide: 900,
})

test('windows come back in the same order, with their size, place, former width and pin', t => {
  const data = folder(t), chats = new Chats(data)
  chats.add(saved('one'))
  chats.add(saved('two'))
  chats.save()
  const again = new Chats(data)
  assert.ok(again.list(false).every(c => !c.top), 'Wayland leaves the X11 choice in the file')
  assert.ok(again.list().every(c => c.top))
  assert.deepEqual([...again.all.values()].map(c => c.saved), [saved('one'), saved('two')])
  assert.ok(again.all.has('two') && !again.all.has('three'))
  assert.deepEqual(JSON.parse(readFileSync(join(data, 'windows.json'), 'utf8')), [saved('one'), saved('two')])
})

test('each task gets one window and broken data opens none', t => {
  const data = folder(t), file = join(data, 'windows.json')
  const ids = ['a', 'a', '../x', 'b?c=1', '', 'a b', 'ä', 'a'.repeat(65)]
  writeFileSync(file, JSON.stringify(ids.map(task => ({ task, kept: null }))))
  assert.deepEqual(new Chats(data).list(), [{ task: 'a', top: false, narrow: false }])
  writeFileSync(file, '{half')
  assert.deepEqual(new Chats(data).list(), [])
})

test('a leaving window is still found, and a late finish cannot take its replacement', t => {
  const chats = new Chats(folder(t)), one = chats.add(saved('a'))
  one.leaving = 'open'
  assert.deepEqual(chats.list(), [])
  assert.equal(chats.all.get('a'), one)
  one.leaving = undefined
  assert.equal(chats.finish(one, null), undefined)
  one.leaving = 'open'
  assert.deepEqual(chats.finish(one, null), { task: 'a', then: 'open', draft: null })
  const other = chats.add(saved('a'))
  assert.equal(chats.finish(one, null), undefined)
  assert.equal(chats.all.get('a'), other)
})

test('closing keeps ownership until the matching save and only hands over this chat’s draft', t => {
  const chats = new Chats(folder(t)), one = chats.add(saved('a'))
  const first = chats.request(one, 'nothing')!
  assert.equal(chats.list().length, 1)
  assert.equal(chats.request(one, 'open'), undefined)
  assert.ok(chats.cancel(one, first))
  const next = chats.request(one, 'beside')!
  assert.notEqual(first, next)
  assert.ok(!chats.approve(one, first) && !chats.cancel(one, first))
  assert.equal(chats.list().length, 1)
  assert.ok(chats.approve(one, next))
  assert.equal(chats.list().length, 0)
  assert.equal(chats.request(one, 'open'), undefined)
  assert.ok(!chats.approve(one, next))
  const draft = { 'draft:a': 'hi', 'draft:a:files': '[]' }
  assert.deepEqual(chats.finish(one, { ...draft, 'draft:ab': 'no', settings: 'no' }), { task: 'a', then: 'beside', draft })
})

test('the second failure asks. A late reply, a timeout and an old dialog leave a newer attempt alone', t => {
  const chats = new Chats(folder(t)), one = chats.add(saved('a'))
  const first = chats.request(one, 'open')!
  const back = chats.blocked(one, first, false)!
  assert.equal(back.ask, false)
  assert.ok(chats.cancel(one, back.prompt))
  const second = chats.request(one, 'open')!
  const ask = chats.blocked(one, second, false)!
  assert.equal(ask.ask, true)
  assert.equal(chats.blocked(one, second, true), undefined)
  assert.ok(!chats.approve(one, second) && !chats.approve(one, ask.prompt))
  assert.ok(chats.cancel(one, ask.prompt))
  const third = chats.request(one, 'nothing')!
  assert.ok(!chats.approve(one, ask.prompt, true))
  assert.ok(chats.approve(one, third))
  assert.equal(chats.finish(one, null)?.then, 'nothing')
  const fresh = chats.add(saved('a'))
  assert.equal(patience, 15000)
  const timeout = chats.blocked(fresh, chats.request(fresh, 'beside')!, true)!
  assert.equal(timeout.ask, true)
  assert.ok(chats.approve(fresh, timeout.prompt, true))
  assert.equal(chats.finish(fresh, null)?.then, 'beside')
})

test('the page can open by task, put a chat beside another and go to New task', () => {
  assert.deepEqual(command({ do: 'open', task: 'a' }), { do: 'open', task: 'a', mouse: false })
  assert.deepEqual(command({ do: 'leave', then: 'beside' }), { do: 'leave', task: undefined, then: 'beside' })
  assert.deepEqual(command({ do: 'go', go: { new: true } }), { do: 'go', task: null, go: { new: true } })
  assert.ok(command({ do: 'open', task: 'a'.repeat(64) }))
  for (const bad of [null, 'top', { do: 'open', task: '../x' }, { do: 'open', task: 'a'.repeat(65) },
    { do: 'go', task: 'a', go: { view: { at: 'chat', task: 'b' } } }, { do: 'leave', task: '', then: 'open' },
    { do: 'done', attempt: 1, draft: { a: 7 } }, { do: 'blocked', attempt: 1.5 }, { do: 'narrow', on: 1 }]) {
    assert.throws(() => command(bad), e => e === unavailable)
  }
})

test('every bridge call and every window command has an explicit owner', () => {
  const main = ['app_icon', 'startup', 'set_startup', 'notification_sounds', 'news_sound', 'allow_sandbox']
  for (const name of Object.keys(calls) as (keyof typeof calls)[]) {
    if (name === 'windows' || name === 'updates') {
      for (const verb of Object.keys(calls[name])) {
        const args = { do: verb }
        assert.equal(allowed('main', name, args), !['top', 'narrow', 'blocked', 'done'].includes(verb), verb)
        assert.equal(allowed('chat', name, args), name === 'updates' ? verb === 'typed' : verb !== 'open', verb)
      }
      for (const bad of [null, { do: 'constructor' }, { do: 'bad' }]) assert.ok(!allowed('main', name, bad))
    } else {
      assert.ok(allowed('main', name, undefined), name)
      assert.equal(allowed('chat', name, undefined), !main.includes(name), name)
    }
  }
})
