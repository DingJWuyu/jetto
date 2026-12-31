import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { begin } from '../src/install.ts'
import { Pending } from '../src/quitting.ts'
import { load } from '../src/update-state.ts'
import { Updater } from '../src/updates.ts'
import { signer } from './signer.ts'

const owner = signer(), source = { at: '', platform: 'windows-x64', keys: [owner.point], every: 60_000 } as const
const release = {
  version: '1.2.3', what: 'jetto windows-x64', file: 'Jetto-1.2.3-setup.exe', news: ['A new version.'],
  size: 3, sha256: 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
}

async function downloaded(t: TestContext) {
  const data = mkdtempSync(join(tmpdir(), 'jetto setup ')), folder = join(data, 'update'), file = join(folder, release.file)
  const uninstall = join(data, 'uninstall.exe')
  mkdirSync(folder)
  writeFileSync(uninstall, '')
  writeFileSync(file, 'abc')
  writeFileSync(join(folder, 'ready.txt'), owner.list(release))
  const found = Promise.withResolvers<void>(), quitting = new Pending()
  const u = new Updater(data, '1.0.0', { kind: 'windows', target: data }, source, {
    quitting, tell(s) { if (s.ready) found.resolve() }, get: assert.fail, downloading: () => false,
    drafts: async () => ({ any: false, now: false, saving: false }), thaw: assert.fail,
    calm: async () => ({ works: [], runs: [], waits: [], soon: false }), stop: assert.fail, end: assert.fail,
  })
  t.after(() => { u.close(); rmSync(data, { recursive: true, force: true }) })
  await found.promise
  return { data, folder, file, uninstall, u, quitting }
}

test('setup checks the installed copy and the signed bytes again before starting anything', async t => {
  for (const reason of ['uninstalled', 'changed', 'start']) {
    const { folder, uninstall, file, u, quitting } = await downloaded(t)
    if (reason === 'uninstalled') rmSync(uninstall)
    if (reason === 'changed') writeFileSync(file, 'xyz')
    const stale = join(folder, 'refused.txt')
    writeFileSync(stale, 'busy')
    const state = await u.answer({ do: 'install', anyway: false })
    assert.equal(state.kind, reason)
    assert.ok(state.problem)
    assert.equal(!!state.ready, reason !== 'changed')
    assert.equal(existsSync(file), reason !== 'changed')
    assert.equal(existsSync(stale), false)
    assert.equal(load(folder).tried, null)
    assert.equal(quitting.taken, false)
  }
})

test('a cancellation during verification leaves no installer running and no attempt', async t => {
  const { data, file } = await downloaded(t)
  const helper = begin(file, 'open', release, { kind: 'windows', target: data })
  assert.ok(helper)
  await helper.callOff()
  assert.equal(await helper.prepared, false)
})
