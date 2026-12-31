// One fresh answer per page. A late answer, or one from a window that just closed, cannot speak for its replacement.
// Checks don't disturb each other: the end of a session can come while Quit waits for its own answer.
import type { WebContents } from 'electron'
import { maxDraftName } from '../../../ui/src/bridge.ts'
import { tell } from './bridge.ts'
import { unavailable } from './contract.ts'

export type Saved = { any: boolean; now: boolean; saving: boolean; file?: string }
export type DraftCheck = 'saved' | 'saving' | 'unknown' | { file: string }
type Result = Saved | undefined

export class Drafts {
  private number = 0
  private readonly pending = new Map<number, { pages: Set<WebContents>; result: Saved; finish: (result: Result) => void }>()
  private readonly windows: () => WebContents[]

  constructor(windows: () => WebContents[]) {
    this.windows = windows
  }

  async check(last = false): Promise<DraftCheck> {
    const saved = await this.ask(undefined, last)
    if (!saved) return 'unknown'
    if (saved.saving) return 'saving'
    return saved.file ? { file: saved.file } : 'saved'
  }

  thaw() {
    for (const page of this.windows()) {
      try { tell(page, 'updates-thaw', null) }
      catch { /* A page going away must leave the others free to take input. */ }
    }
  }

  // `last`: the page takes no more input, so nothing can be typed after its answer.
  ask(timeout = 3000, last = false): Promise<Result> {
    const all = [...this.windows()]
    const result = { any: false, now: false, saving: false }
    if (!all.length) return Promise.resolve(result)
    const probe = this.number = (this.number + 1) >>> 0
    return new Promise(resolve => {
      const clock = setTimeout(() => finish(undefined), timeout)
      const finish = (saved: Result) => {
        clearTimeout(clock)
        this.pending.delete(probe)
        const current = this.windows()
        resolve(current.length === all.length && all.every(p => current.includes(p)) ? saved : undefined)
      }
      this.pending.set(probe, { pages: new Set(all), result, finish })
      try { for (const page of all) tell(page, last ? 'updates-last' : 'updates-typed', probe) }
      catch { finish(undefined) }
    })
  }

  reply(page: WebContents, args: unknown) {
    if (!args || typeof args !== 'object' || !('do' in args) || args.do !== 'typed' ||
        !('probe' in args) || typeof args.probe !== 'number' || (args.probe >>> 0) !== args.probe ||
        !('any' in args) || typeof args.any !== 'boolean' || !('now' in args) || typeof args.now !== 'boolean' ||
        ('saving' in args && args.saving !== undefined && typeof args.saving !== 'boolean')) throw unavailable
    const file = 'file' in args ? args.file : undefined
    if (file !== undefined && (typeof file !== 'string' || !file.length || file.length > maxDraftName || /[\0-\x1f\x7f/]/.test(file))) throw unavailable
    const p = this.pending.get(args.probe)
    if (!p?.pages.delete(page)) return
    p.result.any ||= args.any
    p.result.now ||= args.now
    p.result.saving ||= 'saving' in args && args.saving === true
    if (file) p.result.file ??= file
    if (p.pages.size === 0) p.finish(p.result)
  }
}
