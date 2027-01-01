// On Windows setup can replace files only after the window has gone. Until then it can still be called off.
import { closeSync, lstatSync, openSync, readFileSync, unlinkSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { detect } from './copy.ts'
import { StartupError } from './data.ts'
import { whole, type Ready } from './download.ts'
import type { Helper, How } from './install.ts'
import { engineLives, working } from './locks.ts'
import { start } from './process.ts'
import { trace } from './test.ts'

export type SetupFailure = 'changed' | 'uninstalled' | 'start'

const reopen = (tray: boolean) => tray ? ['/R', '/TRAY'] : ['/R']

function launch(file: string, target: string, flags: string[]) {
  // NSIS reads /D= through the end of the command line, including spaces but without quotes.
  const env = { ...process.env }
  if (env.JETTO_DATA) env.JETTO_DATA = resolve(env.JETTO_DATA)
  const child = start(file, ['/S', '/UPDATE', ...flags, '/D=' + target], {
    windowsVerbatimArguments: true, argv0: '"' + file + '"', detached: true, stdio: 'ignore', cwd: dirname(file), env,
  })
  child.once('error', () => { /* A failed spawn also leaves pid unset. */ })
  if (!child.pid) return
  child.unref()
  trace('Started setup ' + child.pid + '.')
  return child
}

export function setup(ready: Ready, target: string, how: How): Helper {
  let cancelled = false, child: ReturnType<typeof launch>, ended: Promise<void> | undefined, until = 0
  async function prepare() {
    const good = await whole(ready)
    if (cancelled) return false
    if (!good) return 'changed'
    if (detect(join(target, 'jetto.exe'), 'win32').kind !== 'windows') return 'uninstalled'
    try {
      child = launch(ready.file, target, how === 'quit' ? [] : reopen(how === 'tray'))
    } catch { return 'start' }
    if (!child) return 'start'
    until = performance.now() + 2000
    ended = new Promise<void>(done => child!.once('exit', () => done()))
    return true
  }
  const prepared = prepare()
  return {
    prepared,
    async refused() {
      // Count the engine's stop in the two seconds for an early refusal.
      if (child?.exitCode !== null || child.signalCode !== null) return true
      return new Promise<boolean>(done => {
        const timer = setTimeout(() => done(false), Math.max(0, until - performance.now()))
        void ended!.then(() => { clearTimeout(timer); done(true) })
      })
    },
    async callOff() {
      cancelled = true
      await prepared
      if (child?.exitCode === null && child.signalCode === null) child.kill()
      await ended
    },
  }
}

const entry = (path: string) => lstatSync(path, { throwIfNoEntry: false })

// A foreign file can have the same name as the staging folder. Before any backup is made the old copy is intact.
function needsRepair(target: string) {
  const stage = join(target, '.jetto-new'), backup = entry(join(target, '.jetto-old')), next = entry(stage)
  if (!backup && !next) return false
  if (next?.isSymbolicLink() || (backup && !backup.isDirectory())) throw new Error()
  if (next?.isDirectory()) {
    const path = join(stage, 'installing'), marker = entry(path)
    if (marker?.isSymbolicLink()) throw new Error()
    if (marker?.isFile() && marker.size === 11) {
      try { if (readFileSync(path).equals(Buffer.from('Jetto setup'))) return true }
      catch { /* A locked marker with no backup can also belong to someone else. */ }
    }
  }
  if (backup) throw new Error()
  for (const name of ['jetto.exe', 'jetto-engine.exe', 'uninstall.exe', 'LICENSE.txt', 'third-party.txt', 'jetto-dictation.exe']) {
    const file = entry(join(target, name))
    if (!file && name === 'jetto-dictation.exe') continue
    if (!file?.isFile()) throw new Error()
  }
  return false
}

// The installer opens the file without sharing and Windows removes it when the process ends.
function installing(folder: string) {
  try { closeSync(openSync(join(folder, working), 'r')); return false }
  catch (error) { return (error as NodeJS.ErrnoException).code === 'EBUSY' }
}

function askToOpen(folder: string, tray: boolean) {
  const request = join(folder, tray ? 'open-tray' : 'open')
  try { closeSync(openSync(request, 'wx')) }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST' || !entry(request)?.isFile()) throw error
  }
  trace('Waiting for the update.')
  if (installing(folder)) return true
  // Setup closed its lock as we wrote. Whoever removes the request owns the start.
  try { unlinkSync(request); return false }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return true
    throw error
  }
}

const restoreFailed = () => new StartupError("Jetto couldn't finish restoring the previous version. Close any programs using its files and open Jetto again.")

// Hand off to a running setup now. Otherwise leave repair to the first instance, before it takes window.lock or clears downloads.
export function finishSetup(data: string, target: string, profile = data) {
  try {
    const folder = join(data, 'update'), tray = process.argv.includes('--tray')
    if (entry(folder)?.isDirectory() && installing(folder) && askToOpen(folder, tray)) return true
    if (!needsRepair(target) || process.argv.includes('--cleanup-pending')) return false
    // Setup holds the engine lock during the swap. An agent can still need an answer while cleanup waits.
    if (!entry(join(target, '.jetto-new', '.window')) && engineLives(profile)) return false
    const file = join(folder, 'mend.exe')
    if (entry(folder)?.isDirectory()) {
      const copy = entry(file)
      if (copy?.isFile() && copy.nlink === 1) return () => {
        try { if (launch(file, target, ['/MEND', ...reopen(tray)])) return }
        catch { /* The recovery program may have gone away. */ }
        throw restoreFailed()
      }
    }
  } catch { /* Setup or the data folder may no longer be accessible. */ }
  throw restoreFailed()
}
