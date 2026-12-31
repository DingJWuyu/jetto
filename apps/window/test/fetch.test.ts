import type { ClientRequest, ClientRequestConstructorOptions } from 'electron'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { Readable } from 'node:stream'
import { setImmediate as turn } from 'node:timers/promises'
import { test } from 'node:test'
import { requests } from '../src/fetch.ts'

const address = 'https://versions.invalid/list.txt'

function connection(take = (_bytes: Buffer) => {}) {
  const reply = Object.assign(new Readable({ read() {} }), { statusCode: 200 })
  const request = Object.assign(new EventEmitter(), {
    redirects: 0, stopped: 0,
    end() { request.emit('close') }, // The writable side can close before any response.
    followRedirect() { this.redirects++ },
    abort() { this.stopped++ },
  })
  let asked: ClientRequestConstructorOptions | undefined
  const abort = new AbortController()
  const start = (url = address, test = false) => requests(options => {
    asked = options
    return request as unknown as ClientRequest
  }, test)(url, take, abort.signal)
  return {
    start, request, reply, abort, asked: () => asked,
    redirect(to = address) { request.emit('redirect', 302, 'GET', to, {}) },
    answer(code = 200) { reply.statusCode = code; request.emit('response', reply) },
  }
}

test('only HTTPS, a bare address and nothing of the user', async () => {
  const chunks: string[] = [], c = connection(bytes => chunks.push(bytes.toString()))
  const result = c.start(address + '?q=1#fragment')
  assert.deepEqual(c.asked(), {
    url: address, headers: { 'User-Agent': 'Jetto' }, credentials: 'omit', redirect: 'manual', cache: 'no-store',
  })
  c.answer()
  for (const part of ['he', 'llo']) c.reply.push(Buffer.from(part))
  c.reply.push(null)
  await result
  assert.equal(chunks.join(''), 'hello')
  assert.equal(c.request.stopped, 0)
  for (const bad of ['relative', 'https://user@versions.invalid/', 'file:///tmp/x', 'http://versions.invalid/', 'http://localhost:8/']) {
    const c = connection()
    await assert.rejects(c.start(bad, true), { kind: 'broken' })
    assert.equal(c.asked(), undefined)
  }
  const local = 'http://127.0.0.1:8/list.txt'
  await assert.rejects(connection().start(local), { kind: 'broken' })
  const localTest = connection(), allowed = localTest.start(local, true)
  localTest.answer()
  localTest.reply.push(null)
  await allowed
  assert.equal(localTest.asked()?.url, local)
})

test('a consumed block releases its storage and leaves neighbouring bytes alone', async () => {
  const chunks: string[] = [], c = connection(bytes => chunks.push(bytes.toString()))
  const result = c.start()
  c.answer()
  const first = Buffer.alloc(3, 'a'), shared = Buffer.alloc(8, 'b')
  c.reply.push(first)
  await turn()
  assert.equal(first.buffer.byteLength, 0)
  c.reply.push(shared.subarray(0, 3))
  await turn()
  assert.equal(shared.toString(), 'bbbbbbbb')
  c.reply.push(null)
  await result
  assert.deepEqual(chunks, ['aaa', 'bbb'])
})

test('only the first ten redirects are followed, all to HTTPS', async () => {
  const c = connection(), ok = c.start()
  for (let n = 0; n < 10; n++) c.redirect('https://files.invalid/file?expires=123')
  assert.equal(c.request.redirects, 10)
  c.answer()
  c.reply.push(null)
  await ok
  for (const to of ['http://127.0.0.1:8/other', 'https://user@files.invalid/', 'file:///tmp/x', 'other', address]) {
    const c = connection(), stopped = c.start('http://127.0.0.1:8/list.txt', true)
    if (to === address) for (let n = 0; n < 10; n++) c.redirect()
    c.redirect(to)
    await assert.rejects(stopped, { kind: 'broken' })
    assert.equal(c.request.redirects, to === address ? 10 : 0)
    assert.equal(c.request.stopped, 1)
  }
})

test('a missing file, a failed connection and an interrupted reply are different', async () => {
  for (const status of [404, 403, 500, 204, 206]) {
    const c = connection(), gone = c.start()
    c.answer(status)
    await assert.rejects(gone, { kind: status === 404 ? 'missing' : 'broken' })
  }
  const c = connection(), away = c.start()
  c.request.emit('error', new Error())
  await assert.rejects(away, { kind: 'offline' })
  for (const what of ['error', 'aborted', 'request', 'switch']) {
    const c = connection(), cut = c.start()
    c.answer()
    c.reply.push(Buffer.from('half'))
    if (what === 'request') c.request.emit('error', new Error())
    else if (what === 'switch') c.abort.abort()
    else c.reply.emit(what, new Error())
    c.reply.push(null)
    await assert.rejects(cut, { kind: 'broken' })
    assert.equal(c.request.stopped, 1)
  }
})

test('a disk error stops the request and keeps its reason', async () => {
  const full = Object.assign(new Error('full'), { code: 'ENOSPC' })
  let calls = 0
  const c = connection(async () => { calls++; await turn(); throw full }), stop = c.start()
  c.answer()
  c.reply.push(Buffer.from('first'))
  c.reply.push(Buffer.from('last'))
  c.reply.push(null)
  await assert.rejects(stop, full)
  c.request.emit('error', new Error())
  assert.equal(calls, 1)
  assert.equal(c.request.stopped, 1)
})

test('thirty seconds without a byte end the wait, including before the headers', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const c = connection(), gone = c.start()
  t.mock.timers.tick(30_000)
  await assert.rejects(gone, { kind: 'offline' })
  const slow = connection(), cut = slow.start()
  slow.answer()
  for (let n = 0; n < 3; n++) {
    t.mock.timers.tick(29_999)
    assert.equal(slow.request.stopped, 0)
    slow.reply.push(Buffer.from('x'))
    await turn()
  }
  t.mock.timers.tick(30_000)
  await assert.rejects(cut, { kind: 'broken' })
})

test('the next block, the deadline and the end all wait for a slow disk', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const disk = Promise.withResolvers<void>(), written: string[] = []
  let writes = 0, ended = false
  const c = connection(async bytes => {
    writes++
    await disk.promise
    written.push(bytes.toString())
  })
  const result = c.start().then(() => { ended = true })
  c.answer()
  c.reply.push(Buffer.alloc(3, 'a'))
  await turn()
  c.reply.push(Buffer.alloc(3, 'b'))
  c.reply.push(null)
  await turn()
  assert.equal(writes, 1)
  t.mock.timers.tick(60_000)
  assert.equal(c.request.stopped, 0)
  assert.equal(ended, false)
  disk.resolve()
  await result
  assert.deepEqual(written, ['aaa', 'bbb'])
})

test('the server deadline starts again after a slow write', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const disk = Promise.withResolvers<void>()
  const c = connection(() => disk.promise)
  const cut = c.start()
  c.answer()
  c.reply.push(Buffer.from('half'))
  await turn()
  t.mock.timers.tick(60_000)
  assert.equal(c.request.stopped, 0)
  disk.resolve()
  await turn()
  t.mock.timers.tick(29_999)
  assert.equal(c.request.stopped, 0)
  t.mock.timers.tick(1)
  await assert.rejects(cut, { kind: 'broken' })
})
