// One connection for each page. Keep the original JSON unchanged on the way to the page.
import type { Push, Request } from '../../../ui/src/protocol.ts'
import { fromPage, ours, pageAck, unavailable } from './contract.ts'
import { findEngine, type Pipe } from './engine.ts'
import { frame } from './frames.ts'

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

  constructor(data: string, problem: (text: string) => void) {
    this.problem = problem
    this.connect = signal => findEngine(data, signal, problem).catch(() => {
      if (!signal.aborted) problem("Jetto can't connect to its engine.")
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
    void this.ready.then(async pipe => {
      if (!pipe || signal.aborted) return
      for await (const json of pipe.incoming) {
        if (signal.aborted) return
        if (json.startsWith('{"t":"page"')) answerPage(pipe, json)
        else if ((replyId(json) ?? 0) < ours) hear(json)
      }
    }).catch(() => { if (!signal.aborted) this.problem("Jetto lost its connection to the engine.") })
  }

  send(text: unknown) {
    if (!this.attached || !fromPage(text)) return
    const { signal } = this.controller
    void this.ready.then(pipe => {
      if (pipe && !signal.aborted) pipe.socket.write(frame(text))
    })
  }

  close() {
    this.controller.abort()
    void this.ready.then(pipe => pipe?.socket.destroy())
  }
}
