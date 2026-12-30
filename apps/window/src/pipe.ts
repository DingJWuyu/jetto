import { readFileSync } from 'node:fs'
import { connect, type Socket } from 'node:net'
import { join } from 'node:path'
import type { Push, Request } from '../../../ui/src/protocol.ts'
import { localSocket } from './data.ts'
import { frame, messages } from './frames.ts'

// The engine writes the tag and id first. A long reply need not be read twice.
export function replyId(text: string) {
  const id = /^\{"t":"reply","id":(\d+),/.exec(text)
  return id ? Number(id[1]) : undefined
}

export type Pipe = { socket: Socket; incoming: AsyncGenerator<string> }
export type Stop = 'engine.stop' | 'engine.stopForUpdate'
export const slow = "Jetto's engine doesn't answer."

// A private pipe has no page reading its snapshot and replies. Only this request can finish the wait.
export async function ask(pipe: Pipe, id: number, cmd: 'engine.calm' | Stop) {
  const call: Request = { id, cmd, args: {} }
  pipe.socket.write(frame(JSON.stringify(call)))
  for (;;) {
    const line = await pipe.incoming.next()
    if (line.done) return
    if (replyId(line.value) !== id) continue
    const reply: Push = JSON.parse(line.value)
    if (reply.t === 'reply') return reply.result
    return
  }
}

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
