// On Windows setup can replace files only after the window has gone. Until then it can still be called off.
import { detect } from './copy.ts'
import { dirname, join, resolve } from 'node:path'
import { whole, type Ready } from './download.ts'
import type { Helper, How } from './install.ts'
import { start } from './process.ts'
import { trace } from './test.ts'

export type SetupFailure = 'changed' | 'uninstalled' | 'start'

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
      child = launch(ready.file, target, how === 'quit' ? [] : how === 'tray' ? ['/R', '/TRAY'] : ['/R'])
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
