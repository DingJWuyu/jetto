// The helper works in its own process. The window can still answer while the copy is unpacked and checked.
import { closeSync, existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { type Copy, detect } from './copy.ts'
import { StartupError } from './data.ts'
import { WindowInUse, windowLock, working } from './locks.ts'
import { run, start } from './process.ts'
import type { Release } from './release.ts'
import { setup, type SetupFailure } from './setup.ts'
import { program } from './swap.ts'
import { drive, testHelper, trace } from './test.ts'

export type How = 'open' | 'tray' | 'quit'
export type Helper = {
  prepared?: Promise<boolean | SetupFailure>
  refused: () => Promise<boolean>
  callOff: () => Promise<void>
  commit?: () => void
}

const pretend = () => process.argv.includes('--fake') ? ['--fake'] : []

function launcher(copy: Copy) {
  if (copy.kind === 'folder' || copy.kind === 'bundle' || copy.kind === 'appimage' || copy.kind === 'deb')
    return program({ kind: copy.kind, target: copy.target })
}

export function reopenCommand(copy: Copy, tray: boolean, test?: NodeJS.ProcessEnv) {
  if (copy.kind === 'bundle') {
    // Launch Services gives the app its own identity, including for microphone permission.
    const args = ['-n']
    if (test) {
      for (const key of ['JETTO_DATA', 'JETTO_POS', 'JETTO_TEST_LOG', 'JETTO_FAKE_SPEED', 'JETTO_UPDATES']) {
        if (test[key]) args.push('--env', key + '=' + test[key])
      }
    }
    args.push(copy.target)
    if (tray || test) args.push('--args')
    if (tray) args.push('--tray')
    if (test) args.push('--fake')
    return { file: '/usr/bin/open', args }
  }
  const file = launcher(copy)
  if (!file) throw new Error('No program')
  return { file, args: [...pretend(), ...tray ? ['--tray'] : []] }
}

// Electron can't start in a folder that is gone, and an update can remove the one this window was started from.
function fromRoot() {
  const env = { ...process.env }
  if (env.JETTO_DATA) env.JETTO_DATA = resolve(env.JETTO_DATA)
  return { cwd: '/', env }
}

export function reopen(copy: Copy, tray: boolean) {
  const place = fromRoot()
  const { file, args } = reopenCommand(copy, tray, drive ? place.env : undefined)
  // open reports the result of the request. The new window belongs to the system.
  if (copy.kind === 'bundle' && run(file, args, place).status === 0) return
  // When Launch Services refuses the new copy, its program can still open the window.
  const child = start(launcher(copy)!, [...pretend(), ...tray ? ['--tray'] : []], { detached: true, stdio: 'ignore', ...place })
  if (!child.pid) throw new StartupError("Jetto couldn't open after its update. Open it again.")
  child.unref()
}

// A second start may already have loaded the old app.asar. Start from the installed path again after the lock goes.
export function waitForUpdate(data: string) {
  const folder = join(data, 'update')
  if (!existsSync(join(folder, working))) return false
  const copy = detect(), pause = new Int32Array(new SharedArrayBuffer(4))
  let waited = false
  for (const end = performance.now() + 120_000; performance.now() < end;) {
    try {
      if (existsSync(join(folder, working))) closeSync(windowLock(folder, working))
      if (waited) reopen(copy, process.argv.includes('--tray'))
      return waited
    } catch (error) {
      if (!(error instanceof WindowInUse)) throw error
      if (!waited) trace('Waiting for the update.')
      waited = true
      Atomics.wait(pause, 0, 0, 200)
    }
  }
  return true
}

function waitForExit(ended: Promise<void>) {
  return new Promise<boolean>(done => {
    const timer = setTimeout(() => done(false), 2000)
    void ended.then(() => { clearTimeout(timer); done(true) })
  })
}

export function begin(file: string, how: How, release: Release, copy: Copy): Helper | undefined {
  const flags = how === 'quit' ? [] : how === 'tray' ? ['--open', '--tray'] : ['--open']
  const standIn = testHelper(file, flags)
  // A test that names an imaginary installation may only use the stand-in.
  if (!standIn && drive && process.env.JETTO_TEST_PROGRAM) return
  if (!standIn && copy.kind === 'windows') return setup({ file, release }, copy.target, how)
  const exe = !standIn && launcher(copy)
  const child = standIn || (exe && start(exe, ['--finish-update', release.version, release.sha256, ...flags, ...pretend()], {
    detached: true, stdio: ['pipe', 'pipe', 'ignore'], ...process.platform !== 'win32' && fromRoot(),
  }))
  if (!child) return
  const ended = new Promise<void>(done => {
    child.once('exit', () => done())
    child.once('error', () => done())
  })
  const pid = child.pid
  if (!pid) return
  child.stdin!.on('error', () => { /* The helper may have stopped already. */ })
  // The detached helper leads its own group, including tar or codesign.
  const stop = () => {
    if (child.exitCode !== null || child.signalCode !== null) return
    try {
      if (process.platform === 'win32') child.kill('SIGKILL')
      else process.kill(-pid, 'SIGKILL')
    } catch { /* The group may already be gone. */ }
  }
  let decided = false
  const { promise: prepared, resolve } = Promise.withResolvers<boolean>()
  // Quit waits only for the lock. A restart also waits for unpacking and verification.
  const timer = setTimeout(() => {
    decided = true
    stop()
    resolve(false)
  }, how === 'quit' ? 10_000 : 300_000)
  child.stdout!.once('data', () => resolve(true))
  void ended.then(() => resolve(false))
  void prepared.then(() => clearTimeout(timer))
  return {
    // The stand-in can hold its reply until the engine stops, to test the final draft check.
    prepared: standIn ? undefined : prepared,
    async refused() {
      return !await prepared || child.exitCode !== null || child.signalCode !== null
    },
    async callOff() {
      if (decided) return
      decided = true
      clearTimeout(timer)
      // The stand-in counts EOF alone as permission, so it must stop without seeing it.
      if (!standIn) child.stdin!.end()
      if (standIn || !await waitForExit(ended)) {
        stop()
        await waitForExit(ended)
      }
      resolve(false)
    },
    // A crash before the final draft check must not count as permission. The pipe stays open until app.exit.
    commit() {
      if (decided) return
      decided = true
      clearTimeout(timer)
      if (!standIn) child.stdin!.write('1')
    },
  }
}
