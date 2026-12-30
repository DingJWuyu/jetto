import assert from 'node:assert/strict'
import { ChildProcess } from 'node:child_process'
import { once } from 'node:events'
import { closeSync, constants, existsSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import type { Socket } from 'node:net'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { ours } from '../src/contract.ts'
import { findEngine } from '../src/engine.ts'
import { frame, messages } from '../src/frames.ts'
import { engineLives } from '../src/locks.ts'
import { madeRoom, version, whileOlder } from '../src/old-engine.ts'
import { open } from '../src/pipe.ts'
import { start } from '../src/process.ts'
import { Pending } from '../src/quitting.ts'
import { listen } from './listen.ts'

const mine = '0.1.3'
const done = { ok: { is: 'done' } }
const reply = (id: number, result: unknown) => frame(JSON.stringify({ t: 'reply', id, result }))
const snapshot = '{"t":"snapshot","snapshot":{"tasks":[]}}'

// Use a real lock. On Linux /proc/locks must be able to find the process that took it.
async function hold(data: string) {
  const file = join(data, 'engine.lock')
  if (process.platform === 'linux') {
    const lock = start('flock', [file, 'cat'], { stdio: 'pipe' })
    const closed = once(lock, 'close')
    lock.stdin!.write('ready')
    await once(lock.stdout!, 'data')
    return async () => { lock.stdin!.end(); await closed }
  }
  const exclusive = process.platform === 'darwin' ? 0x20 | constants.O_NONBLOCK : 0x10000000
  const fd = openSync(file, constants.O_CREAT | constants.O_RDWR | exclusive, 0o600)
  return async () => closeSync(fd)
}

async function pretend(t: TestContext) {
  const sockets = new Set<Socket>()
  const state = {
    came: 0, asked: 0, stops: 0, refuses: false, stays: false, silent: false,
    calm: { works: [] as string[], runs: [] as string[], waits: [] as string[], soon: false },
  }
  let release: (() => Promise<void>) | undefined
  async function end() {
    if (release) {
      const drop = release
      release = undefined
      await drop()
    }
    for (const socket of sockets) socket.end()
  }
  t.after(end)
  const { data } = await listen(t, async socket => {
    state.came++
    sockets.add(socket)
    socket.once('close', () => sockets.delete(socket))
    for await (const line of messages(socket)) {
      const { id, cmd } = JSON.parse(line)
      if (cmd === 'hello') {
        socket.write(Buffer.concat([reply(0, done), frame(snapshot)]))
        continue
      }
      if (cmd === 'git.check') { socket.write(reply(id, done)); continue }
      assert.ok(id >= ours)
      const changes = frame('{"t":"changes","changes":[]}')
      if (cmd === 'engine.calm') {
        state.asked++
        if (!state.silent) socket.write(Buffer.concat([changes, reply(id + 1, done), reply(id, { ok: { is: 'calm', calm: state.calm } })]))
        continue
      }
      assert.equal(cmd, 'engine.stopForUpdate')
      state.stops++
      const refusal = { err: { kind: 'other', text: 'Still working.', detail: null } }
      socket.write(Buffer.concat([changes, reply(id, state.refuses ? refusal : done)]))
      if (!state.refuses && !state.stays) {
        await wait(40)
        rmSync(join(data, 'engine.address'))
        await end()
        return
      }
    }
  })
  const marker = join(data, 'format.json')
  writeFileSync(marker, '{"format":2,"by":"0.1.2"}')
  release = await hold(data)
  assert.ok(engineLives(data))
  return { data, marker, state, end }
}

async function page(data: string) {
  const pipe = await open(data)
  assert.ok(pipe && typeof pipe !== 'string')
  assert.equal((await pipe.incoming.next()).value, snapshot)
  return pipe
}

test('an idle older engine agrees on a separate pipe and releases the data before the next start', { timeout: 5000 }, async t => {
  const { data, state } = await pretend(t)
  state.calm.waits = ['This message is saved.']
  const quit = new AbortController()
  let starts = 0
  await findEngine(data, quit.signal, {
    version: mine, problem: assert.fail,
    begin: () => {
      assert.equal(engineLives(data), false)
      assert.equal(existsSync(join(data, 'engine.address')), false)
      starts++
      quit.abort()
      return new ChildProcess()
    },
  })
  assert.deepEqual([state.came, state.asked, state.stops, starts], [2, 1, 1, 1])
})

test('a busy engine serves the page until it agrees to stop on a later check', { timeout: 5000 }, async t => {
  const { data, state } = await pretend(t)
  state.calm.works.push('Fix the total')
  const pipe = await page(data)
  assert.equal(await madeRoom(data, mine, t.signal), false)
  whileOlder(data, mine, pipe.socket, t.signal, undefined, 15)
  while (state.asked < 3) await wait(5, undefined, { signal: t.signal })
  assert.ok(engineLives(data))
  assert.equal(state.stops, 0)
  pipe.socket.write(frame('{"id":7,"cmd":"git.check","args":{}}'))
  assert.equal(JSON.parse((await pipe.incoming.next()).value!).id, 7)
  state.calm.works.length = 0
  assert.equal((await pipe.incoming.next()).done, true)
  assert.equal(engineLives(data), false)
  assert.equal(state.stops, 1)
})

test('a refusal counts even if the engine just said it was calm', { timeout: 5000 }, async t => {
  const { data, state } = await pretend(t)
  state.refuses = true
  assert.equal(await madeRoom(data, mine, t.signal), false)
  assert.equal(state.stops, 1)
  assert.ok(engineLives(data))
  ;(await page(data)).socket.destroy()
})

test('an engine that agreed but still answers is used', { timeout: 10_000 }, async t => {
  const { data, state } = await pretend(t)
  state.stays = true
  assert.equal(await madeRoom(data, mine, t.signal), false)
  assert.equal(state.stops, 1)
  assert.equal(state.came, 2)
  assert.ok(engineLives(data))
})

test('a running program, an automation due soon or an incomplete answer rules out a stop', { timeout: 5000 }, async t => {
  const { data, state } = await pretend(t)
  state.calm.runs.push('Web server')
  assert.equal(await madeRoom(data, mine, t.signal), false)
  state.calm.runs.length = 0
  state.calm.soon = true
  assert.equal(await madeRoom(data, mine, t.signal), false)
  Reflect.deleteProperty(state.calm, 'soon')
  assert.equal(await madeRoom(data, mine, t.signal), false)
  assert.equal(state.stops, 0)
  assert.ok(engineLives(data))
})

test('the same, a newer or an unknown version is left alone, now and later', { timeout: 5000 }, async t => {
  const { data, marker, state } = await pretend(t)
  const pipe = await page(data)
  for (const by of [mine, '0.1.4', '0.1.10', '1.0.0', undefined, 'future', '0.1.1-rc', 3]) {
    writeFileSync(marker, JSON.stringify({ format: 2, by }))
    assert.equal(await madeRoom(data, mine, t.signal), false)
    whileOlder(data, mine, pipe.socket, t.signal, undefined, 1)
  }
  writeFileSync(marker, '{')
  assert.equal(await madeRoom(data, mine, t.signal), false)
  rmSync(marker)
  assert.equal(await madeRoom(data, mine, t.signal), false)
  await wait(20)
  assert.equal(state.came, 1)
  assert.ok(engineLives(data))
  pipe.socket.destroy()
})

test('a page that leaves cancels a pending question without asking the engine to end', { timeout: 5000 }, async t => {
  const { data, state } = await pretend(t)
  state.silent = true
  const quit = new AbortController()
  const decision = madeRoom(data, mine, quit.signal)
  while (!state.asked) await wait(5, undefined, { signal: t.signal })
  quit.abort()
  assert.equal(await decision, false)
  assert.equal(state.stops, 0)
  assert.ok(engineLives(data))
})

test('a version marker without a running engine has nobody to ask', async t => {
  const { data, end, state } = await pretend(t)
  await end()
  rmSync(join(data, 'engine.address'))
  assert.equal(engineLives(data), false)
  assert.equal(await madeRoom(data, mine, t.signal), false)
  assert.equal(state.came, 0)
})

test('the version in the window package can be compared as three numbers', () => {
  const manifest = readFileSync(new URL('../../../Cargo.toml', import.meta.url), 'utf8')
  assert.ok(version(/^version = "([^"]+)"/m.exec(manifest)?.[1]))
  assert.deepEqual(version('1.09.123456'), [1, 9, 123456])
  for (const bad of ['0.1', '1..2', '1.2.3.4', '-1.1.1', '1234567.0.0', '1.2.3\n']) assert.equal(version(bad), undefined)
})

test('an older engine gets no further questions while Quit waits for an answer', { timeout: 5000 }, async t => {
  const { data, state } = await pretend(t)
  const pipe = await page(data), decision = new Pending(), cancel = decision.claim()!
  try {
    whileOlder(data, mine, pipe.socket, t.signal, decision, 10)
    assert.equal(await madeRoom(data, mine, t.signal, decision), false)
    await wait(40)
    assert.equal(state.asked, 0)
    cancel()
    assert.equal((await pipe.incoming.next()).done, true)
    assert.equal(state.asked, 1)
    assert.equal(state.stops, 1)
  } finally { pipe.socket.destroy() }
})
