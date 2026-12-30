// One reader for each page. Keep the original JSON unchanged on the way to the page.
import type { BackingUp } from '../../../ui/src/backing-up.ts'
import type { Push, Request } from '../../../ui/src/protocol.ts'
import { fromPage, ours, pageAck, type PageRequest, unavailable } from './contract.ts'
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

function restarted(id: number) {
  const reply: Push = { t: 'reply', id, result: { err: {
    kind: 'engine_restarted', text: "Jetto's engine was restarted before this was done. Try it again.", detail: null,
  } } }
  return JSON.stringify(reply)
}

export class Link {
  private readonly connect: (signal: AbortSignal) => Promise<Pipe | undefined>
  private readonly problem: (text: string) => void
  private controller = new AbortController()
  private ready: Promise<Pipe | undefined>
  private attached = false
  private backup?: BackingUp
  private show?: (state: BackingUp) => void
  private write?: (request: PageRequest) => void
  private readonly unsent: PageRequest[] = []

  constructor(data: string, version: string, problem: (text: string) => void, failed = (e: StartupError) => problem(e.message)) {
    this.problem = problem
    const show = (state: BackingUp) => {
      this.backup = state.on ? state : undefined
      this.show?.(state)
    }
    this.connect = signal => findEngine(data, signal, { version, problem, show }).catch(e => {
      if (!signal.aborted) failed(e instanceof StartupError ? e : new StartupError("Jetto can't connect to its engine."))
      return undefined
    })
    // Start beside the page. The iterator is paused just after hello, even if the snapshot came in the same read.
    this.ready = this.connect(this.controller.signal)
  }

  attach(hear: (text: string) => void, show?: (state: BackingUp) => void) {
    if (this.attached || this.controller.signal.aborted) {
      this.close()
      this.controller = new AbortController()
      this.ready = this.connect(this.controller.signal)
    }
    this.attached = true
    this.show = show
    if (this.backup) show?.(this.backup)
    const { signal } = this.controller
    void this.listen(signal, hear).catch(() => {
      if (!signal.aborted) this.problem("Jetto lost its connection to the engine.")
    })
  }

  private async listen(signal: AbortSignal, hear: (text: string) => void) {
    while (!signal.aborted) {
      const pipe = await this.ready
      if (!pipe || signal.aborted) return
      // Once a write begins it may have reached the engine. Keep only its number, on this pipe.
      const waiting = new Set<number>()
      const write = ({ id, text }: PageRequest) => {
        waiting.add(id)
        pipe.socket.write(frame(text))
      }
      try {
        for (;;) {
          // A normal stop and a broken pipe both end the conversation, even before the first list.
          const message = await pipe.incoming.next().catch(() => null)
          if (!message || message.done || signal.aborted) break
          const json = message.value
          if (!this.write) {
            if (!json.startsWith('{"t":"snapshot",') || !pipe.socket.writable || pipe.socket.readableEnded) break
            this.write = write
            // Only requests that have not gone to any engine may cross to this one.
            for (const request of this.unsent.splice(0)) write(request)
          }
          if (json.startsWith('{"t":"page"')) { answerPage(pipe, json); continue }
          const id = replyId(json)
          if (id !== undefined) {
            if (id >= ours) continue
            waiting.delete(id)
          }
          hear(json)
        }
      } finally {
        if (this.write === write) this.write = undefined
        pipe.socket.destroy()
        if (!signal.aborted) for (const id of waiting) hear(restarted(id))
      }
      if (!signal.aborted) this.ready = this.connect(signal)
    }
  }

  send(text: unknown) {
    if (!this.attached || this.controller.signal.aborted) return
    const request = fromPage(text)
    if (!request) return
    if (drive && request.cmd === 'task.start') trace('Start a task.')
    if (this.write) this.write(request)
    else this.unsent.push(request)
  }

  close() {
    this.controller.abort()
    this.show = undefined
    this.backup = undefined
    this.write = undefined
    this.unsent.length = 0
    void this.ready.then(pipe => pipe?.socket.destroy())
  }
}
