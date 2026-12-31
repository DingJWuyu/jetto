// One reader for each page. Keep the original JSON unchanged on the way to the page.
import type { BackingUp } from '../../../ui/src/backing-up.ts'
import { setTimeout as wait } from 'node:timers/promises'
import type { Outcome, PageSaid, Push, Request } from '../../../ui/src/protocol.ts'
import type { Failure } from './backup.ts'
import { fromPage, ours, pageAck, type PageRequest, Refusal, unavailable } from './contract.ts'
import { StartupError } from './data.ts'
import { findEngine, type launch } from './engine.ts'
import { Folders } from './folders.ts'
import { frame } from './frames.ts'
import { engineLives } from './locks.ts'
import { ask, open, type Pipe, replyId, type Stop } from './pipe.ts'
import { Pending } from './quitting.ts'
import { drive, trace } from './test.ts'

export type PageQuestion = Extract<Push, { t: 'page' }>
type UsePage = (question: PageQuestion, signal: AbortSignal) => Promise<PageSaid>

// A page may still be answering when a new connection takes over. Only this socket can take its answer.
async function answerPage(pipe: Pipe, request: PageQuestion, signal: AbortSignal, use?: UsePage) {
  const reply: Request = {
    id: pageAck, cmd: 'page.done',
    args: { id: request.id, said: { ok: false, line: unavailable, text: '', url: '', picture: null } },
  }
  let bytes: Buffer
  try {
    if (use) reply.args.said = await use(request, signal)
    if (signal.aborted) return
    bytes = frame(JSON.stringify(reply))
  } catch (error) {
    if (signal.aborted) return
    const line = error instanceof Refusal ? error.problem.text : "The page doesn't answer."
    reply.args.said = { ok: false, line, text: '', url: '', picture: null }
    bytes = frame(JSON.stringify(reply))
  }
  if (pipe.socket.writable && !pipe.socket.readableEnded) pipe.socket.write(bytes)
}

function restarted(id: number) {
  const reply: Push = { t: 'reply', id, result: { err: {
    kind: 'engine_restarted', text: "Jetto's engine was restarted before this was done. Try it again.", detail: null,
  } } }
  return JSON.stringify(reply)
}

// The page can be between connections just as Quit puts reconnect on hold. Ask the running
// engine on its own pipe. The lock can appear before the address, but the stop is sent only once.
async function stopRunning(data: string, id: number, cmd: Stop, timeout: number): Promise<Outcome | undefined> {
  const until = performance.now() + timeout
  try {
    if (!engineLives(data)) return
    trace('Quit found a running engine.')
    do {
      const pipe = await open(data, until - performance.now())
      if (typeof pipe === 'string') return
      if (pipe) {
        const clock = setTimeout(() => pipe.socket.destroy(), until - performance.now())
        try {
          if (performance.now() < until) return await ask(pipe, id, cmd)
        } finally { clearTimeout(clock); pipe.socket.destroy() }
        return
      }
      await wait(Math.min(50, until - performance.now()))
    } while (performance.now() < until && engineLives(data))
  } catch { /* The engine ended before it could answer. */ }
}

export class Link {
  private readonly data: string
  readonly quitting: Pending
  readonly folders: Folders
  observe?: (push: Push) => void
  page?: UsePage
  private next = ours
  private stopping = false
  private readonly questions = new Map<number, (reply?: Outcome) => void>()
  private readonly connect: (signal: AbortSignal) => Promise<Pipe | undefined>
  private readonly problem: (text: string) => void
  private controller = new AbortController()
  private ready: Promise<Pipe | undefined>
  private listening = false
  private hear?: (text: string) => void
  // Nothing looks for the engine anymore, whatever the page does while the reason is on the screen.
  over = false
  private met = false
  private backup?: BackingUp
  private show?: (state: BackingUp) => void
  private write?: (request: PageRequest) => void
  private readonly unsent: PageRequest[] = []

  constructor(data: string, version: string | Pending, problem: (text: string) => void, failed = (e: StartupError) => problem(e.message), begin?: typeof launch) {
    this.data = data
    this.folders = new Folders(data)
    this.problem = problem
    if (version instanceof Pending) {
      this.quitting = version
      this.connect = signal => this.join(signal)
      this.ready = this.connect(this.controller.signal)
      return
    }
    this.quitting = new Pending()
    const watch: { failure?: Failure } = {}
    const show = (state: BackingUp) => {
      this.backup = state.on ? state : undefined
      this.show?.(state)
    }
    this.connect = signal => findEngine(data, signal, { version, again: this.met, problem, show, quitting: this.quitting, begin, watch }).catch(e => {
      if (signal.aborted) return undefined
      this.over = true
      failed(e instanceof StartupError ? e : new StartupError("Jetto can't connect to its engine."))
      return undefined
    })
    // Start beside the page. The iterator is paused just after hello, even if the snapshot came in the same read.
    this.ready = this.connect(this.controller.signal)
  }

  // Only the main window starts the engine, checks its version and tells the user if it fails.
  other() { return new Link(this.data, this.quitting, this.problem) }

  private async join(signal: AbortSignal) {
    while (!signal.aborted) {
      if (this.quitting.taken) { await this.quitting.wait(); continue }
      const found = await open(this.data)
      if (found && typeof found !== 'string') {
        if (!signal.aborted && !this.quitting.taken) return found
        found.socket.destroy()
      }
      if (!signal.aborted) await wait(100)
    }
  }

  attach(hear?: (text: string) => void, show?: (state: BackingUp) => void) {
    if (this.over) return
    if (this.listening || this.controller.signal.aborted) {
      this.close()
      this.controller = new AbortController()
      this.ready = this.connect(this.controller.signal)
    }
    this.listening = true
    this.hear = hear
    this.show = show
    if (this.backup) show?.(this.backup)
    const { signal } = this.controller
    void this.listen(signal).catch(() => {
      if (!signal.aborted) this.problem("Jetto lost its connection to the engine.")
    })
  }

  // The plain page has no script. Keep the stream, including a turn ending between the crash and its first paint.
  withoutPage() {
    if (!this.listening || this.controller.signal.aborted) return this.attach()
    this.hear = undefined
    this.show = undefined
    this.unsent.length = 0
  }

  private async listen(signal: AbortSignal) {
    while (!signal.aborted) {
      const pipe = await this.ready
      if (!pipe || signal.aborted) return
      const closed = new AbortController()
      const connection = AbortSignal.any([signal, closed.signal])
      // Once a write begins it may have reached the engine. Keep only its number, on this pipe.
      const waiting = new Set<number>()
      const write = ({ id, text }: PageRequest) => {
        if (id < ours) waiting.add(id)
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
            this.met = true
            // Only requests that have not gone to any engine may cross to this one.
            for (const request of this.unsent.splice(0)) write(request)
          }
          if (json.startsWith('{"t":"page"')) { void answerPage(pipe, JSON.parse(json), connection, this.page); continue }
          const id = replyId(json)
          if (id !== undefined) {
            if (id >= ours) {
              const answer = this.questions.get(id)
              if (answer) {
                const reply: Push = JSON.parse(json)
                if (reply.t === 'reply') answer(reply.result)
              }
              continue
            }
            waiting.delete(id)
          }
          // Read a list once, even when folders, the tray and notifications all need it.
          // Most other changes are pieces of an answer and pass through unread.
          const snapshot = json.startsWith('{"t":"snapshot",')
          const changes = json.startsWith('{"t":"changes",')
          const folders = snapshot || (changes && (json.includes('{"is":"task') || json.includes('{"is":"project')))
          const news = this.observe && changes && (json.includes('{"is":"auto') || json.includes('{"is":"agents"') ||
            json.includes('"type":"turn.done"'))
          const push: Push | undefined = folders || news ? JSON.parse(json) : undefined
          if (folders && push) this.folders.learn(push)
          this.hear?.(json)
          if (push && this.observe) {
            // A desktop that refuses an icon must not interrupt the conversation.
            try { this.observe(push) }
            catch { trace('Could not update waiting tasks or notifications.') }
          }
        }
      } finally {
        closed.abort()
        if (this.write === write) {
          this.write = undefined
          for (const finish of this.questions.values()) finish()
        }
        pipe.socket.destroy()
        if (!signal.aborted) for (const id of waiting) this.hear?.(restarted(id))
      }
      if (!signal.aborted) this.ready = this.connect(signal)
    }
  }

  send(text: unknown) {
    if (!this.hear || this.controller.signal.aborted) return
    const request = fromPage(text)
    if (!request) return
    if (drive && request.cmd === 'task.start') trace('Start a task.')
    if (this.write) this.write(request)
    else this.unsent.push(request)
  }

  // The engine checks the question id again. A reply to our own number stays off the page.
  answer(task: string, question: string, choice: 'allow' | 'deny') {
    if (this.controller.signal.aborted || this.over) return
    if (drive) trace('Answer from a notification.')
    const request: Request = { id: this.next++, cmd: 'task.answer', args: { task, question, given: [{ answers: [choice], text: null }] } }
    const call = { id: request.id, cmd: request.cmd, text: JSON.stringify(request) }
    if (this.write) this.write(call)
    else this.unsent.push(call)
  }

  // A background check must not block Quit. Neither question goes to the next engine.
  async calm(timeout = 5000) {
    const answer = await this.askEngine('engine.calm', timeout)
    if (answer && 'ok' in answer && answer.ok?.is === 'calm') return answer.ok.calm
  }

  async stopEngine(cmd: Stop = 'engine.stopForUpdate', timeout = 5000) {
    if (this.stopping) return
    this.stopping = true
    try {
      if (!this.write) return await stopRunning(this.data, this.next++, cmd, timeout)
      return await this.askEngine(cmd, timeout)
    } finally { this.stopping = false }
  }

  private askEngine(cmd: 'engine.calm' | Stop, timeout: number): Promise<Outcome | undefined> {
    const write = this.write
    if (!write) return Promise.resolve(undefined)
    const request: Request = { id: this.next++, cmd, args: {} }
    return new Promise(resolve => {
      const clock = setTimeout(() => finish(), timeout)
      const finish = (reply?: Outcome) => {
        clearTimeout(clock)
        this.questions.delete(request.id)
        resolve(reply)
      }
      this.questions.set(request.id, finish)
      write({ id: request.id, cmd, text: JSON.stringify(request) })
    })
  }

  close() {
    this.controller.abort()
    this.hear = undefined
    for (const finish of this.questions.values()) finish()
    this.show = undefined
    this.backup = undefined
    this.write = undefined
    this.unsent.length = 0
    void this.ready.then(pipe => pipe?.socket.destroy())
  }
}
