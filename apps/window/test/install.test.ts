import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { setImmediate as turn } from 'node:timers/promises'
import type { Calm, Outcome } from '../../../ui/src/protocol.ts'
import type { Saved } from '../src/drafts.ts'
import { Pending } from '../src/quitting.ts'
import { load } from '../src/update-state.ts'
import { Updater } from '../src/updates.ts'
import { signer } from './signer.ts'

const owner = signer()
const source = { at: 'https://versions.invalid/', platform: 'linux-x64', keys: [owner.point], every: 60_000 } as const
const release = {
  version: '1.2.3', file: 'Jetto-linux-x64.tar.xz', what: 'jetto linux-x64', news: ['Faster'],
  size: 3, sha256: 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
}
const calm: Calm = { works: [], runs: [], waits: [], soon: false }
const work = { ...calm, works: ['Apples'] }, website = { ...calm, runs: ['The shop'] }
const saved = { any: false, now: false, saving: false }
const click = { do: 'install', anyway: false }, cancel = { do: 'cancel' }, state = { do: 'state' }

// Start at the saved offer and record what the window, engine and helper hear, in order.
async function offer(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'jetto-restart-')), folder = join(root, 'update')
  const file = join(folder, release.file)
  mkdirSync(folder)
  writeFileSync(file, 'abc')
  writeFileSync(join(folder, 'ready.txt'), owner.list(release))
  const found = Promise.withResolvers<void>(), quitting = new Pending(), calls: string[] = []
  const answers = {
    calm: async (): Promise<Calm | undefined> => calm,
    drafts: async (): Promise<Saved | undefined> => saved,
    stop: async (): Promise<Outcome | undefined> => ({ ok: { is: 'done' } }),
    refused: async () => false, starts: true,
  }
  const u = new Updater(root, '1.0.0', { kind: 'folder', target: root }, source, {
    quitting, get: async () => assert.fail('the signed download is here'), tell: s => { if (s.ready) found.resolve() },
    calm() { calls.push('calm'); return answers.calm() },
    drafts() { assert.ok(quitting.taken); calls.push('drafts'); return answers.drafts() },
    begin(path, how) {
      assert.ok(quitting.taken)
      assert.equal(path, file)
      assert.equal(load(folder).tried?.new.version, release.version)
      calls.push(how)
      if (answers.starts) return {
        refused() { calls.push('refused?'); return answers.refused() },
        async callOff() { assert.ok(quitting.taken); calls.push('called off') },
      }
    },
    stop(cmd) { assert.ok(quitting.taken); calls.push(cmd); return answers.stop() },
    end() { assert.ok(quitting.taken); calls.push('end') },
  })
  t.after(() => { u.close(); rmSync(root, { recursive: true, force: true }) })
  await found.promise
  return { u, answers, calls, quitting, tried: () => load(folder).tried }
}

test('a restart keeps the claim through both draft checks and the end', async t => {
  for (const anyway of [false, true]) {
    const { u, calls, quitting, tried } = await offer(t)
    await u.answer({ ...click, anyway })
    assert.deepEqual(calls, ['calm', 'drafts', 'open', anyway ? 'engine.stop' : 'engine.stopForUpdate', 'refused?', 'drafts', 'end'])
    assert.equal(quitting.claim(), undefined)
    assert.equal(tried()?.new.version, release.version)
  }
})

test('a click during Quit leaves its claim alone. A missing engine, draft or helper leaves no claim', async t => {
  const { u, answers, calls, quitting, tried } = await offer(t)
  const release = quitting.claim()!
  assert.equal((await u.answer(click)).kind, 'quitting')
  assert.deepEqual(calls.splice(0), ['calm'])
  assert.ok(quitting.taken)
  release()
  answers.calm = async () => undefined
  assert.equal((await u.answer(click)).kind, 'engine')
  assert.equal(quitting.taken, false)
  answers.calm = async () => calm
  answers.drafts = async () => undefined
  assert.equal((await u.answer(click)).kind, 'drafts')
  assert.equal(quitting.taken, false)
  answers.drafts = async () => saved
  answers.starts = false
  assert.equal((await u.answer(click)).kind, 'start')
  assert.deepEqual(calls, ['calm', 'drafts', 'calm', 'drafts', 'calm', 'drafts', 'open'])
  assert.equal(quitting.taken, false)
  assert.equal(tried(), null)
})

test('a lost stop reply and a website at the stop each call the helper off before releasing the claim', async t => {
  for (const reply of [undefined, { ok: { is: 'calm', calm: website } } as const]) {
    const { u, answers, calls, quitting, tried } = await offer(t)
    answers.stop = async () => reply
    const s = await u.answer(click)
    assert.deepEqual(calls, ['calm', 'drafts', 'open', 'engine.stopForUpdate', 'called off'])
    assert.equal(s.doing, reply ? null : 'waiting')
    assert.deepEqual(s.calm, reply ? website : null)
    assert.equal(quitting.taken, false)
    assert.equal(tried(), null)
  }
})

test('an early refusal keeps the time, but a late draft calls off the helper and clears it', async t => {
  for (const refused of [true, false]) {
    const { u, answers, calls, quitting, tried } = await offer(t)
    let first = true
    answers.drafts = async () => { const saving = !first; first = false; return { ...saved, saving } }
    answers.refused = async () => refused
    const s = await u.answer(click)
    assert.equal(s.kind, refused ? 'install' : 'drafts')
    assert.deepEqual(calls.slice(4), refused ? ['refused?'] : ['refused?', 'drafts', 'called off'])
    assert.equal(quitting.taken, false)
    assert.equal(!!tried(), refused)
  }
})

test('the same clock checks a wait every three seconds. Cancel invalidates its late answer and a fresh click can wait again', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { u, answers, calls, quitting } = await offer(t)
  answers.calm = async () => work
  assert.equal((await u.answer(click)).doing, 'waiting')
  assert.equal(quitting.taken, false)
  const late = Promise.withResolvers<Saved>()
  answers.calm = async () => calm
  answers.drafts = () => late.promise
  t.mock.timers.tick(2999)
  await turn()
  assert.deepEqual(calls.splice(0), ['calm', 'drafts'])
  t.mock.timers.tick(1)
  await turn()
  assert.ok(quitting.taken)
  assert.equal((await u.answer(cancel)).doing, null)
  answers.calm = async () => work
  answers.drafts = async () => saved
  const fresh = u.answer(click)
  late.resolve(saved)
  assert.equal((await fresh).doing, 'waiting')
  assert.deepEqual(calls.splice(0), ['calm', 'drafts', 'calm', 'drafts'])
  assert.equal(quitting.taken, false)
  answers.calm = async () => calm
  const release = quitting.claim()!
  t.mock.timers.tick(3000)
  await turn()
  assert.equal((await u.answer(state)).doing, 'waiting')
  assert.deepEqual(calls.splice(0), ['calm'])
  release()
  t.mock.timers.tick(3000)
  await turn()
  assert.deepEqual(calls, ['calm', 'drafts', 'open', 'engine.stopForUpdate', 'refused?', 'drafts', 'end'])
  assert.ok(quitting.taken)
})
