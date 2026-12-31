import assert from 'node:assert/strict'
import { rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { fromPage, ours, pageAck } from '../src/contract.ts'
import { findEngine } from '../src/engine.ts'
import { frame, maxFrame, messages } from '../src/frames.ts'
import { Link } from '../src/link.ts'
import { News, type Notice } from '../src/news.ts'
import { open, replyId } from '../src/pipe.ts'
import { start } from '../src/process.ts'
import { hold, listen } from './listen.ts'
import { automation, change, changes, done, task, update, world } from './news-data.ts'

const greet = '{"t":"reply","id":0,"result":{"ok":{"is":"done"}}}'
const snapshot = '{"t":"snapshot","snapshot":{"projects":[],"tasks":[]}}'
const reply = (id: number) => `{"t":"reply","id":${id},"result":{"ok":{"is":"done"}}}`

test('messages cross every boundary, including a split UTF-8 character', async () => {
  const expected = [greet, snapshot, '文字', 'This is the last one.']
  const bytes = Buffer.concat(expected.map(frame))
  async function* pieces(size: number) {
    for (let n = 0; n < bytes.length; n += size) yield bytes.subarray(n, n + size)
  }
  for (const n of [1, 2, 3, 4, 5, 26, bytes.length]) {
    assert.deepEqual(await Array.fromAsync(messages(pieces(n))), expected)
  }
})

test('the pipe rejects a truncated, oversized or non-UTF-8 frame', async () => {
  const big = Buffer.alloc(4)
  big.writeUInt32LE(maxFrame + 1)
  for (const broken of [big, frame('no').subarray(0, 3), frame('no').subarray(0, 5), Buffer.from([1, 0, 0, 0, 255])]) {
    async function* stream() { yield broken }
    await assert.rejects(Array.fromAsync(messages(stream())))
  }
})

test('only the page numbers and commands are available to the page', () => {
  const call = (id: number | string, cmd = 'task.start') => JSON.stringify({ id, cmd, args: {} })
  for (const bad of [null, {}, 'null', 'bad', call('1'), call(0), call(-1), call(1.5), call(ours), call(pageAck), call(1, 'hello'), call(5, 'page.done')]) {
    assert.ok(!fromPage(bad))
  }
  for (const id of [1, ours - 1]) assert.ok(fromPage(call(id)))
  for (const id of [0, 1234, ours, pageAck]) assert.equal(replyId(reply(id)), id)
  assert.equal(replyId('{"t":"changes","changes":[]}'), undefined)
})

test('a missing engine, a stalled hello and a refusal are distinct', { timeout: 5000 }, async t => {
  let stalls = true
  const { data } = await listen(t, socket => socket.once('data', () => {
    if (!stalls) socket.end(frame('{"t":"reply","id":0,"result":{"err":{"text":"Different versions."}}}'))
  }))
  assert.equal(await open(data, 40), "Jetto's engine doesn't answer.")
  stalls = false
  assert.equal(await open(data), 'Different versions.')
  const cancel = new AbortController()
  let reason: string | undefined
  await findEngine(data, cancel.signal, {
    version: '0.2.0', problem: text => { reason = text; cancel.abort() }, begin: () => assert.fail('An engine answered.'),
  })
  assert.equal(reason, 'Different versions.')
  rmSync(join(data, 'engine.address'))
  assert.equal(await open(data), null)
})

test('an engine that fails to start is the end of a start, but an open window tries again', { timeout: 10_000 }, async t => {
  const { data, address } = await listen(t, socket => socket.once('data', () => socket.write(frame(greet))))
  rmSync(join(data, 'engine.address'))
  const { signal } = new AbortController(), problems: string[] = []
  let starts = 0
  const options = {
    version: '0.2.0', problem: (text: string) => problems.push(text),
    begin: () => {
      if (++starts === 3) address('second')
      return start(process.execPath, ['-e', `process.exit(${starts === 3 ? 0 : 1})`], { stdio: 'ignore' })
    },
  }
  await assert.rejects(findEngine(data, signal, options), /couldn't start/)
  assert.equal(starts, 1)
  const pipe = await findEngine(data, signal, { ...options, again: true })
  assert.ok(pipe)
  pipe.socket.destroy()
  assert.equal(starts, 3)
  assert.deepEqual(problems, [])
})

test('after the last word another page does not look for the engine again', { timeout: 5000 }, async t => {
  const { data } = await listen(t, () => assert.fail('This data is not for this version.'))
  writeFileSync(join(data, 'format.json'), '{"format":3}')
  const said: string[] = []
  const link = new Link(data, '0.2.0', assert.fail, e => said.push(e.message))
  link.attach(assert.fail)
  while (!said.length) await wait(5, undefined, { signal: t.signal })
  assert.ok(link.over)
  link.close()
  link.attach(assert.fail)
  await wait(100)
  assert.equal(said.length, 1)
  link.close()
})

test('a page that stops during a backup does not take the reason along, and no second engine tries', { timeout: 10_000 }, async t => {
  const { data } = await listen(t, () => assert.fail('No engine answers here.'))
  rmSync(join(data, 'engine.address'))
  const note = join(data, 'backup-needed.txt'), said: string[] = []
  writeFileSync(note, 'From an earlier day.')
  let starts = 0
  const link = new Link(data, '0.2.0', assert.fail, e => said.push(e.message), () => {
    starts++
    return start(process.execPath, ['-e', ''], { stdio: 'ignore' })
  })
  while (!starts) await wait(5, undefined, { signal: t.signal })
  // The engine is at work when the page stops and the next one attaches.
  const release = await hold(data)
  link.close()
  link.attach(assert.fail)
  await wait(100)
  writeFileSync(note, 'The disk is full.')
  await release()
  while (!said.length && starts < 2) await wait(5, undefined, { signal: t.signal })
  link.close()
  assert.equal(starts, 1)
  assert.equal(said.length, 1)
  assert.match(said[0], /^The disk is full\./)
})

test('hello uses version two and reads the secret again for each connection', { timeout: 5000 }, async t => {
  const keys: string[] = []
  const { data, address } = await listen(t, async socket => {
    const first = await messages(socket).next()
    assert.ok(!first.done)
    const hello = JSON.parse(first.value)
    assert.equal(hello.id, 0)
    assert.equal(hello.cmd, 'hello')
    assert.equal(hello.args.v, 2)
    keys.push(hello.args.secret)
    socket.end(Buffer.concat([frame(greet), frame(snapshot)]))
  })
  for (const key of ['first', 'second']) {
    address(key)
    const pipe = await open(data)
    assert.ok(pipe && typeof pipe !== 'string')
    assert.deepEqual(await Array.fromAsync(pipe.incoming), [snapshot])
  }
  assert.deepEqual(keys, ['first', 'second'])
})

test('an engine that ends after hello hands unsent requests to the next one after its snapshot', { timeout: 5000 }, async t => {
  let connections = 0
  const sent: number[] = []
  const { data } = await listen(t, async socket => {
    const number = ++connections
    for await (const json of messages(socket)) {
      const request = JSON.parse(json)
      if (request.cmd === 'hello') {
        if (number === 1) socket.end(frame(greet))
        else socket.write(Buffer.concat([frame(greet), frame(snapshot)]))
      } else {
        sent.push(number)
        if (number > 1) socket.write(frame(reply(request.id)))
      }
    }
  })
  const received: string[] = [], problems: string[] = []
  const link = new Link(data, '0.2.0', text => problems.push(text))
  try {
    link.attach(text => received.push(text))
    link.send(JSON.stringify({ id: 3, cmd: 'git.check', args: {} }))
    while (!sent.length) await wait(5, undefined, { signal: t.signal })
    assert.deepEqual(sent, [2])
    while (received.length < 2) await wait(5, undefined, { signal: t.signal })
    link.send(JSON.stringify({ id: 4, cmd: 'git.check', args: {} }))
    while (received.length < 3) await wait(5, undefined, { signal: t.signal })
    assert.deepEqual(received, [snapshot, reply(3), reply(4)])
    assert.deepEqual(sent, [2, 2])
    assert.deepEqual(problems, [])
  } finally { link.close() }
})

test('an early snapshot comes first, in order, also after another attach. Private replies stay on their pipe', { timeout: 5000 }, async t => {
  const page = '{"t":"page","id":"A","task":"a","project":"","what":{"do":"read"}}'
  let calls = 0
  const sent: { id: number; cmd: string; args: { id: string } }[] = []
  const { data } = await listen(t, async socket => {
    for await (const request of messages(socket)) {
      const call = JSON.parse(request)
      if (call.cmd === 'hello') {
        calls++
        socket.write(Buffer.concat([greet, snapshot, reply(ours), page, reply(pageAck), reply(calls)].map(frame)))
      } else sent.push(call)
    }
  })
  const received: string[] = [], problems: string[] = []
  const link = new Link(data, '0.2.0', text => problems.push(text))
  try {
    while (!calls) await wait(5, undefined, { signal: t.signal })
    assert.equal(received.length, 0)
    for (let i = 1; i <= 2; i++) {
      link.attach(text => received.push(text))
      link.send(JSON.stringify({ id: ours, cmd: 'task.start', args: {} }))
      link.send(JSON.stringify({ id: 7, cmd: 'git.check', args: {} }))
      while (received.length < 2 || sent.length < 2) await wait(5, undefined, { signal: t.signal })
      assert.deepEqual(received.splice(0), [snapshot, reply(i)])
      const requests = sent.splice(0)
      assert.deepEqual(requests.map(r => r.id).sort(), [7, pageAck])
      assert.equal(requests.find(r => r.cmd === 'page.done')?.args.id, 'A')
    }
    assert.equal(calls, 2)
    assert.deepEqual(problems, [])
  } finally { link.close() }
})

test('two windows can use the same request number. Closing one leaves the other connected', { timeout: 5000 }, async t => {
  let hellos = 0
  const { data } = await listen(t, async socket => {
    for await (const request of messages(socket)) {
      const { cmd, id, args } = JSON.parse(request)
      if (cmd === 'hello') {
        hellos++
        socket.write(Buffer.concat([frame(greet), frame(snapshot)]))
      } else socket.write(frame(JSON.stringify({ t: 'reply', id, result: { ok: args } })))
    }
  })
  const problems: string[] = [], a: string[] = [], b: string[] = []
  const main = new Link(data, '0.2.0', text => problems.push(text)), chat = main.other()
  const request = (link: Link, id: number, text: string) => link.send(JSON.stringify({ id, cmd: 'git.check', args: { text } }))
  try {
    assert.equal(main.quitting, chat.quitting)
    main.attach(text => a.push(text))
    chat.attach(text => b.push(text))
    request(main, 1, 'apple')
    request(chat, 1, 'pear')
    while (a.length < 2 || b.length < 2) await wait(5, undefined, { signal: t.signal })
    chat.close()
    request(main, 2, 'plum')
    while (a.length < 3) await wait(5, undefined, { signal: t.signal })
    assert.equal(hellos, 2)
    assert.equal(a[0], snapshot)
    assert.equal(b[0], snapshot)
    assert.deepEqual(a.slice(1).map(s => JSON.parse(s).result.ok.text), ['apple', 'plum'])
    assert.deepEqual(b.slice(1).map(s => JSON.parse(s).result.ok.text), ['pear'])
    assert.deepEqual(problems, [])
  } finally { chat.close(); main.close() }
})

test('each lost request gets one reply before the next snapshot and none is sent again', { timeout: 5000 }, async t => {
  let connections = 0
  const sent: number[][] = []
  const { data } = await listen(t, async socket => {
    const calls: number[] = []
    sent.push(calls)
    for await (const json of messages(socket)) {
      const { cmd, id } = JSON.parse(json)
      if (cmd === 'hello') {
        connections++
        socket.write(Buffer.concat([greet, snapshot].map(frame)))
      } else {
        calls.push(id)
        if (id === 42 || id === 44) socket.write(frame(reply(id)))
        if (id === 43) socket.end(frame(reply(ours)))
      }
    }
  })
  const received: string[] = []
  const link = new Link(data, '0.2.0', assert.fail)
  const send = (id: number) => link.send(JSON.stringify({ cmd: 'git.check', args: {}, id }))
  try {
    link.attach(json => received.push(json))
    send(41)
    while (!received.length) await wait(5, undefined, { signal: t.signal })
    send(42)
    send(43)
    while (connections < 2 || received.at(-1) !== snapshot) await wait(5, undefined, { signal: t.signal })
    send(44)
    while (received.at(-1) !== reply(44)) await wait(5, undefined, { signal: t.signal })
    const restarted = (id: number) => ({ t: 'reply', id, result: { err: {
      kind: 'engine_restarted', text: "Jetto's engine was restarted before this was done. Try it again.", detail: null,
    } } })
    assert.deepEqual(received.map(s => JSON.parse(s)), [
      JSON.parse(snapshot), JSON.parse(reply(42)), restarted(41), restarted(43), JSON.parse(snapshot), JSON.parse(reply(44)),
    ])
    assert.deepEqual(sent, [[41, 42, 43], [44]])
  } finally { link.close() }
})

test('a timed out quit cannot stop the next engine. Reconnecting waits for Cancel', { timeout: 5000 }, async t => {
  const commands: string[] = []
  let connections = 0
  const { data } = await listen(t, async socket => {
    connections++
    for await (const json of messages(socket)) {
      const { cmd, id } = JSON.parse(json)
      if (cmd === 'hello') socket.write(Buffer.concat([frame(greet), frame(snapshot)]))
      else {
        commands.push(cmd)
        if (cmd === 'engine.stopForUpdate') assert.ok(id >= ours)
        if (commands.length === 2) socket.end(frame(reply(ours)))
        if (commands.length === 3) socket.write(frame(reply(id)))
      }
    }
  })
  const received: string[] = []
  const link = new Link(data, '0.2.0', assert.fail)
  try {
    link.attach(text => received.push(text))
    while (!received.length) await wait(5, undefined, { signal: t.signal })
    const cancel = link.quitting.claim()!
    assert.equal(await link.stopEngine('engine.stopForUpdate', 15), undefined)
    link.send(JSON.stringify({ cmd: 'git.check', args: {}, id: 1 }))
    while (received.length < 2) await wait(5, undefined, { signal: t.signal })
    assert.equal(await link.stopEngine('engine.stopForUpdate', 15), undefined)
    assert.equal(JSON.parse(received[1]).result.err.kind, 'engine_restarted')
    assert.equal(connections, 1)
    cancel()
    while (received.length < 3) await wait(5, undefined, { signal: t.signal })
    assert.deepEqual(commands, ['engine.stopForUpdate', 'git.check'])
    assert.deepEqual(await link.stopEngine(), { ok: { is: 'done' } })
    assert.equal(connections, 2)
    assert.equal(received.length, 3, 'the page heard neither private reply')
  } finally { link.close() }
})

test('Quit waits for the address of a live engine but never resends a stop on a broken pipe', { timeout: 5000 }, async t => {
  const calls: string[] = []
  const { data, address } = await listen(t, async socket => {
    for await (const json of messages(socket)) {
      const { cmd } = JSON.parse(json)
      calls.push(cmd)
      if (cmd === 'hello') socket.write(Buffer.concat([frame(greet), frame(snapshot)]))
      else socket.end()
    }
  })
  rmSync(join(data, 'engine.address'))
  const release = await hold(data)
  const link = new Link(data, '0.2.0', assert.fail, assert.fail, () => assert.fail('Quit started an engine'))
  const cancel = link.quitting.claim()!
  try {
    try {
      const waiting = link.stopEngine('engine.stopForUpdate', 1500)
      address('first')
      assert.equal(await waiting, undefined)
      assert.deepEqual(calls, ['hello', 'engine.stopForUpdate'])
    } finally { await release() }
    assert.equal(await link.stopEngine(), undefined)
    assert.equal(calls.length, 2, 'without an engine the stale address is left alone')
  } finally { link.close(); cancel() }
})

test('a check for updates and a stop can be answered in either order and neither reaches the page', { timeout: 5000 }, async t => {
  const calm = { works: ['Work'], waits: [], runs: [], soon: false }
  const { data } = await listen(t, async socket => {
    let checked
    for await (const json of messages(socket)) {
      const { cmd, id } = JSON.parse(json)
      if (cmd === 'hello') socket.write(Buffer.concat([frame(greet), frame(snapshot)]))
      if (cmd === 'engine.calm') checked = id
      if (cmd === 'engine.stopForUpdate') {
        assert.ok(checked >= ours && checked !== id)
        socket.write(frame(reply(id)))
        socket.write(frame(JSON.stringify({ t: 'reply', id: checked, result: { ok: { is: 'calm', calm } } })))
      }
    }
  })
  const link = new Link(data, '0.2.0', assert.fail), heard: string[] = []
  try {
    assert.equal(await link.calm(), undefined)
    link.attach(text => heard.push(text))
    while (!heard.length) await wait(5, undefined, { signal: t.signal })
    assert.deepEqual(await Promise.all([link.calm(), link.stopEngine()]), [calm, { ok: { is: 'done' } }])
    assert.equal(await link.calm(20), undefined)
    const pending = link.calm()
    link.close()
    assert.equal(await pending, undefined)
    assert.deepEqual(heard, [snapshot])
  } finally { link.close() }
})

test('the first list and project or task changes teach the window where files are', { timeout: 5000 }, async t => {
  const list = { t: 'snapshot', snapshot: { projects: [{ id: 'p', folder: 'garden' }], tasks: [{ id: 'T1', folder: 'work' }] } }
  const change = (...changes: object[]) => JSON.stringify({ t: 'changes', changes })
  const lines = [
    JSON.stringify(list),
    change({ is: 'project_gone', id: 'p' }),
    change({ is: 'project', project: { id: 'q', folder: 'market' } }),
    change({ is: 'task', task: { id: 'T1', folder: 'shop' } }),
    change({ is: 'task_gone', id: 'T1' }),
    JSON.stringify(list),
  ]
  const { data } = await listen(t, socket => socket.once('data', () => {
    socket.write(Buffer.concat([greet, ...lines].map(frame)))
  }))
  const link = new Link(data, '0.2.0', assert.fail)
  try {
    const { folders } = link, seen: unknown[] = []
    link.attach(() => seen.push([folders.project('p'), folders.project('q'), folders.task('T1')]))
    while (seen.length < lines.length) await wait(5, undefined, { signal: t.signal })
    assert.deepEqual(seen, [
      ['garden', undefined, 'work'], [undefined, undefined, 'work'], [undefined, 'market', 'work'],
      [undefined, 'market', 'shop'], [undefined, 'market', join(data, 'copies', 'T1')], ['garden', undefined, 'work'],
    ])
    assert.equal(folders.task('T2'), join(data, 'copies', 'T2'))
    assert.equal(folders.task('../T1'), undefined)
  } finally { link.close() }
})

test('automation changes reach desktop notifications without a task', { timeout: 5000 }, async t => {
  const pushes = [world(), changes({ is: 'agents', agents: [] }), changes({ is: 'auto', auto: automation([]) }),
    changes({ is: 'auto', auto: automation([], 'Paused') }), changes({ is: 'auto_gone', id: 'x' })]
  const lines = pushes.map(push => JSON.stringify(push))
  const { data } = await listen(t, socket => socket.once('data', () => socket.write(Buffer.concat([greet, ...lines].map(frame)))))
  const link = new Link(data, '0.2.0', assert.fail)
  const news = new News(), observed: unknown[] = [], said: Notice[] = [], page: string[] = []
  try {
    link.observe = push => { observed.push(push); said.push(...news.announcements(push)) }
    link.attach(text => page.push(text))
    while (page.length < lines.length) await wait(5, undefined, { signal: t.signal })
    assert.deepEqual(page, lines)
    assert.deepEqual(observed, pushes)
    assert.deepEqual(said, [{ kind: 'automation', task: 'auto:x', title: 'Look <here>', text: 'Paused', first: true }])
  } finally { link.close() }
})

test('only the main pipe announces quick answers after reconnect', { timeout: 5000 }, async t => {
  const answered = (id: string, seq: number) => ({ ...task(id, 'answered'), chat: id, seq })
  const list = world(answered('a', 1), answered('b', 1)), a = answered('a', 4), b = answered('b', 4)
  const both = changes(done(a), update(a))
  // The first receipt crosses alone. After a reconnect B has exactly the same sequence as the replay of A.
  const lines = [list, changes(done(a)), change(a), both, list, both, changes(done(b), update(b))].map(p => JSON.stringify(p))
  const { data } = await listen(t, socket => socket.once('data', () => socket.write(Buffer.concat([greet, ...lines].map(frame)))))
  const main = new Link(data, '0.2.0', assert.fail), chat = main.other()
  const news = new News(), said: Notice[] = [], page: string[] = []
  try {
    main.observe = push => said.push(...news.announcements(push))
    chat.attach(text => page.push(text))
    while (page.length < lines.length) await wait(5, undefined, { signal: t.signal })
    assert.deepEqual(page.splice(0), lines)
    assert.equal(said.length, 0)
    for (const first of [true, false]) {
      main.attach(text => page.push(text))
      while (page.length < lines.length) await wait(5, undefined, { signal: t.signal })
      assert.deepEqual(page.splice(0), lines)
      assert.deepEqual(said.splice(0).map(n => [n.task, n.kind, n.kind !== 'over' && n.first]),
        [['a', 'done', first], ['a', 'done', false], ['b', 'done', first]])
    }
  } finally { chat.close(); main.close() }
})

test('answering uses private numbers and the same pipe keeps reading without a page', { timeout: 5000 }, async t => {
  const sent: unknown[] = [], page: string[] = [], observed: unknown[] = []
  let connections = 0
  const { data } = await listen(t, async socket => {
    connections++
    for await (const request of messages(socket)) {
      const call = JSON.parse(request)
      if (call.cmd === 'hello') socket.write(Buffer.concat([greet, snapshot].map(frame)))
      else {
        sent.push(call)
        socket.write(Buffer.concat([reply(call.id), JSON.stringify(change(task('a', 'answered')))].map(frame)))
      }
    }
  })
  const link = new Link(data, '0.2.0', assert.fail)
  try {
    link.observe = push => observed.push(push)
    link.attach(text => page.push(text))
    link.answer('a', 'old', 'allow')
    while (observed.length < 2) await wait(5, undefined, { signal: t.signal })
    link.withoutPage()
    link.send(JSON.stringify({ id: 7, cmd: 'git.check', args: {} }))
    link.answer('a', 'new', 'deny')
    while (observed.length < 3) await wait(5, undefined, { signal: t.signal })
    assert.equal(connections, 1)
    assert.deepEqual(sent, [
      { cmd: 'task.answer', id: ours, args: { task: 'a', question: 'old', given: [{ answers: ['allow'], text: null }] } },
      { cmd: 'task.answer', id: ours + 1, args: { task: 'a', question: 'new', given: [{ answers: ['deny'], text: null }] } },
    ])
    assert.deepEqual(page, [snapshot, JSON.stringify(change(task('a', 'answered')))])
  } finally { link.close() }
})

test('a page uses the folder on the asking pipe and a late answer cannot cross a reconnect', { timeout: 10_000 }, async t => {
  const sent: [number, string, number][] = [], seen: string[] = [], connections: AbortSignal[] = []
  const requests: ((id: string) => void)[] = []
  let count = 0
  const { data } = await listen(t, async socket => {
    const pipe = ++count
    for await (const message of messages(socket)) {
      const { id, cmd, args } = JSON.parse(message)
      if (cmd === 'hello') {
        socket.write(Buffer.concat([frame(greet), frame(snapshot)]))
        requests.push(id => {
          const task = { id: 'T', project: '', folder: join(data, 'chats made', 'Shop') }
          const change = { t: 'changes', changes: [{ is: 'task', task }] }
          const page = { t: 'page', id, task: 'T', project: '', what: { do: 'read' } }
          socket.write(Buffer.concat([change, page].map(x => frame(JSON.stringify(x)))))
        })
      } else if (cmd === 'page.done') {
        assert.equal(args.said.line, 'Opened.')
        sent.push([pipe, args.id, id])
        socket.write(frame(reply(id)))
      }
    }
  })
  const main = new Link(data, '0.2.0', assert.fail)
  const { promise, resolve } = Promise.withResolvers<void>()
  const until = async (ready: () => boolean) => { while (!ready()) await wait(5, undefined, { signal: t.signal }) }
  const hear = (text: string) => seen.push(JSON.parse(text).t)
  main.attach(hear)
  await until(() => seen.length === 1)
  const chat = main.other()
  try {
    for (const link of [main, chat]) link.page = async ({ id, task }, signal) => {
      connections.push(signal)
      assert.equal(link.folders.task(task), join(data, 'chats made', 'Shop'))
      if (id === 'late') await promise
      return { ok: true, line: 'Opened.', text: '', url: '', picture: null }
    }
    chat.attach(hear)
    await until(() => seen.length === 2)
    requests[1]('a')
    await until(() => sent.length === 1)
    assert.equal(main.folders.task('T'), join(data, 'copies', 'T'))
    assert.equal(chat.folders.task('../T'), undefined)
    requests[1]('late')
    await until(() => connections.length === 2)
    assert.equal(connections[1].aborted, false)
    chat.attach(hear)
    await until(() => seen.filter(is => is === 'snapshot').length === 3)
    assert.ok(connections[1].aborted)
    resolve()
    requests[0]('b')
    await until(() => sent.length >= 2)
    requests[2]('c')
    await until(() => sent.length >= 3)
    assert.deepEqual(sent, [[2, 'a', pageAck], [1, 'b', pageAck], [3, 'c', pageAck]])
    assert.deepEqual(connections.map(s => s.aborted), [true, true, false, false])
    assert.deepEqual(seen, ['snapshot', 'snapshot', 'changes', 'changes', 'snapshot', 'changes', 'changes'])
  } finally { resolve(); main.close(); chat.close() }
})
