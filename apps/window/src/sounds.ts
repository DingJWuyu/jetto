// One synchronous edit at a time in the main process. An older page must read the choices again before it can write.
import { statSync } from 'node:fs'
import { join } from 'node:path'
import type { Events } from '../../../ui/src/bridge.ts'
import { soundLabels, type SoundChoices, type SoundEdit } from '../../../ui/src/sound-choices.ts'
import { PlainRefusal, unavailable } from './contract.ts'
import { read, replace } from './save.ts'

type Kind = keyof typeof soundLabels
const kinds = Object.keys(soundLabels) as Kind[]
const quiet = (): SoundChoices => ({ revision: 0, enabled: false, asked: false, done: false, failed: false, automation: false, tray: false })
const revision = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= 0xffffffff
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const key = (k: unknown): k is Kind => typeof k === 'string' && Object.hasOwn(soundLabels, k)

function choices(bytes: Buffer) {
  try {
    const text = bytes.toString(), s: SoundChoices = JSON.parse(text)
    // In this flat record each field occurs once. Its only number is an unsigned integer, even before JSON rounds it.
    if (Object.keys(s).length === kinds.length + 2 && text.split(':').length === kinds.length + 3 &&
        /:\s*\d+\s*[,}]/.test(text) && revision(s.revision) && s.revision > 0 &&
        typeof s.enabled === 'boolean' && kinds.every(k => typeof s[k] === 'boolean')) return s
  } catch { /* An old one-byte switch or a damaged record leaves every event silent. */ }
  return quiet()
}

export class Sounds {
  private readonly file: string
  private failed?: SoundEdit

  constructor(data: string) { this.file = join(data, 'notification-sounds') }

  read() {
    try {
      const info = statSync(this.file, { throwIfNoEntry: false })
      if (!info || (info.isFile() && info.size > 1024)) return quiet()
      const bytes = read(this.file, info.size)
      if (bytes) return choices(bytes)
    } catch { /* Only the words below may reach the page. */ }
    throw new PlainRefusal('Couldn’t read notification sounds.')
  }

  edit(change: SoundEdit) {
    const { key, on, revision } = change, previous = this.failed
    const error = () => new PlainRefusal('Couldn’t save notification sounds.')
    // Until a failed change is retried, accept only a mute or an edit based on a newer version.
    if (previous && previous.revision >= revision && (previous.key !== key || previous.on !== on) &&
        !(key === 'enabled' && !on)) throw error()
    let next: SoundChoices
    try { next = this.read() }
    catch (e) {
      if (!previous || previous.revision < revision) this.failed = change
      throw e
    }
    if (next.revision !== revision) throw new PlainRefusal('Another window changed notification sounds.')
    this.failed = change
    next[key] = on
    if (++next.revision > 0xffffffff || !replace(this.file, JSON.stringify(next), true)) throw error()
    this.failed = undefined
    return next
  }

  wanted(events: Kind | Kind[], first = true) {
    if (!first || this.failed) return false
    try {
      const s = this.read()
      return s.enabled && (typeof events === 'string' ? s[events] : events.some(k => s[k]))
    } catch { return false }
  }

  notification_sounds(args: unknown) {
    if (!object(args)) throw unavailable
    const e = args.edit
    if (e === null) return this.read()
    if (!object(e) || Object.keys(e).length !== 3 || !(e.key === 'enabled' || key(e.key)) ||
        typeof e.on !== 'boolean' || !revision(e.revision)) throw unavailable
    return this.edit({ key: e.key, on: e.on, revision: e.revision })
  }

  news_sound(args: unknown, play: () => void) {
    if (!object(args) || !Array.isArray(args.kinds) ||
        !args.kinds.every((k): k is Events['jetto-news']['kind'] => key(k) && k !== 'tray')) throw unavailable
    if (args.kinds.length && this.wanted(args.kinds)) play()
  }
}
