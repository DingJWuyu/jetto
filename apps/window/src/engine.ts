import { dirname, join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import type { BackingUp } from '../../../ui/src/backing-up.ts'
import { Backup, backingUp, type Failure, FolderError, progress, watchFailure } from './backup.ts'
import { StartupError } from './data.ts'
import { checkFormat } from './format.ts'
import { engineLives } from './locks.ts'
import { madeRoom, whileOlder } from './old-engine.ts'
import { open, slow } from './pipe.ts'
import { start } from './process.ts'
import type { Pending } from './quitting.ts'
import { trace } from './test.ts'

export function launch(data: string) {
  const engine = join(dirname(process.execPath), process.platform === 'win32' ? 'jetto-engine.exe' : 'jetto-engine')
  // The engine outlives the window. A relative override must not be resolved twice when its working folder changes.
  const child = start(engine, process.argv.includes('--fake') ? ['--fake'] : [], {
    cwd: data, detached: true, stdio: 'ignore',
    env: process.env.JETTO_DATA ? { ...process.env, JETTO_DATA: data } : process.env,
  })
  if (child.pid) trace(`Started engine ${child.pid}.`)
  child.unref()
  return child
}

type Options = {
  version: string
  quitting?: Pending
  // An open window goes on trying when the engine can't start, as after a full disk. Before that the reason is final.
  again?: boolean
  problem: (text: string) => void
  show?: (state: BackingUp) => void
  begin?: typeof launch
  // What the engine that this window started says about its backup. A page can crash meanwhile, and the next one looks too.
  watch?: { failure?: Failure }
}

export async function findEngine(data: string, signal: AbortSignal, { version, again, problem, show, quitting, begin = launch, watch = {} }: Options) {
  checkFormat(data, version)
  let backup = new Backup(performance.now()), asked = false
  let told = false, last = -Infinity, child: ReturnType<typeof launch> | undefined
  let failure: string | undefined
  const tell = (text: string) => {
    if (!told && !signal.aborted) problem(text)
    told = true
  }
  while (!signal.aborted) {
    if (quitting?.taken) { await quitting.wait(); continue }
    const found = await open(data)
    const connected = found && typeof found !== 'string'
    if (signal.aborted || quitting?.taken) {
      if (connected) found.socket.destroy()
      continue
    }
    const now = performance.now(), busy = !connected && backingUp(data)
    const state = backup.next(now, busy, () => progress(data))
    if (state) show?.(state)
    if (connected) {
      if (!asked) {
        asked = true
        if (await madeRoom(data, version, signal, quitting)) {
          found.socket.destroy()
          last = -Infinity
          backup = new Backup(performance.now())
          continue
        }
      }
      if (signal.aborted) { found.socket.destroy(); return }
      whileOlder(data, version, found.socket, signal, quitting)
      watch.failure = undefined
      trace('Engine connected.')
      return found
    }
    // This is final even if the user already heard that the engine was slow, or the child has exited.
    const reason = watch.failure?.()
    if (reason) throw new FolderError(reason + '\n\nDetails are in ' + join(data, 'engine.log'))
    if (found !== null) tell(found)
    else if (failure && !again) throw new StartupError(failure)
    else if (!child && performance.now() - last > 3000 && !engineLives(data)) {
      last = performance.now()
      watch.failure ??= watchFailure(data)
      child = begin(data)
      child.once('error', () => { failure = "Jetto's engine can't be started. Check that it is installed beside Jetto." })
      child.once('close', code => {
        child = undefined
        // The engine exits successfully when another copy was faster. A failed start can mean it refused the data.
        if (code !== 0) failure ??= "Jetto's engine couldn't start. Check the data folder and its engine.log file."
      })
    }
    if (backup.slow(now)) tell(failure ?? slow)
    if (!signal.aborted) await wait(told || busy ? 500 : 5)
  }
}
