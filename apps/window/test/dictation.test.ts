import assert from 'node:assert/strict'
import type { ChildProcess } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, truncateSync, writeFileSync } from 'node:fs'
import { cpus, tmpdir } from 'node:os'
import { join } from 'node:path'
import { Writable } from 'node:stream'
import { test, type TestContext } from 'node:test'
import type { Events } from '../../../ui/src/bridge.ts'
import { argumentsFor, Dictation, writer } from '../src/dictation.ts'
import { Miss } from '../src/fetch.ts'
import { models, present } from '../src/model.ts'
import { start } from '../src/process.ts'
import { capable, processor } from '../src/processor.ts'

const state = { what: { do: 'state' } }
const mic = { what: { do: 'mic' }, run: 1 }
const first = { run: 1, id: 'parakeet', speaks: 'nl' }
const sound = { run: 1, part: new Uint8Array([0, 0]) }
const cancel = { what: { do: 'cancel' }, run: 1 }
const end = { what: { do: 'end' }, run: 1 }
const heard = (run: number, why: string) => ({ run, heard: { is: 'failed', why } })

function waiting(t: TestContext, script = 'process.stdin.resume()') {
  const folder = mkdtempSync(join(tmpdir(), 'jetto-speech-')), children: ChildProcess[] = []
  const events: Events['dictation-heard'][] = [], changes: Events['dictation'][] = []
  const d = new Dictation({
    program: process.execPath, fake: true, folder, capable: async () => true,
    get: async () => { throw new Miss('offline') }, changed: s => changes.push(s), settings() {},
    launch(file, _, options) {
      const child = start(file, ['-e', script], options)
      children.push(child)
      return child
    },
  })
  t.after(() => { d.quit(); rmSync(folder, { recursive: true, force: true }) })
  const listen = (page: number, n = 1) => {
    d.listen(page, { ...first, run: n }, h => events.push(h))
    const child = children.at(-1)!
    assert.ok(child.pid)
    process.kill(child.pid, 0)
    return once(child, 'close')
  }
  return { d, events, changes, listen, children }
}

test('a page hears when the microphone changes hands or the model is removed', async t => {
  const { d, events, listen } = waiting(t)
  await d.command(1, state)
  const one = listen(1)
  d.sound(1, sound)
  const two = listen(2)
  await one
  assert.deepEqual(events, [heard(1, 'elsewhere')])
  assert.throws(() => d.sound(1, sound))
  d.sound(2, sound)
  await d.command(1, { what: { do: 'remove', id: 'parakeet' } })
  await two
  assert.deepEqual(events, [heard(1, 'elsewhere'), heard(1, 'removed')])
  const three = listen(1, 2)
  await d.command(1, cancel)
  await d.command(1, end)
  assert.throws(() => d.sound(1, sound), 'an earlier number from the same page')
  d.sound(1, { ...sound, run: 2 })
  await d.command(1, { ...cancel, run: 2 })
  await three
  assert.equal(events.length, 2, 'the page knows it cancelled')
})

test('the program goes with its page, also during spawn, and nothing begins after Quit', async t => {
  const { d, listen, events, children } = waiting(t)
  await d.command(1, state)
  const one = listen(1)
  await once(children[0], 'spawn')
  d.leave(2)
  d.sound(1, sound)
  d.leave(1)
  await one
  const two = listen(1)
  d.leave(1)
  const three = listen(1)
  await two
  d.sound(1, sound)
  d.quit()
  await three
  assert.throws(() => listen(2))
  await assert.rejects(d.command(1, mic))
  assert.equal(children.length, 3)
  assert.deepEqual(events, [])
})

test('the microphone opens only on the page that pressed, and that permission is not kept', async t => {
  const { d, listen } = waiting(t)
  await d.command(1, state)
  assert.equal(d.pressed(1), false)
  await d.command(1, mic)
  assert.ok(d.pressed(1) && !d.pressed(2))
  assert.equal(d.pressed(1, performance.now() + 20_000), false)
  await d.command(1, cancel)
  assert.equal(d.pressed(1), false)
  await d.command(1, mic)
  d.leave(1)
  assert.equal(d.pressed(1), false)
  await d.command(1, mic)
  const one = listen(1)
  assert.equal(d.pressed(1), false)
  d.quit()
  await one
})

test('a language is two or three lower-case letters and only Whisper needs it', () => {
  const [parakeet, whisper] = models
  for (const name of ['nl', 'yue']) assert.deepEqual(argumentsFor('.', whisper, name, false).slice(-2), ['--language', name])
  for (const name of ['', '--fake', 'nl-NL', '中文', 'NL']) assert.deepEqual(argumentsFor('.', whisper, name, false), ['--model', whisper.file])
  assert.deepEqual(argumentsFor('.', parakeet, 'en', true), ['--fake', '--model', parakeet.file])
})

test('Linux and Intel Mac feature lists name all four instructions', () => {
  assert.ok(capable('avx2 f16c bmi2 fma'))
  assert.ok(capable('AVX1.0 F16C FMA\nAVX2.0 BMI2'))
  assert.ok(!capable('avx2 f16c bmi2'))
  assert.ok(!capable('avx f16c bmi2 fma'))
})

test('the page names its command, model and run, and the window checks each part of the sound', async t => {
  const { d, listen } = waiting(t)
  assert.equal((await d.command(1, state)).can, true)
  for (const args of [null, {}, { what: { do: 'none' } }, { what: { do: 'get', id: '../bad' } }, { ...mic, run: -1 }]) {
    await assert.rejects(d.command(1, args))
  }
  for (const args of [{ ...first, id: 'unknown' }, { ...first, run: 1.5 }, { ...first, speaks: 0 }]) {
    assert.throws(() => d.listen(1, args, () => {}))
  }
  const done = listen(1)
  for (const part of [[0], new Uint8Array(3), new Uint8Array(320002)]) assert.throws(() => d.sound(1, { run: 1, part }))
  d.sound(1, sound)
  await d.command(1, end)
  assert.throws(() => d.sound(1, sound))
  d.leave(1)
  await done
})

test('a broken program reports once and an invalid line is ignored', async t => {
  const { d, listen, events } = waiting(t, `console.log('bad'); console.log('{"is":"words","text":"kept"}')`)
  await d.command(1, state)
  await listen(1)
  assert.deepEqual(events, [{ run: 1, heard: { is: 'words', text: 'kept' } }, heard(1, 'broken')])
})

for (const last of ['end of file', 'done', 'its reason', 'cancel', 'another window']) {
  test('a failed write leaves the words in the pipe for the same run until ' + last, async t => {
    const script = `console.log('{"is":"words","text":"kept"}'); process.stdin.resume()`
    const word = last === 'done' ? `; console.log('{"is":"done"}')` : last === 'its reason' ? `; console.log('{"is":"failed","why":"model"}')` : ''
    const { d, listen, events, children } = waiting(t, script + word)
    await d.command(1, state)
    const done = listen(1)
    const { stdin, stdout } = children[0]
    // Hold the words in stdout until the other pipe reports its error.
    const ready = Promise.withResolvers<void>()
    stdout!.on('readable', ready.resolve)
    await ready.promise
    const failed = once(stdin!, 'error')
    stdin!.destroy(new Error('broken pipe'))
    await failed
    d.sound(1, sound)
    assert.throws(() => d.sound(2, sound))
    assert.throws(() => d.sound(1, { ...sound, run: 2 }))
    assert.equal(events.length, 0)
    if (last === 'cancel') await d.command(1, cancel)
    if (last === 'another window') {
      const next = listen(2)
      d.leave(2)
      await next
    }
    stdout!.off('readable', ready.resolve)
    stdout!.resume()
    await done
    if (last === 'cancel') assert.deepEqual(events, [])
    else if (last === 'another window') assert.deepEqual(events, [heard(1, 'elsewhere')])
    else assert.deepEqual(events, [{ run: 1, heard: { is: 'words', text: 'kept' } }, heard(1, last === 'its reason' ? 'model' : 'broken')])
  })
}

test('a slow pipe takes whole parts and the end in order, only after drain', async () => {
  const parts: Buffer[] = []
  let next!: () => void
  const pipe = new Writable({ highWaterMark: 1, write(bytes, _, done) { parts.push(bytes); next = done } })
  const pass = writer(pipe)
  pass(new Uint8Array([10, 20]))
  pass(new Uint8Array([30, 40]))
  pass()
  assert.equal(pipe.writableLength, 7)
  for (let n = 1; n <= 3; n++) {
    assert.equal(parts.length, n)
    const ready = once(pipe, 'drain')
    next()
    await ready
  }
  assert.deepEqual(parts.map(b => [...b]), [[1, 2, 0, 0, 0, 10, 20], [1, 2, 0, 0, 0, 30, 40], [2, 0, 0, 0, 0]])
  pipe.end()
})

test('one model download at a time, shared progress, stop, remove, and no check without a program', async t => {
  const folder = mkdtempSync(join(tmpdir(), 'jetto-models-')), program = join(folder, 'program')
  const changes: Events['dictation'][] = []
  let checks = 0
  const stopped = Promise.withResolvers<void>()
  const d = new Dictation({
    folder, program, fake: false, capable: async () => { checks++; return true },
    changed(s) { changes.push(s); if (!s.getting) stopped.resolve() }, settings() {},
    get: async () => { throw new Miss('offline') },
  })
  t.after(() => { d.quit(); rmSync(folder, { recursive: true, force: true }) })
  assert.equal((await d.command(1, state)).can, false)
  assert.equal(checks, 0)
  writeFileSync(program, '')
  assert.ok((await d.command(1, state)).can)
  assert.equal((await d.command(2, state)).can, true)
  assert.equal(checks, 1)
  await d.command(1, { what: { do: 'get', id: 'parakeet' } })
  const other = await d.command(2, { what: { do: 'get', id: 'whisper' } })
  assert.deepEqual(other.getting, { id: 'parakeet', part: 0 })
  await d.command(2, { what: { do: 'stop' } })
  await stopped.promise
  assert.equal(changes.at(-1)?.trouble, null)
  const m = models[1], path = join(folder, m.file)
  writeFileSync(path, 'incomplete')
  assert.ok(!present(folder, m))
  truncateSync(path, m.size)
  assert.ok((await d.command(1, state)).models[1].here)
  const remove = { what: { do: 'remove', id: m.id } }
  await d.command(2, remove)
  assert.equal(changes.at(-1)?.models[1].here, false)
  mkdirSync(path)
  assert.equal((await d.command(2, remove)).trouble, 'save')
})

test('Windows checks this processor once and keeps only a definite answer', { skip: process.platform !== 'win32' || process.arch !== 'x64' }, async t => {
  const folder = mkdtempSync(join(tmpdir(), 'jetto-processor-'))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  const file = join(folder, 'Jetto.processor'), name = cpus()[0].model
  writeFileSync(file, 'a different processor\nno')
  const can = await processor(folder)
  assert.ok(readFileSync(file, 'utf8') === name + (can ? '\nyes' : '\nno'), 'PowerShell answered for this processor')
  writeFileSync(file, name + (can ? '\nno' : '\nyes'))
  assert.equal(await processor(folder), !can)
})
