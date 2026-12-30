import { readFileSync } from 'node:fs'
import { connect, type Socket } from 'node:net'
import { dirname, join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import type { BackingUp } from '../../../ui/src/backing-up.ts'
import type { Push, Request } from '../../../ui/src/protocol.ts'
import { Backup, backingUp, FolderError, progress, watchFailure } from './backup.ts'
import { localSocket, StartupError } from './data.ts'
import { checkFormat } from './format.ts'
import { frame, messages } from './frames.ts'
import { engineLives } from './locks.ts'
import { start } from './process.ts'
import { trace } from './test.ts'

export type Pipe = { socket: Socket; incoming: AsyncGenerator<string> }
const slow = "Jetto's engine doesn't answer."

// An unanswered or refused hello is different from a missing engine. Neither is a reason to start a second one.
export async function open(data: string, timeout = 5000): Promise<Pipe | string | null> {
  let socket: Socket | undefined, clock: NodeJS.Timeout | undefined, stalled = false
  try {
    const [name, secret] = readFileSync(join(data, 'engine.address'), 'utf8').split(/\r?\n/)
    if (!secret || !localSocket(data, name)) return null
    const pipe = socket = connect(name)
    const incoming = messages(pipe)
    clock = setTimeout(() => { stalled = true; pipe.destroy() }, timeout)
    const hello: Request = { id: 0, cmd: 'hello', args: { v: 2, secret } }
    pipe.write(frame(JSON.stringify(hello)))
    const first = await incoming.next()
    if (!first.done) {
      const reply: Push = JSON.parse(first.value)
      if (reply.t === 'reply' && reply.id === 0) {
        if ('ok' in reply.result && reply.result.ok.is === 'done') return { socket, incoming }
        if ('err' in reply.result) {
          socket.destroy()
          return reply.result.err.text
        }
      }
    }
  } catch { /* The address may have changed during the attempt. */ }
  finally { clearTimeout(clock) }
  socket?.destroy()
  return stalled ? slow : null
}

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
  problem: (text: string) => void
  show?: (state: BackingUp) => void
  begin?: typeof launch
}

export async function findEngine(data: string, signal: AbortSignal, { version, problem, show, begin = launch }: Options) {
  checkFormat(data, version)
  const backup = new Backup(performance.now())
  let why: ReturnType<typeof watchFailure> | undefined
  let told = false, last = -Infinity, child: ReturnType<typeof launch> | undefined
  let failure: string | undefined
  const tell = (text: string) => {
    if (!told && !signal.aborted) problem(text)
    told = true
  }
  while (!signal.aborted) {
    const found = await open(data)
    const connected = found && typeof found !== 'string'
    if (signal.aborted) {
      if (connected) found.socket.destroy()
      return
    }
    const now = performance.now(), busy = !connected && backingUp(data)
    const state = backup.next(now, busy, () => progress(data))
    if (state) show?.(state)
    if (connected) {
      trace('Engine connected.')
      return found
    }
    // This is final even if the user already heard that the engine was slow, or the child has exited.
    const reason = why?.()
    if (reason) throw new FolderError(reason + '\n\nDetails are in ' + join(data, 'engine.log'))
    if (found !== null) tell(found)
    else if (failure) throw new StartupError(failure)
    else if (!child && performance.now() - last > 3000 && !engineLives(data)) {
      last = performance.now()
      why ??= watchFailure(data)
      child = begin(data)
      child.once('error', () => { failure = "Jetto's engine can't be started. Check that it is installed beside Jetto." })
      child.once('close', code => {
        child = undefined
        // The engine exits successfully when another copy was faster. A failed start can mean it refused the data.
        if (code !== 0) failure ??= "Jetto's engine couldn't start. Check the data folder and its engine.log file."
      })
    }
    if (backup.slow(now)) tell(slow)
    if (!signal.aborted) await wait(told || busy ? 500 : 5)
  }
}
