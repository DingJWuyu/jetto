// One updater for the lifetime of the window, also while the page is being reloaded.
import { unlinkSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { Calm, Outcome } from '../../../ui/src/protocol.ts'
import type { Updates } from '../../../ui/src/updates.ts'
import { unavailable } from './contract.ts'
import type { Copy } from './copy.ts'
import { download, folderAt, type free, newest, onDisk, type Ready, shortOnSpace, tidy } from './download.ts'
import type { Saved } from './drafts.ts'
import { type Get, Miss } from './fetch.ts'
import { begin, type Helper, type How } from './install.ts'
import type { Stop } from './pipe.ts'
import type { Pending } from './quitting.ts'
import { canExit, idle, lastDraft, prepare, quitting, refusedStop, type Restart, stopCall } from './restart.ts'
import { replace } from './save.ts'
import type { SetupFailure } from './setup.ts'
import type { Source } from './source.ts'
import { tidyOld } from './swap.ts'
import { checked, clear, dailyWait, day, hour, type Kept, load, refused, type Result } from './update-state.ts'
import { newer } from './version.ts'

type Window = {
  get: Get
  calm: () => Promise<Calm | undefined>
  tell: (state: Updates) => void
  quitting: Pending
  drafts: (last?: boolean) => Promise<Saved | undefined>
  thaw: () => void
  stop: (cmd: Stop) => Promise<Outcome | undefined>
  downloading: () => boolean
  end: () => void
  begin?: typeof begin
  space?: typeof free
  power?: { on(event: 'resume', wake: () => void): void }
}

export class Updater {
  private readonly folder: string
  private readonly copy: Copy
  private readonly source?: Source
  private readonly window: Window
  private readonly kept: Kept
  private readonly state: Updates
  private readonly first: Promise<void>
  private clock?: NodeJS.Timeout
  private notBefore: number
  private retryAt?: number
  private asking = false
  private active?: AbortController
  private ready?: Ready
  private round = 0
  private checking?: Promise<void>
  private quietAt?: number
  private helper?: Helper
  private ended = false

  constructor(data: string, version: string, copy: Copy, place: Source | undefined, window: Window) {
    this.folder = join(data, 'update')
    this.window = window
    this.copy = copy
    this.source = copy.kind === 'none' ? undefined : place
    this.kept = load(this.folder)
    this.state = {
      can: !!this.source, on: !this.kept.off, unsaved: false, version, doing: null, part: 0,
      ready: null, looked: this.kept.seen, kind: place && !this.source ? 'uninstalled' : null, problem: null, calm: null, done: null,
      manual: copy.kind === 'package' || (copy.kind === 'deb' && !copy.tools), admin: copy.kind === 'deb' && !!copy.tools,
    }
    this.notBefore = performance.now() + 3 * (this.source?.every ?? 0)
    this.first = this.source ? this.restore(this.source) : Promise.resolve()
    if (this.source) {
      const { every } = this.source
      window.power?.on('resume', () => {
        const now = performance.now()
        // The running clock can stand still while the computer sleeps, so here the hour of a retry goes by the date.
        if (this.retryAt !== undefined) this.notBefore = Math.min(this.notBefore, now + Math.max(0, this.retryAt - Date.now()))
        // Wi-Fi comes back some seconds after the computer. A check without it would cost another hour.
        this.notBefore = Math.max(this.notBefore, now + every)
        this.schedule()
      })
    }
    this.schedule()
  }

  private say(change: Partial<Updates>) {
    Object.assign(this.state, change)
    this.window.tell({ ...this.state })
  }

  private save() {
    try {
      folderAt(this.folder)
      // Flushed, so that a power cut cannot turn the checks on again.
      if (replace(join(this.folder, 'state.json'), JSON.stringify(this.kept), true)) {
        this.state.unsaved = false
        return true
      }
    } catch { /* The switch stays as requested. The page offers Retry. */ }
    return false
  }

  private put(ready: Ready) {
    this.ready = ready
    const { version, news } = ready.release
    this.state.ready = { version, news }
  }

  private async restore(source: Source) {
    const found = !this.state.manual && await onDisk(this.folder, source, this.state.version)
    const tried = this.kept.tried
    if (tried) {
      if (!newer(tried.new.version, this.state.version)) {
        this.kept.done = tried.new
        this.kept.tried = null
      } else {
        if (!tried.told) {
          Object.assign(this.state, refused(this.folder, tried.new.version, this.state.version))
          tried.told = true
        }
        if (!found) this.kept.tried = null
      }
      this.save()
    }
    const copy = this.copy
    if (copy.kind === 'folder' || copy.kind === 'bundle' || copy.kind === 'appimage') {
      void tidyOld(copy.target).catch(() => {})
    }
    if (found) {
      this.put(found)
      this.schedule()
    }
    tidy(this.folder, this.ready?.release.file)
    this.say({ done: this.kept.done })
  }

  // Only the day since the last check follows the date. Moving the clock leaves short waits alone.
  private wait() {
    return Math.max(this.notBefore - performance.now(), dailyWait(Date.now(), this.kept.looked))
  }

  // The windows tell us when the last one goes away. One wake after ten ticks is enough.
  away(hidden: boolean) {
    if (!this.source || this.state.admin || this.state.manual || hidden === (this.quietAt !== undefined)) return
    this.quietAt = hidden ? performance.now() + 10 * this.source.every : undefined
    this.schedule()
  }

  private quietWait() {
    if (this.quietAt === undefined || !this.ready || !this.state.on) return Infinity
    return Math.max(this.quietAt - performance.now(), dailyWait(Date.now(), this.kept.tried?.at ?? null))
  }

  private schedule() {
    clearTimeout(this.clock)
    if (!this.source || this.ended || this.asking || this.checking) return
    if (this.state.doing === 'waiting') {
      const round = this.round
      this.clock = setTimeout(() => void this.attempt({ how: 'delayed', round }), Math.min(3000, this.source.every))
    } else {
      if (!this.state.on || this.state.doing) return
      // Node turns an overflowing delay into one millisecond.
      const rest = Math.min(this.wait(), this.quietWait())
      this.clock = setTimeout(() => void this.whenCalm(), Math.min(0x7fffffff, Math.ceil(rest)))
    }
    this.clock.unref()
  }

  private async whenCalm() {
    if (this.wait() > 0) {
      if (this.quietWait() <= 0) return this.attempt({ how: 'quiet' })
      return this.schedule()
    }
    this.retryAt = undefined
    this.asking = true
    const calm = await this.window.calm().catch(() => undefined)
    this.asking = false
    // While the engine was answering the user could have clicked, switched off or already finished a check.
    if (!this.source || !this.state.on || this.state.doing || this.checking || this.ended) return this.schedule()
    if (this.wait() > 0) return this.schedule()
    if (calm && Array.isArray(calm.works) && !calm.works.length) void this.look(this.source, false)
    else {
      this.notBefore = performance.now() + this.source.every
      this.schedule()
    }
  }

  private async look(source: Source, asked: boolean) {
    clearTimeout(this.clock)
    const active = this.active = new AbortController()
    this.say({ doing: 'looking', calm: null, ...clear })
    await this.first
    let result: Result
    try { result = await this.check(source, active.signal) }
    catch (error) {
      if (error instanceof Miss) result = error.kind === 'missing' ? this.state.doing === 'getting' ? 'pending' : 'unlisted' : error.kind
      else result = (error as NodeJS.ErrnoException).code === 'ENOSPC' ? 'room' : 'save'
      // A later download may have failed before replacing an earlier, checked one.
      if (this.ready && !await onDisk(this.folder, source, this.state.version)) {
        this.ready = undefined
        this.state.ready = null
      }
      tidy(this.folder, this.ready?.release.file)
    }
    this.active = undefined
    const now = Date.now()
    const { why, retry } = checked(this.kept, result, asked, active.signal.aborted, now)
    this.retryAt = retry ? now + hour : undefined
    this.notBefore = retry ? performance.now() + hour : 0
    if (!retry) this.save()
    this.say({ doing: null, looked: this.kept.seen, ...why })
    this.schedule()
  }

  private async check(source: Source, signal: AbortSignal): Promise<Result> {
    const { get, space } = this.window
    const { release, list } = await newest(source, get, signal)
    if (!newer(release.version, this.ready?.release.version ?? this.state.version)) return 'current'
    if (this.state.manual) return { manual: release.version }
    this.say({ doing: 'getting', part: 0 })
    folderAt(this.folder)
    const copy = this.copy
    const target = copy.kind === 'deb' || copy.kind === 'appimage' ? dirname(copy.target) : 'target' in copy ? copy.target : undefined
    if (await shortOnSpace(this.folder, target, release.size, space)) throw new Miss('room')
    this.put(await download(this.folder, source, release, list, get, signal, part => this.say({ part })))
    return 'current'
  }

  private setup(how: How) {
    if (!this.ready || !this.state.ready) return
    this.kept.tried = { at: Date.now(), new: this.state.ready }
    if (!this.save()) return
    try { unlinkSync(join(this.folder, 'refused.txt')) } catch { /* No reason left from a previous try. */ }
    try { return (this.window.begin ?? begin)(this.ready.file, how, this.ready.release, this.copy) }
    catch { return }
  }

  private refused(failure?: SetupFailure) {
    this.helper = undefined
    const tried = this.kept.tried!
    const why = refused(this.folder, tried.new.version, this.state.version, failure)
    // Keep the time for the day without an automatic retry, but say why just once.
    if (failure) this.kept.tried = null
    else tried.told = true
    if (why.kind === 'changed') {
      this.ready = undefined
      this.state.ready = null
      this.kept.tried = null
      tidy(this.folder)
    }
    this.save()
    this.say({ doing: null, ...why })
  }

  private forgetTry() {
    this.kept.tried = null
    this.save()
  }

  private attempt(request: Restart) {
    clearTimeout(this.clock)
    this.checking = this.restart(request).finally(() => {
      this.checking = undefined
      if (request.how === 'quiet' && this.source && this.quietWait() <= 0) this.quietAt = performance.now() + this.source.every
      this.schedule()
    })
    return this.checking
  }

  // A claim also keeps every connection from starting the old engine between the stop and the end of the window.
  private async restart(request: Restart) {
    const quietAt = this.quietAt, round = request.how === 'quiet' ? this.round : request.round
    const cancelled = () => this.ended || this.round !== round || (request.how === 'quiet' && (!this.state.on || this.quietAt !== quietAt))
    // Somebody can begin to type while the helper unpacks or the engine stops, and freezing would end a composition.
    // Whoever clicked has already answered that.
    const untouched = async () => request.how === 'click' || canExit(request, await this.window.drafts().catch(() => undefined))
    const calm = await this.window.calm().catch(() => undefined)
    if (cancelled() || (request.how === 'delayed' && (!calm || calm.works.length))) return
    if (request.how === 'quiet' && (!calm || !idle(calm) || this.window.downloading())) return
    const release = this.window.quitting.claim()
    if (!release) {
      const why = quitting(request)
      if (why) this.say(why)
      return
    }
    try {
      const drafts = await this.window.drafts().catch(() => undefined)
      if (cancelled()) return
      const change = prepare(request, this.state, this.round, calm, drafts)
      if (!change) return
      this.say(change)
      if (change.doing !== 'installing') return
      const helper = this.helper = this.setup(request.how === 'quiet' ? 'tray' : 'open')
      if (!helper) return this.refused('start')
      if (helper.prepared) {
        const ready = await helper.prepared
        const free = ready !== true || await untouched()
        if (this.ended) return
        if (cancelled() || !free) {
          await this.callOff()
          this.say(cancelled() ? { doing: null, calm: null } : lastDraft(request))
          return
        }
        if (ready !== true) return this.refused(ready || undefined)
      }
      const blocked = refusedStop(request, await this.window.stop(stopCall(request)).catch(() => undefined))
      if (this.ended) return
      const gaveUp = !blocked && await helper.refused()
      if (this.ended) return
      if (gaveUp && this.helper === helper) return this.refused()
      const freeze = !blocked && !cancelled() && await untouched() && !cancelled()
      const last = freeze ? await this.window.drafts(true).catch(() => undefined) : undefined
      if (this.ended) return
      if (canExit(request, last) && !cancelled()) {
        helper.commit?.()
        this.helper = undefined
        this.ended = true
        this.window.end()
        return
      }
      if (freeze) this.window.thaw()
      await this.callOff()
      this.say(cancelled() ? { doing: null, calm: null } : blocked ?? lastDraft(request))
    } finally {
      if (!this.ended) release()
    }
  }

  private async callOff() {
    const helper = this.helper
    if (!helper) return
    this.helper = undefined
    const stopped = helper.callOff()
    this.forgetTry()
    await stopped
  }

  cancelRestart() {
    this.round++
    this.say({ doing: this.state.doing === 'waiting' ? null : this.state.doing, calm: null })
    this.schedule()
    return this.callOff()
  }

  // Quit already holds the claim and has a confirmed stop and two complete saves. The next start belongs to the user.
  async atQuit() {
    if (this.ended || !this.ready || this.state.doing === 'getting' || !this.state.on || this.state.admin || this.state.manual) return
    if (this.kept.tried && Date.now() - this.kept.tried.at < day) return
    // Asking for the list leaves the checked download alone. A new download can replace it.
    this.active?.abort()
    clearTimeout(this.clock)
    const helper = this.helper = this.setup('quit')
    if (!helper) return this.forgetTry()
    const ready = helper.prepared ? await helper.prepared : true
    if (this.helper !== helper || this.ended) return
    if (typeof ready === 'string') return this.refused(ready)
    if (!ready) {
      // Quit has no page left to tell. Leave the refusal for the next start.
      this.helper = undefined
      return
    }
    if (!this.state.on) return this.callOff()
    helper.commit?.()
    this.helper = undefined
  }

  close() {
    this.ended = true
    clearTimeout(this.clock)
    this.active?.abort()
    void this.callOff()
  }

  async answer(what: unknown): Promise<Updates> {
    if (this.ended) return { ...this.state }
    if (!what || typeof what !== 'object' || !('do' in what)) throw unavailable
    switch (what.do) {
      case 'state': break
      case 'look':
        if (this.source && !this.state.doing && !this.checking && !this.helper) void this.look(this.source, true)
        break
      case 'on':
        if (!('on' in what) || typeof what.on !== 'boolean') throw unavailable
        if (!what.on) this.active?.abort()
        this.kept.off = !what.on
        this.state.unsaved = true
        this.save()
        this.say({ on: what.on })
        this.schedule()
        break
      case 'seen':
        this.kept.done = null
        this.save()
        this.say({ done: null })
        break
      case 'install':
        if (!('anyway' in what) || typeof what.anyway !== 'boolean') throw unavailable
        if (this.ready && !this.state.doing) {
          const round = this.round
          if (this.checking) await this.checking
          if (!this.ended && this.ready && !this.state.doing && !this.checking && this.round === round) {
            await this.attempt({ how: 'click', anyway: what.anyway, round })
          }
        }
        break
      case 'cancel':
        await this.cancelRestart()
        break
      default: throw unavailable
    }
    return { ...this.state }
  }
}
