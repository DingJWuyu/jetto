import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import fs from 'node:fs/promises'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import type { Updates } from '../../../ui/src/updates.ts'
import { download, free, newest, onDisk, shortOnSpace, tidy, whole } from '../src/download.ts'
import { type Get, Miss } from '../src/fetch.ts'
import { Pending } from '../src/quitting.ts'
import { longestList } from '../src/release.ts'
import { LIST, type Source } from '../src/source.ts'
import { Updater } from '../src/updates.ts'
import { signer } from './signer.ts'

const owner = signer()
const source: Source = { at: 'https://versions.invalid/', platform: 'linux-x64', keys: [owner.point], every: 60_000 }
const release = {
  version: '1.2.3', file: 'Jetto-linux-x64.tar.xz', what: 'jetto linux-x64', news: ['Faster'],
  size: 3, sha256: 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
}
const list = owner.list(release), signal = new AbortController().signal
const nothing = () => {}
const atRest = {
  quitting: new Pending(), thaw: assert.fail, drafts: async () => ({ any: false, now: false, saving: false }),
  calm: async () => ({ works: [], runs: [], waits: [], soon: false }),
  stop: async () => assert.fail('no helper started'), downloading: () => false, end: assert.fail,
}

function data(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'jetto-download-'))
  const folder = join(root, 'update'), file = join(folder, release.file)
  mkdirSync(folder)
  t.after(() => rmSync(root, { recursive: true, force: true }))
  return { root, folder, file }
}

test('room for downloading and installing is checked independently when known', async t => {
  const { root, folder } = data(t)
  assert.ok((await free(folder))! > 0)
  assert.equal(await free(join(folder, 'gone')), undefined)
  for (const short of [folder, root, 'neither']) {
    const room = async (path: string) => path === short ? 59 : 60
    assert.equal(await shortOnSpace(folder, root, 10, room), short !== 'neither')
    assert.equal(await shortOnSpace(folder, undefined, 10, room), short === folder)
  }
  assert.ok(!await shortOnSpace(folder, root, 10, async () => undefined))
  assert.ok(await shortOnSpace(folder, root, 10, async path => path === root ? 0 : undefined))
})

test('a split list is checked before its file is asked for, and the size limit applies across pieces', async () => {
  const found = await newest(source, async (url, take) => {
    assert.equal(url, source.at + source.platform + LIST)
    for (const piece of [list.subarray(0, 12), list.subarray(12, 129), list.subarray(129)]) await take(piece)
  }, signal)
  assert.deepEqual(found, { list, release })
  await assert.rejects(newest(source, async (_, take) => {
    await take(Buffer.alloc(longestList))
    await take(Buffer.from('x'))
    assert.fail('the second piece exceeds the limit')
  }, signal), { kind: 'unsigned' })
})

test('the sum of pieces and the sum on disk are SHA-256 of the same bytes', async t => {
  const { folder, file } = data(t)
  const seen: number[] = []
  const ready = await download(folder, source, release, list, async (url, take) => {
    assert.equal(url, source.at + release.file)
    for (const part of 'abc') {
      const before = seen.length
      const written = take(Buffer.from(part))
      assert.equal(seen.length, before, 'the write yields the main thread before reporting progress')
      await written
    }
  }, signal, part => seen.push(part))
  assert.deepEqual(seen, [33, 66, 100])
  assert.deepEqual(ready, { file, release })
  assert.equal(readFileSync(file, 'utf8'), 'abc')
  assert.deepEqual(await onDisk(folder, source, '1.2.2'), ready)
  assert.equal(await onDisk(folder, source, '1.2.3'), undefined)
  assert.equal(await onDisk(folder, source, '2.0.0'), undefined)
  assert.equal(await onDisk(folder, { ...source, keys: [signer().point] }, '1.0.0'), undefined)
  const path = join(folder, 'ready.txt')
  writeFileSync(path, Buffer.concat([list, Buffer.from(' ')]))
  assert.equal(await onDisk(folder, source, '1.2.2'), undefined)
  writeFileSync(path, list)
  const other = join(folder, 'linked')
  linkSync(path, other)
  assert.equal(await onDisk(folder, source, '1.2.2'), undefined)
  rmSync(other)
  linkSync(file, other)
  assert.ok(!await whole(ready))
  rmSync(other)
  writeFileSync(file, 'abd')
  assert.ok(!await whole(ready))
  writeFileSync(file, 'ab')
  assert.ok(!await whole(ready))
  writeFileSync(join(folder, 'state.json'), '{}')
  writeFileSync(join(folder, 'working.lock'), '')
  tidy(folder)
  assert.deepEqual(readdirSync(folder).sort(), ['state.json', 'working.lock'], 'a helper may still hold its lock')
})

for (const name of [release.file, 'ready.txt']) {
  test(`a download finishes while another program has ${name} open for a moment`, async t => {
    const { folder, file } = data(t)
    const held = join(folder, name)
    writeFileSync(held, 'old')
    const other = spawn(process.execPath, ['-e',
      'require("fs").openSync(process.argv[1]); console.log("open"); setTimeout(() => {}, 400)', held], { windowsHide: true })
    const ended = once(other, 'exit')
    try {
      await once(other.stdout, 'data')
      const get: Get = async (_, take) => { await take(Buffer.from('abc')) }
      await download(folder, source, release, list, get, signal, nothing)
      assert.deepEqual(await onDisk(folder, source, '1.0.0'), { file, release })
    } finally { await ended }
  })
}

test('a broken, wrong or interrupted file leaves no list, download or part', async t => {
  const { folder } = data(t)
  for (const [what, kind] of [
    ['ab', 'broken'], ['abcd', 'broken'], ['abd', 'unsigned'], ['offline', 'broken'], ['missing', 'missing'], ['stop', 'broken'],
  ]) {
    const abort = new AbortController()
    const get: Get = async (_, take) => {
      if (what === 'offline' || what === 'missing') throw new Miss(what)
      if (what === 'stop') { await take(Buffer.from('abc')); abort.abort() }
      else await take(Buffer.from(what))
    }
    await assert.rejects(download(folder, source, release, list, get, abort.signal, nothing), { kind })
    assert.deepEqual(readdirSync(folder), [])
  }
})

test('the first complete download stays available after a failed upgrade and is never downgraded', async t => {
  const { root, folder, file } = data(t)
  let version = release.version, requests = 0
  const get: Get = async (url, take) => {
    if (url.endsWith(LIST)) await take(owner.list({ ...release, version }))
    else { requests++; await take(Buffer.from(requests === 1 ? 'abc' : 'bad')) }
  }
  let complete = Promise.withResolvers<Updates>()
  const u = new Updater(root, '1.0.0', { kind: 'folder', target: root }, source, {
    ...atRest, get, tell: s => { if (!s.doing && s.looked) complete.resolve(s) },
  })
  async function look(v: string) {
    version = v
    complete = Promise.withResolvers<Updates>()
    await u.answer({ do: 'look' })
    const s = await complete.promise
    assert.deepEqual(s.ready, { version: release.version, news: release.news })
    return s.kind
  }
  assert.equal(await look('1.2.3'), null)
  assert.equal(await look('1.2.3'), null)
  assert.equal(await look('1.2.2'), null)
  assert.equal(requests, 1)
  assert.equal(await look('1.2.4'), 'unsigned')
  assert.equal(requests, 2)
  assert.deepEqual(await onDisk(folder, source, '1.0.0'), { file, release })
  assert.equal((await u.answer({ do: 'install', anyway: false })).kind, 'start')
  await u.answer({ do: 'on', on: false })
})

test('switching off a transfer stops it at once and removes its partial file', async t => {
  const { root, folder } = data(t)
  const part = Promise.withResolvers<void>(), complete = Promise.withResolvers<Updates>()
  const get: Get = async (url, take, stop) => {
    if (url.endsWith(LIST)) { await take(list); return }
    await take(Buffer.from('a'))
    part.resolve()
    await new Promise<void>(resolve => stop.addEventListener('abort', () => resolve(), { once: true }))
    throw new Miss('broken')
  }
  const u = new Updater(root, '1.0.0', { kind: 'folder', target: root }, source, {
    ...atRest, get, tell: s => { if (!s.doing && !s.on) complete.resolve(s) },
  })
  await u.answer({ do: 'look' })
  await part.promise
  assert.equal(readFileSync(join(folder, 'coming.part'), 'utf8'), 'a')
  assert.equal((await u.answer({ do: 'look' })).doing, 'getting')
  await u.answer({ do: 'on', on: false })
  const s = await complete.promise
  assert.equal(s.kind, null)
  assert.equal(s.ready, null)
  assert.deepEqual(readdirSync(folder), ['state.json'])
})

function interruptList(t: TestContext, folder: string, interrupt: () => void) {
  const write = fs.writeFile
  const fault = t.mock.method(fs, 'writeFile', async (...args: Parameters<typeof write>) => {
    await write(...args)
    if (String(args[0]).startsWith(join(folder, 'ready.txt.'))) {
      const options = args[2]
      assert.ok(options && typeof options === 'object' && options.flush)
      interrupt()
    }
  })
  syncBuiltinESMExports()
  t.after(() => { fault.mock.restore(); syncBuiltinESMExports() })
}

test('switching off while the list is saved prevents publication and removes both files', async t => {
  const { folder } = data(t)
  const stop = new AbortController()
  interruptList(t, folder, () => stop.abort())
  const get: Get = async (_, take) => { await take(Buffer.from('abc')) }
  await assert.rejects(download(folder, source, release, list, get, stop.signal, nothing), { kind: 'broken' })
  assert.deepEqual(readdirSync(folder), [])
})

test('running out of room while saving ready.txt leaves only the update state', async t => {
  const { root, folder } = data(t)
  const complete = Promise.withResolvers<Updates>()
  interruptList(t, folder, () => { throw Object.assign(new Error('full'), { code: 'ENOSPC' }) })
  const u = new Updater(root, '1.0.0', { kind: 'folder', target: root }, source, {
    get: async (url, take) => { await take(url.endsWith(LIST) ? list : Buffer.from('abc')) },
    ...atRest, tell: s => { if (!s.doing && s.looked) complete.resolve(s) },
  })
  await u.answer({ do: 'look' })
  const s = await complete.promise
  assert.equal(s.kind, 'room')
  assert.match(s.problem!, /not enough room/)
  assert.equal(s.ready, null)
  assert.deepEqual(readdirSync(folder), ['state.json'])
  await u.answer({ do: 'on', on: false })
})
