import assert from 'node:assert/strict'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { soundLabels, type SoundKey } from '../../../ui/src/sound-choices.ts'
import { unavailable } from '../src/contract.ts'
import { Sounds } from '../src/sounds.ts'
import { toast, words } from '../src/words.ts'
import { asking } from './news-data.ts'

const quiet = { revision: 0, enabled: false, asked: false, done: false, failed: false, automation: false, tray: false }
const events = Object.keys(soundLabels) as (keyof typeof soundLabels)[]
const silent = '<audio silent="true"/>'
const question = words({ kind: 'asked', task: 'a', title: 'Fix the cart', question: asking('a', 'npm test').question, answers: true, first: true })!
const xml = toast(question, true)
function profile(t: TestContext) {
  const data = mkdtempSync(join(tmpdir(), 'jetto-sounds-'))
  t.after(() => rmSync(data, { recursive: true, force: true }))
  const sounds = new Sounds(data)
  return {
    file: join(data, 'notification-sounds'), sounds,
    edit: (key: SoundKey, on: boolean, revision: number) => sounds.edit({ key, on, revision }),
    apply: (key: keyof typeof soundLabels, first = true) => toast(question, sounds.wanted(key, first)),
  }
}

test('master alone and old preferences never enable events', t => {
  const { file, sounds, edit, apply } = profile(t)
  for (const old of [0, 1]) {
    writeFileSync(file, Buffer.from([old]))
    assert.deepEqual(sounds.read(), quiet)
  }
  let current = edit('enabled', true, 0)
  for (const key of events) {
    assert.ok(apply(key).includes(silent))
    const on = edit(key, true, current.revision)
    assert.throws(() => edit(key, false, current.revision), { message: 'Another window changed notification sounds.' })
    for (const other of events) {
      assert.equal(sounds.wanted(other), key === other)
      assert.equal(apply(other) === xml, key === other)
      assert.ok(apply(other, false).includes(silent))
    }
    const off = edit('enabled', false, on.revision)
    assert.ok(apply(key).includes(silent))
    const back = edit('enabled', true, off.revision)
    assert.equal(apply(key), xml)
    current = edit(key, false, back.revision)
  }
})

test('mute is saved without changing the visible notice or buttons', t => {
  const { file, sounds, edit, apply } = profile(t)
  assert.deepEqual(sounds.read(), quiet)
  const fresh = apply('asked')
  assert.ok(fresh.includes(silent))
  assert.ok(!existsSync(file))
  assert.equal(edit('enabled', false, 0).enabled, false)
  assert.equal(sounds.read().enabled, false)
  assert.equal(apply('asked'), fresh)
  assert.equal(fresh.replace(silent, ''), xml)
  assert.equal(fresh.match(/<audio/g)?.length, 1)
  assert.equal(edit('enabled', true, 1).enabled, true)
  assert.equal(edit('asked', true, 2).asked, true)
  assert.equal(apply('asked'), xml)
  assert.equal(apply('asked', false), fresh)
})

test('a peer already muted before a stale window lost access', t => {
  const { file, sounds, edit } = profile(t)
  const old = edit('enabled', true, 0)
  const saved = edit('enabled', false, old.revision)
  function blocked(change: () => unknown) {
    renameSync(file, file + '.saved')
    mkdirSync(file)
    assert.throws(change, { message: 'Couldn’t read notification sounds.' })
    rmSync(file, { recursive: true })
    renameSync(file + '.saved', file)
  }
  blocked(() => edit('enabled', false, old.revision))
  const shown = sounds.read()
  assert.deepEqual(shown, saved)
  assert.ok(!shown.enabled)
  assert.throws(() => edit('enabled', true, old.revision))
  const back = edit('enabled', true, shown.revision)
  assert.ok(back.enabled)
  blocked(() => edit('enabled', false, back.revision))
  assert.throws(() => edit('asked', true, back.revision))
  assert.throws(() => edit('enabled', true, back.revision))
  const again = edit('enabled', false, back.revision)
  assert.ok(!again.enabled)
  blocked(() => edit('tray', true, back.revision))
  const now = edit('enabled', true, again.revision)
  assert.ok(now.enabled && !now.tray)
})

test('saved mute survives reload without enabling other profiles or replays', t => {
  const a = profile(t), reload = profile(t), other = profile(t)
  const on = a.edit('enabled', true, 0)
  const asked = a.edit('asked', true, on.revision)
  const tray = a.edit('tray', true, asked.revision)
  const muted = a.edit('enabled', false, tray.revision)
  assert.throws(() => a.edit('enabled', true, tray.revision))
  assert.deepEqual(a.sounds.read(), muted)
  copyFileSync(a.file, reload.file)
  const restored = reload.sounds.read()
  assert.deepEqual(restored, muted)
  assert.ok(!restored.enabled && restored.asked && restored.tray)
  for (const key of events) assert.ok(reload.apply(key).includes(silent))
  reload.edit('enabled', true, restored.revision)
  for (const key of events) {
    assert.equal(reload.apply(key) === xml, key === 'asked' || key === 'tray')
    assert.ok(reload.apply(key, false).includes(silent))
    assert.ok(a.apply(key).includes(silent))
    assert.ok(other.apply(key).includes(silent))
  }
  assert.ok(!existsSync(other.file))
})

test('damaged or unreadable preferences keep the notice quiet', t => {
  const { file, sounds, edit, apply } = profile(t)
  const saved = { ...quiet, revision: 1, enabled: true, asked: true }
  for (const bad of ['bad', 'null', '1', JSON.stringify({ ...saved, revision: 0 }), JSON.stringify({ ...saved, unknown: true }),
    JSON.stringify({ ...saved, revision: 2 ** 32 }), JSON.stringify({ ...saved, done: 1 }), JSON.stringify(saved) + ' '.repeat(1025),
    JSON.stringify(saved).replace('{', '{"enabled":false,'), JSON.stringify(saved).replace(':1,', ':1.0,'),
    JSON.stringify(saved).replace(':1,', ':1e0,')]) {
    writeFileSync(file, bad)
    assert.deepEqual(sounds.read(), quiet)
  }
  rmSync(file)
  mkdirSync(file)
  assert.throws(() => edit('enabled', true, 0))
  assert.ok(apply('asked').includes(silent))
  rmSync(file, { recursive: true })
  writeFileSync(file, JSON.stringify({ ...saved, revision: 0xffffffff }))
  assert.throws(() => edit('enabled', false, 0xffffffff), { message: 'Couldn’t save notification sounds.' })
  assert.ok(sounds.read().enabled)
  assert.ok(apply('asked').includes(silent))
})

test('the page can request one sound for a group of news, only for the choices it was offered', t => {
  const { sounds, file } = profile(t)
  const edit = { key: 'enabled', on: true, revision: 0 }
  const refused = (err: unknown) => err === unavailable
  for (const change of [undefined, 0, [], {}, { ...edit, extra: true }, { ...edit, on: 1 }, { ...edit, key: '__proto__' },
    { ...edit, key: 'other' }, { ...edit, revision: -1 }, { ...edit, revision: 0.1 }, { ...edit, revision: 2 ** 32 }]) {
    assert.throws(() => sounds.notification_sounds({ edit: change }), refused)
  }
  assert.ok(!existsSync(file))
  assert.deepEqual(sounds.notification_sounds({ edit: null }), quiet)
  assert.ok(sounds.notification_sounds({ edit }).enabled)
  const done = sounds.notification_sounds({ edit: { key: 'done', on: true, revision: 1 } })
  assert.deepEqual(done, { ...quiet, enabled: true, done: true, revision: 2 })
  let calls = 0
  const play = () => { calls++ }
  for (const kinds of [null, {}, ['enabled'], ['tray'], ['done', 'other'], [true], ['constructor']]) {
    assert.throws(() => sounds.news_sound({ kinds }, play), refused)
  }
  sounds.news_sound({ kinds: [] }, play)
  sounds.news_sound({ kinds: ['asked', 'failed', 'automation'] }, play)
  assert.equal(calls, 0)
  sounds.news_sound({ kinds: ['asked', 'done', 'done'] }, play)
  assert.equal(calls, 1)
})
