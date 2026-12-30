import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { AgentInfo, AgentKind, Automation, AutoRun, Push } from '../../../ui/src/protocol.ts'
import { News, type Notice } from '../src/news.ts'
import { waiting } from '../src/waiting.ts'
import { toast, words } from '../src/words.ts'
import { asking, change, changes, done, finished, scheduled, task, update, world } from './news-data.ts'

const spoken = (said: Notice[]) => said.filter(n => n.kind !== 'over').map(n => [n.task, n.kind, n.first])
const quiet = (n: News, push: Push) => assert.deepEqual(n.announcements(push), [])

test('scheduled arrival review and cancellation have no answer to announce', () => {
  const n = new News(), pending = scheduled()
  quiet(n, change(pending))
  pending.seq++
  pending.queue[0].schedule!.review = true
  quiet(n, change(pending))
  const restarted = new News()
  quiet(restarted, world(pending))
  pending.queue = []
  quiet(restarted, world(pending))
  waiting(() => assert.fail('A cancelled schedule needs nothing.'))(world(pending))
})

test('a first message that waits for the internet is no answer', () => {
  const n = new News(), t = scheduled()
  quiet(n, world())
  t.queue[0].schedule = null
  quiet(n, change({ ...t, state: 'starting' }))
  t.queue[0].offline = true
  quiet(n, change(t))
  assert.deepEqual(spoken(n.announcements(world({ ...t, queue: [], seq: 5, since: '2026-12-15T00:00:09.000Z' }))),
    [['later', 'done', true]])
})

test('scheduled retry can fail again before the agent reads anything', () => {
  const n = new News(), draft = scheduled()
  draft.state = 'failed'
  draft.problem = { kind: 'offline', text: 'Connection lost', detail: null }
  draft.queue[0].schedule!.review = true
  const old = world(structuredClone(draft))
  quiet(n, old)
  draft.queue[0].schedule!.revision = 'retry'
  quiet(n, change(draft))
  draft.since = '2026-12-15T00:00:02.000Z'
  draft.queue[0].schedule!.revision = 'held'
  const failed = world(draft)
  assert.deepEqual(n.announcements(failed), [{ kind: 'failed', task: 'later', title: 'task later', text: 'Connection lost', first: true }])
  quiet(n, failed)
  quiet(n, old)
  assert.deepEqual(spoken(n.announcements(failed)), [['later', 'failed', false]])
  const sent = { ...draft, queue: [], seq: 2, since: '2026-12-15T00:00:03.000Z' }
  assert.deepEqual(spoken(n.announcements(world(sent))), [['later', 'failed', true]])
  quiet(n, world({ ...sent, seq: 3, since: '2026-12-15T00:00:04.000Z' }))
})

test('scheduled retry ignores other chats and stale or cancelled drafts', () => {
  const before = scheduled()
  before.state = 'failed'
  before.seq = 5
  const after = { ...before, since: '2026-12-15T00:00:02.000Z' }
  for (const t of [{ ...before, queue: [] }, { ...after, queue: [] }, { ...after, seq: 4 }, { ...after, chat: 'different' }]) {
    const n = new News()
    quiet(n, world(before))
    quiet(n, change(t))
  }
})

test('scheduled answer after a missed working state sounds once', () => {
  const n = new News(), old = world(scheduled()), answered = world(finished())
  quiet(n, old)
  assert.deepEqual(spoken(n.announcements(answered)), [['later', 'done', true]])
  quiet(n, answered)
  quiet(n, old)
  assert.deepEqual(spoken(n.announcements(answered)), [['later', 'done', false]])
  const restarted = new News()
  quiet(restarted, answered)
  quiet(restarted, change({ ...finished(), seq: 6 }))
})

test('reconnect keeps the notice but silences a repeated sound', () => {
  const n = new News(), working = task('a', 'working'), old = world(working), ask = asking('a', 'npm test')
  const first = (push: Push) => n.announcements(push).filter(n => n.kind !== 'over').map(n => n.first)
  quiet(n, old)
  assert.deepEqual(first(change(ask)), [true])
  n.announcements(old)
  assert.deepEqual(first(world(ask)), [false])
  assert.deepEqual(first(change(asking('a', 'npm run build'))), [true])
  for (const state of ['done', 'failed'] as const) {
    const result = { ...task('a', state), seq: 20 }
    assert.deepEqual(first(changes(update(result), update(working), update(result))), [true, false])
    n.announcements(old)
    assert.deepEqual(first(change({ ...result, seq: 21 })), [true])
  }
})

test('fast answers match only their own main turn across batches', () => {
  const a = { ...task('a', 'answered'), seq: 5 }, b = { ...task('b', 'ready'), chat: 'd', seq: 6 }
  const old = world({ ...a, seq: 0 }, { ...b, seq: 0 }), receipt = changes(done(a))
  const split = new News()
  quiet(split, old)
  quiet(split, receipt)
  quiet(split, change(b))
  assert.deepEqual(spoken(split.announcements(change(a))), [['a', 'done', true]])
  quiet(split, receipt)
  quiet(split, change(a))

  const reconnect = new News()
  quiet(reconnect, old)
  quiet(reconnect, receipt)
  quiet(reconnect, old)
  quiet(reconnect, change(a))
  quiet(reconnect, old)
  quiet(reconnect, receipt)
  quiet(reconnect, change({ ...a, chat: 'different' }))
  quiet(reconnect, old)
  quiet(reconnect, receipt)
  assert.deepEqual(reconnect.announcements(changes({ is: 'task_gone', id: 'a' })), [{ kind: 'over', task: 'a' }])
  quiet(reconnect, change({ ...a, seq: 0, put: { pinned: false, from: { agent: 'fake', folder: '', gone: false, on: false } } }))
  quiet(reconnect, change(a))

  const n = new News(), batch = changes(done(a), done(b), update(b), update(a))
  quiet(n, old)
  assert.deepEqual(spoken(n.announcements(batch)), [['b', 'done', true], ['a', 'done', true]])
  quiet(n, batch)
  quiet(n, old)
  assert.deepEqual(spoken(n.announcements(batch)), [['b', 'done', false], ['a', 'done', false]])
  const next = { ...a, seq: 6 }
  for (const event of [done(a), done({ ...next, chat: 'old-chat' }), done(next, 'helper')]) {
    quiet(n, world(a, b))
    quiet(n, changes(event, update(next)))
  }
})

test('importing a batch of old chats is not a batch of answers', () => {
  const n = new News(), old = task('old', 'answered')
  old.put.from = { agent: 'fake', folder: '', gone: false, on: false }
  const other = { ...old, id: 'other', chat: 'other-chat' }
  const batch = changes(update(old), update(other), update(task('live', 'done')))
  assert.deepEqual(spoken(n.announcements(batch)), [['live', 'done', true]])
  old.put.from.on = true
  quiet(n, change({ ...old, state: 'working' }))
  assert.deepEqual(spoken(n.announcements(change({ ...old, seq: 3 }))), [['old', 'done', true]])
})

test('old tasks do not allocate sound history', () => {
  const n = new News(), old = world(...Array.from({ length: 5000 }, (_, i) => task(String(i), 'done')))
  quiet(n, old)
  quiet(n, old)
  assert.equal(n.history.size, 0)
})

test('only news is told', () => {
  const n = new News()
  let list: string[] = []
  const count = waiting(tasks => { list = tasks.map(t => t.id) })
  const hear = (push: Push) => { count(push); return n.announcements(push) }
  assert.deepEqual(hear(world(task('a', 'ready'), task('b', 'working'))), [])
  assert.deepEqual(list, ['a'])
  assert.deepEqual(hear(change(task('b', 'working'))), [])
  const ask = asking('b', 'npm test')
  assert.deepEqual(hear(change(ask)), [{ kind: 'asked', task: 'b', title: 'task b', question: ask.question, answers: true, first: true }])
  assert.deepEqual(hear(change(ask)), [])
  assert.deepEqual(hear(change(asking('b', 'npm run build'))).map(n => n.kind), ['over', 'asked'])
  const over = { kind: 'over', task: 'b' }
  assert.deepEqual(hear(change(task('b', 'working'))), [over])
  assert.deepEqual(spoken(hear(change(task('b', 'ready')))), [['b', 'done', true]])
  const problem = { kind: 'other' as const, text: 'No connection.', detail: null }
  assert.deepEqual(hear(change({ ...task('b', 'failed'), problem })), [over,
    { kind: 'failed', task: 'b', title: 'task b', text: 'No connection.', first: true }])
  assert.equal(list.length, 2)
  const gone = { kind: 'over', task: 'a' }
  assert.deepEqual(hear(change({ ...task('a', 'ready'), deleted: 'x' })), [gone])
  assert.deepEqual(list, ['b'])
  assert.deepEqual(hear(world(task('b', 'working'), task('c', 'ready'))), [over, gone])
})

function run(id: string, state: AutoRun['state'], task: string | null, text: string): AutoRun {
  return { id, auto: 'x', task, began: '', ended: '', why: { is: 'time' }, late: null, state, text, detail: null,
    lines: { files: 0, added: 0, removed: 0 }, ms: 0, used: null, used_of: null, tokens: 0, skipped: 0, left: [], decided: 0, comments: [] }
}

function automation(runs: AutoRun[], paused: string | null = null): Automation {
  return {
    id: 'x', on: true, created: '', next: null, running: null, waiting: 0, fails: 0, paused, deleted: null, runs, github: null,
    plan: { name: 'Look <here>', project: 'p', text: 't', agent: 'fake', model: null, effort: null, setting: 'ask_me',
      starts: { on: 'hand' }, first: null, catch_up: true, limit: { minutes: null, percent: null }, pause_after: null, posts: false },
  }
}

test('an automation says what no task says', () => {
  const auto = (runs: AutoRun[], paused?: string) => changes({ is: 'auto', auto: automation(runs, paused) })
  const n = new News(), first = run('1', 'failed', null, 'Old')
  quiet(n, auto([first]))
  quiet(n, auto([first]))
  const told = n.announcements(auto([first, run('2', 'failed', null, 'Code 1')]))
  assert.deepEqual(told, [{ kind: 'automation', task: 'auto:x', title: 'Look <here>', text: 'Code 1', first: true }])
  assert.match(toast(words(told[0])!, false), /launch="open\|auto:x"/)

  const replay = new News(), before = auto([run('7', 'failed', 't', 'No')])
  const pause = (id: string) => auto([run(id, 'failed', 't', 'No')], 'It failed 3 times in a row, so Jetto switched it off, as you chose')
  const announced = (news: News, push: Push, first = true) =>
    assert.deepEqual(spoken(news.announcements(push)), [['auto:x', 'automation', first]])
  quiet(replay, before)
  announced(replay, pause('8'))
  quiet(replay, before)
  announced(replay, pause('8'), false)
  quiet(replay, before)
  announced(replay, pause('9'))

  const paused = (ids: string[], manual = false) => {
    const a = automation(ids.map(id => run(id, 'failed', id, 'No')), 'It failed once, so Jetto switched it off, as you chose')
    a.plan.starts = { on: 'time', every: { is: 'day', at: 480 } }
    a.plan.pause_after = 1
    a.on = false
    a.fails = manual ? 2 : 1
    if (manual) a.runs.at(-1)!.why = { is: 'hand' }
    const push = world()
    push.snapshot.autos.push(a)
    return push
  }
  const old = paused(['10']), fresh = paused(['10', '11']), missed = new News()
  quiet(missed, old)
  announced(missed, fresh)
  quiet(missed, fresh)
  quiet(missed, old)
  announced(missed, fresh, false)
  const unknown = new News()
  quiet(unknown, old)
  quiet(unknown, paused(['10', '12'], true))
  quiet(unknown, paused(['15']))
  const same = run('9', 'failed', 't', 'No')
  quiet(replay, auto([same]))
  announced(replay, auto([same], 'Check access'))
  quiet(n, auto([run('3', 'failed', 't', 'No')]))
  quiet(n, auto([run('4', 'stopped', 't', 'You stopped it')]))
  announced(n, auto([run('5', 'stopped', 't', 'Stopped at your limit of 5 minutes')]))
  const off = auto([run('6', 'failed', 't', 'No')], 'It failed 3 times')
  announced(n, off)
  quiet(n, off)
  quiet(n, changes({ is: 'auto_gone', id: 'x' }))
  assert.equal(n.history.size, 0)
})

test('work in your own folder is simply done', () => {
  const n = new News(), t = task('a', 'done')
  quiet(n, change(task('a', 'working')))
  t.lines.files = 3
  const said = n.announcements(change(t))
  assert.equal(said.length, 1)
  assert.match(toast(words(said[0])!, true), /Done: 3 files, \+/)
  waiting(() => assert.fail('The change is already in the folder.'))(change(t))
})

test('a finished chat names its agent', () => {
  const by = (agent: AgentKind, agents: AgentInfo[] = []) => {
    const n = new News()
    quiet(n, world({ ...task('a', 'working'), agent }))
    quiet(n, changes({ is: 'agents', agents }))
    const said = n.announcements(change({ ...task('a', 'answered'), agent }))
    return toast(words(said[0])!, true)
  }
  const own = 'acp:my-agent'
  for (const [kind, name] of [['claude', 'Claude'], ['codex', 'Codex'], ['opencode', 'OpenCode'], [own, 'My agent']] as const) {
    assert.ok(by(kind).includes('<text>' + name + ' answered</text>'))
  }
  const bob: AgentInfo = { kind: own, version: null, found: true, signed_in: null, models: [], limits: [], estimates: [],
    acp: { name: 'Bob <b>', command: null, on: true, trouble: null, asks_first: true, preset: null } }
  assert.match(by(own, [bob]), /<text>Bob &lt;b&gt; answered<\/text>/)
})
