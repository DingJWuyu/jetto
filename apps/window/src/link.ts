// One reader for each page. Keep the original JSON unchanged on the way to the page.
import type { Push, Request } from '../../../ui/src/protocol.ts'
import { fromPage, ours, pageAck, unavailable } from './contract.ts'
import { StartupError } from './data.ts'
import { findEngine, type Pipe } from './engine.ts'
import { frame } from './frames.ts'
import { drive, trace } from './test.ts'

// The engine writes the tag and id first. A long reply need not be read twice.
export function replyId(text: string) {
  const id = /^\{"t":"reply","id":(\d+),/.exec(text)
  return id ? Number(id[1]) : undefined
}

function answerPage(pipe: Pipe, json: string) {
  const request: Extract<Push, { t: 'page' }> = JSON.parse(json)
  const reply: Request = {
    id: pageAck, cmd: 'page.done',
    args: { id: request.id, said: { ok: false, line: unavailable, text: '', url: '', picture: null } },
  }
  pipe.socket.write(frame(JSON.stringify(reply)))
}

export class Link {
  private readonly connect: (signal: AbortSignal) => Promise<Pipe | undefined>
  private readonly problem: (text: string) => void
  private controller = new AbortController()
  private ready: Promise<Pipe | undefined>
  private attached = false
  private current?: Pipe
  private readonly unsent: string[] = []

  constructor(data: string, problem: (text: string) => void, failed = problem) {
    this.problem = problem
    this.connect = signal => findEngine(data, signal, problem).catch(e => {
      if (!signal.aborted) failed(e instanceof StartupError ? e.message : "Jetto can't connect to its engine.")
      return undefined
    })
    // Start beside the page. The iterator is paused just after hello, even if the snapshot came in the same read.
    this.ready = this.connect(this.controller.signal)
  }

  attach(hear: (text: string) => void) {
    if (this.attached) {
      this.close()
      this.controller = new AbortController()
      this.ready = this.connect(this.controller.signal)
    }
    this.attached = true
    const { signal } = this.controller
    void this.listen(signal, hear).catch(() => {
      if (!signal.aborted) this.problem("Jetto lost its connection to the engine.")
    })
  }

  private async listen(signal: AbortSignal, hear: (text: string) => void) {
    while (!signal.aborted) {
      const pipe = await this.ready
      if (!pipe || signal.aborted) return
      try {
        for (;;) {
          // A normal stop and a broken pipe both end the conversation, even before the first list.
          const message = await pipe.incoming.next().catch(() => null)
          if (!message || message.done || signal.aborted) break
          const json = message.value
          if (!this.current) {
            if (!json.startsWith('{"t":"snapshot",') || !pipe.socket.writable || pipe.socket.readableEnded) break
            this.current = pipe
            // Only requests that have not gone to any engine may cross to this one.
            for (const text of this.unsent.splice(0)) pipe.socket.write(frame(text))
          }
          if (json.startsWith('{"t":"page"')) answerPage(pipe, json)
          else if ((replyId(json) ?? 0) < ours) hear(json)
        }
      } finally {
        if (this.current === pipe) this.current = undefined
        pipe.socket.destroy()
      }
      if (!signal.aborted) this.ready = this.connect(signal)
    }
  }

  send(text: unknown) {
    if (!this.attached || this.controller.signal.aborted || !fromPage(text)) return
    if (drive && JSON.parse(text).cmd === 'task.start') trace('Start a task.')
    const socket = this.current?.socket
    if (socket?.writable && !socket.readableEnded) socket.write(frame(text))
    else this.unsent.push(text)
  }

  close() {
    this.controller.abort()
    this.current = undefined
    this.unsent.length = 0
    void this.ready.then(pipe => pipe?.socket.destroy())
  }
}
