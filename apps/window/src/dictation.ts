// One program per spoken message. A page chooses its number, and the program itself identifies the
// run across pages and reloads. Neither sound nor the words pass through the engine.
import type { ChildProcess } from 'node:child_process'
import { statSync, unlinkSync } from 'node:fs'
import { constants, setPriority } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import type { Writable } from 'node:stream'
import type { Events } from '../../../ui/src/bridge.ts'
import type { Dictated, Dictation as State, Ended } from '../../../ui/src/dictation.ts'
import { unavailable } from './contract.ts'
import type { Get } from './fetch.ts'
import { download, type Model, models, present, trouble } from './model.ts'
import { start } from './process.ts'
import { trace } from './test.ts'

type Options = {
  folder: string; program: string; fake: boolean; capable: () => Promise<boolean>
  launch?: typeof start; get: Get; changed: (state: State) => void; settings: () => void
}
type Run = {
  page: number; n: number; child: ChildProcess; hear: (heard: Dictated) => void
  pass?: (sound?: Uint8Array) => void; ending: boolean
}
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object'
const number = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v > 0

export function argumentsFor(folder: string, model: Model, speaks: string, fake: boolean) {
  const args = ['--model', join(folder, model.file)]
  if (fake) args.unshift('--fake')
  if (model.asks && /^[a-z]{2,3}$/.test(speaks)) args.push('--language', speaks)
  return args
}

// crates/dictation/src/wire.rs. While the child reads its model, the page can go on recording.
export function writer(pipe: Writable) {
  const waiting: Buffer[] = []
  function flush() {
    while (waiting.length && !pipe.destroyed && !pipe.writableNeedDrain) pipe.write(waiting.shift()!)
  }
  pipe.on('drain', flush)
  return (sound?: Uint8Array) => {
    const length = sound?.length ?? 0, bytes = Buffer.allocUnsafe(5 + length)
    bytes[0] = sound ? 1 : 2
    bytes.writeUInt32LE(length, 1)
    if (sound) bytes.set(sound, 5)
    waiting.push(bytes)
    flush()
  }
}

function message(line: string): Dictated | undefined {
  try {
    const h = JSON.parse(line)
    if (h.is === 'ready' || h.is === 'done') return { is: h.is }
    if (h.is === 'words' && typeof h.text === 'string') return { is: 'words', text: h.text }
    if (h.is === 'failed' && ['model', 'memory', 'broken', 'elsewhere', 'removed'].includes(h.why)) return { is: 'failed', why: h.why }
  } catch { /* Ignore a line the program didn't finish. */ }
}

export class Dictation {
  private options: Options
  private run?: Run
  private asked = new Map<number, { at: number; n: number }>()
  private over = false
  private check?: Promise<boolean>
  private can = false
  private stop?: AbortController
  private getting: State['getting'] = null
  private problem: State['trouble'] = null

  constructor(options: Options) { this.options = options }

  private here(model: Model) { return this.options.fake || present(this.options.folder, model) }

  private state(): State {
    return {
      can: this.can, mic: null, settings: process.platform !== 'linux',
      models: models.map(m => ({ id: m.id, size: m.size, here: this.here(m) })),
      getting: this.getting, trouble: this.problem,
    }
  }

  private async get(model: Model) {
    if (this.getting || this.here(model)) return
    const { folder, get, changed } = this.options
    const stop = this.stop = new AbortController()
    const progress = (part: number) => {
      this.getting = { id: model.id, part }
      changed(this.state())
    }
    this.problem = null
    progress(0)
    try { await download(folder, model, get, stop.signal, progress) }
    catch (error) { if (!stop.signal.aborted) this.problem = trouble(error) }
    this.stop = undefined
    this.getting = null
    if (!this.over) changed(this.state())
  }

  private end(why?: Ended) {
    const old = this.run
    if (!old) return
    this.run = undefined
    if (why) old.hear({ is: 'failed', why })
    old.child.stdin?.destroy()
    old.child.kill()
  }

  leave(page: number) {
    this.asked.delete(page)
    if (this.run?.page === page) this.end()
  }

  quit() {
    this.over = true
    this.asked.clear()
    this.stop?.abort()
    this.end()
  }

  pressed(page: number, now = performance.now()) {
    const press = this.asked.get(page)
    return !!press && now - press.at < 20_000
  }

  async command(page: number, args: unknown) {
    if (this.over || !object(args) || !object(args.what)) throw unavailable
    const { what, run } = args
    switch (what.do) {
      case 'state': {
        // A missing program needs no PowerShell, and a slow check doesn't hold up the first screen.
        const { program, capable } = this.options
        this.can = !!statSync(program, { throwIfNoEntry: false })?.isFile() && await (this.check ??= capable().catch(() => false))
        break
      }
      case 'get': case 'remove': {
        const model = models.find(m => m.id === what.id)
        if (!model) throw unavailable
        if (what.do === 'get') { void this.get(model); break }
        this.end('removed')
        this.problem = null
        try { unlinkSync(join(this.options.folder, model.file)) }
        catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') this.problem = 'save' }
        this.options.changed(this.state())
        break
      }
      case 'stop': this.stop?.abort(); break
      case 'settings': this.options.settings(); break
      case 'mic':
        if (!number(run)) throw unavailable
        this.asked.set(page, { at: performance.now(), n: run })
        break
      case 'cancel':
        if (this.asked.get(page)?.n === run) this.asked.delete(page)
        if (this.run?.page === page && this.run.n === run) this.end()
        break
      case 'end':
        if (this.run?.page === page && this.run.n === run && !this.run.ending) {
          this.run.ending = true
          this.run.pass?.()
        }
        break
      default: throw unavailable
    }
    return this.state()
  }

  listen(page: number, args: unknown, tell: (event: Events['dictation-heard']) => void) {
    if (this.over || !object(args) || !number(args.run) || typeof args.speaks !== 'string') throw unavailable
    this.asked.delete(page)
    const model = models.find(m => m.id === args.id)
    if (!model || !this.here(model)) throw 'model'
    if (!this.can) throw 'broken'
    this.end('elsewhere')
    const { program, folder, fake, launch = start } = this.options
    // Install the run before yielding, so even a page that leaves during spawn takes its child along.
    const child = launch(program, argumentsFor(folder, model, args.speaks, fake), { stdio: ['pipe', 'pipe', 'ignore'] })
    const n = args.run, hear = (heard: Dictated) => tell({ run: n, heard })
    const run: Run = { page, n, child, hear, pass: writer(child.stdin!), ending: false }
    this.run = run
    const broken = () => { if (this.run === run) this.end('broken') }
    child.once('spawn', () => {
      if (this.run !== run) return
      trace('Started dictation ' + child.pid + '.')
      try { setPriority(child.pid!, constants.priority.PRIORITY_BELOW_NORMAL) } catch { /* It may already be gone. */ }
    })
    child.on('error', broken)
    // A write can fail before the last words reach the reader. Drop more sound without
    // rejecting it: a rejection starts the page's own timer for a missing answer.
    child.stdin!.on('error', () => { run.pass = undefined; child.stdin!.destroy() })
    const lines = createInterface({ input: child.stdout! })
    lines.on('error', broken)
    lines.on('close', broken)
    lines.on('line', line => {
      if (this.run !== run) return
      const heard = message(line)
      if (!heard) return
      const last = heard.is === 'failed' || heard.is === 'done'
      // Without the last sound an answer is only a part. Why it failed is still worth knowing.
      if (heard.is === 'done' && !run.pass) return broken()
      hear(heard)
      if (last) this.end()
    })
  }

  sound(page: number, args: unknown) {
    const run = this.run
    if (!run || run.ending || run.page !== page || !object(args) || args.run !== run.n ||
        !(args.part instanceof Uint8Array) || !(args.part.buffer instanceof ArrayBuffer) ||
        args.part.length > 16_000 * 2 * 10 || args.part.length % 2) throw unavailable
    run.pass?.(args.part)
  }
}
