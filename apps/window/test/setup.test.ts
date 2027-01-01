import assert from 'node:assert/strict'
import processes, { type ChildProcess, type SpawnOptions } from 'node:child_process'
import { once } from 'node:events'
import { closeSync, constants, existsSync, linkSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { begin } from '../src/install.ts'
import { windowLock } from '../src/locks.ts'
import { Pending } from '../src/quitting.ts'
import { finishSetup } from '../src/setup.ts'
import { load } from '../src/update-state.ts'
import { Updater } from '../src/updates.ts'
import { signer } from './signer.ts'

const owner = signer(), source = { at: '', platform: 'windows-x64', keys: [owner.point], every: 60_000 } as const
const release = {
  version: '1.2.3', what: 'jetto windows-x64', file: 'Jetto-1.2.3-setup.exe', news: ['A new version.'],
  size: 3, sha256: 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
}

async function downloaded(t: TestContext, end?: () => void) {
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
    calm: async () => ({ works: [], runs: [], waits: [], soon: false }),
    stop: end ? async () => ({ ok: { is: 'done' } }) : assert.fail, end: end ?? assert.fail,
  })
  t.after(() => { u.close(); rmSync(data, { recursive: true, force: true }) })
  await found.promise
  return { data, folder, file, uninstall, u, quitting }
}

// Substitute only the executable. The real updater still launches a child and waits for its exit or the deadline.
async function runSetup(t: TestContext, body: string) {
  const end = t.mock.fn(), { folder, file, u, quitting } = await downloaded(t, end)
  writeFileSync(join(folder, 'setup.cjs'), body)
  const spawn = processes.spawn
  let child: ChildProcess | undefined, started = 0
  const launch = t.mock.method(processes, 'spawn', (program: string, _args: string[], options: SpawnOptions) => {
    assert.equal(program, file)
    started = performance.now()
    child = spawn(process.execPath, ['setup.cjs'], options)
    return child
  })
  syncBuiltinESMExports()
  try {
    const state = await u.answer({ do: 'install', anyway: false })
    assert.ok(child?.pid)
    const closed = end.mock.callCount()
    assert.equal(quitting.taken, closed === 1)
    return { state, code: child.exitCode, closed, elapsed: performance.now() - started }
  } finally {
    launch.mock.restore()
    syncBuiltinESMExports()
    if (child?.exitCode === null && child.signalCode === null) {
      child.ref()
      const exited = once(child, 'exit')
      child.kill()
      await exited
    }
  }
}

test('a setup that refuses early leaves the window open', async t => {
  const { state, code, closed } = await runSetup(t, 'process.exit(5)')
  assert.equal(closed, 0)
  assert.equal(code, 5)
  assert.equal(state.kind, 'install')
  assert.equal(state.doing, null)
})

test('a setup still running after two seconds lets the window close', async t => {
  const { state, code, closed, elapsed } = await runSetup(t, 'setTimeout(() => {}, 30000)')
  assert.equal(closed, 1)
  assert.equal(code, null)
  assert.equal(state.problem, null)
  assert.ok(elapsed >= 1900, 'setup lost its time to refuse')
})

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

test('startup leaves a foreign staging file alone only with a complete installation and no backups', t => {
  const target = mkdtempSync(join(tmpdir(), 'jetto recovery ')), data = join(target, 'data')
  t.after(() => rmSync(target, { recursive: true, force: true }))
  const stage = join(target, '.jetto-new'), backup = join(target, '.jetto-old')
  assert.equal(finishSetup(data, target), false)
  writeFileSync(stage, 'mine')
  assert.throws(() => finishSetup(data, target), /finish restoring/)
  for (const name of ['jetto.exe', 'jetto-engine.exe', 'uninstall.exe', 'LICENSE.txt', 'third-party.txt']) writeFileSync(join(target, name), 'installed')
  assert.equal(finishSetup(data, target), false)
  rmSync(stage)
  mkdirSync(stage)
  assert.equal(finishSetup(data, target), false)
  const marker = join(stage, 'installing')
  writeFileSync(marker, 'Jetto setup with other text')
  assert.equal(finishSetup(data, target), false)
  mkdirSync(backup)
  assert.throws(() => finishSetup(data, target), /finish restoring/)
  rmSync(backup, { recursive: true })
  writeFileSync(marker, 'Jetto setup')
  if (process.platform === 'win32') {
    // With read access alone, libuv still lets other readers open the marker.
    const held = openSync(marker, constants.O_RDWR | 0x10000000)
    try {
      assert.throws(() => readFileSync(marker), { code: 'EBUSY' })
      assert.equal(finishSetup(data, target), false)
      mkdirSync(backup)
      assert.throws(() => finishSetup(data, target), /finish restoring/)
      rmSync(backup, { recursive: true })
    } finally { closeSync(held) }
  }
  assert.throws(() => finishSetup(data, target), /finish restoring/)
  assert.ok(existsSync(marker))
})

test('only a finished swap can wait for the engine of this profile', { skip: process.platform !== 'win32' }, t => {
  const target = mkdtempSync(join(tmpdir(), 'jetto cleanup ')), stage = join(target, '.jetto-new')
  t.after(() => rmSync(target, { recursive: true, force: true }))
  const data = join(target, 'data'), profile = join(target, 'other')
  mkdirSync(stage)
  mkdirSync(profile)
  writeFileSync(join(stage, 'installing'), 'Jetto setup')
  const lock = windowLock(profile, 'engine.lock')
  try {
    assert.equal(finishSetup(data, target, profile), false)
    assert.throws(() => finishSetup(data, target), /finish restoring/)
    writeFileSync(join(stage, '.window'), 'waiting to move')
    assert.throws(() => finishSetup(data, target, profile), /finish restoring/)
  } finally { closeSync(lock) }
})

test('startup refuses a linked staging folder or a linked recovery program', t => {
  const target = mkdtempSync(join(tmpdir(), 'jetto links ')), data = join(target, 'data')
  t.after(() => rmSync(target, { recursive: true, force: true }))
  const stage = join(target, '.jetto-new'), other = join(target, 'other'), update = join(data, 'update')
  mkdirSync(other)
  symlinkSync(other, stage, 'junction')
  assert.throws(() => finishSetup(data, target), /finish restoring/)
  unlinkSync(stage)
  mkdirSync(stage)
  writeFileSync(join(stage, 'installing'), 'Jetto setup')
  mkdirSync(update, { recursive: true })
  writeFileSync(join(other, 'mine'), 'keep')
  linkSync(join(other, 'mine'), join(update, 'mend.exe'))
  assert.throws(() => finishSetup(data, target), /finish restoring/)
  assert.ok(existsSync(join(other, 'mine')))
})
