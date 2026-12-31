// The browser uses Chromium's spelling of a host. A name that happens to resolve to loopback is still a different site.
import { at, type Calls } from '../../../../ui/src/bridge.ts'
import type { Area, Do } from '../../../../ui/src/webpage.ts'
import { unavailable } from '../contract.ts'
import { ordinary } from '../files.ts'
import { type Folders, isId } from '../folders.ts'

export function local(url: URL) {
  const h = url.hostname
  return (url.protocol === 'http:' || url.protocol === 'https:') && !url.username && !url.password &&
    (h === 'localhost' || h.endsWith('.localhost') || h === '[::1]' || /^127(\.\d+){3}$/.test(h))
}

export const ownSite = (task: string) => 'http://' + task.toLowerCase() + at.site
export const files = (url: URL) => url.hostname.replace(/\.+$/, '').endsWith(at.site)

export function mayGo(task: string, url: URL) {
  return url.href === 'about:blank' || (local(url) && (!files(url) || url.origin === ownSite(task)))
}

export function address(task: string, path: string) {
  const names = path.split(/[\\/]/).filter(Boolean)
  return new URL(ownSite(task) + '/' + names.map(encodeURIComponent).join('/'))
}

export function fileOf(task: string, url: URL) {
  if (url.origin !== ownSite(task)) return null
  try {
    const names = url.pathname.split('/').filter(Boolean).map(decodeURIComponent)
    if (names.every(ordinary)) return names.join('/') + (names.length && url.pathname.endsWith('/') ? '/' : '')
  } catch { /* A bad escape isn't a file. */ }
  return null
}

// Only Jetto can choose a folder. While the next page opens, the old document still has its old folder.
export class PageFolder {
  private readonly task: string
  private base?: string
  private opening?: { url: string; base: string }

  constructor(task: string) { this.task = task }
  open(url: URL) {
    const file = fileOf(this.task, url)
    this.opening = file === null ? undefined : { url: url.href.split('#')[0], base: file.slice(0, file.lastIndexOf('/') + 1) }
  }
  arrived(url: string) {
    if (this.opening?.url === url.split('#')[0]) this.base = this.opening.base
    this.opening = undefined
  }
  // Another document was asked for and isn't here yet. A request can already be its own.
  coming(request: string, committed: string) {
    return !!this.opening && ![request, committed].some(url => url.split('#')[0] === this.opening?.url)
  }
  forPage(url: string) {
    if (URL.parse(url)?.origin !== ownSite(this.task)) return
    return this.opening?.url === url.split('#')[0] ? this.opening.base : this.base
  }
}

const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object'
const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n)
function area(a: unknown): a is Area {
  return object(a) && [a.x, a.y, a.width, a.height].every(n => finite(n) && Number.isInteger(n) && Math.abs(n) <= 0x7fffffff)
}

function action(a: unknown): a is Do {
  if (!object(a)) return false
  switch (a.do) {
    case 'open':
      return ((typeof a.url === 'string' && a.path === undefined) || (typeof a.path === 'string' && a.url === undefined)) &&
        (a.at === undefined || area(a.at)) && (a.scroll === undefined || (Array.isArray(a.scroll) && a.scroll.length === 2 && a.scroll.every(finite)))
    case 'place': return a.at === null || area(a.at)
    case 'find':
      if (a.focus !== undefined) return (a.focus === 'remember' || a.focus === 'restore') && a.text === undefined && a.back === undefined
      return (a.text === undefined || typeof a.text === 'string') && (a.back === undefined || typeof a.back === 'boolean')
    case 'answer':
      return finite(a.id) && Number.isSafeInteger(a.id) && a.id > 0 && typeof a.yes === 'boolean' && a.path === undefined &&
        ((a.name === undefined && a.password === undefined) || (a.yes && typeof a.name === 'string' && typeof a.password === 'string'))
    case 'reload': return typeof a.fresh === 'boolean'
    case 'zoom': return finite(a.to)
    case 'scheme': return typeof a.scheme === 'string'
    case 'scroll': return finite(a.x) && finite(a.y)
    case 'where': return typeof a.sel === 'string' && typeof a.tag === 'string' && typeof a.words === 'string'
    case 'marks': case 'aside': case 'back': case 'forward': case 'stop': case 'tools':
    case 'picture': case 'last': case 'clear': case 'close': case 'now': return true
    default: return false
  }
}

export function puttingAway(what: Do) {
  return what.do === 'close' || what.do === 'aside' || (what.do === 'place' && what.at === null)
}

export function request(folders: Folders, args: unknown): Calls['browser']['args'] {
  if (!object(args)) throw unavailable
  const { task, project, what } = args
  if (typeof task !== 'string' || !isId(task) || typeof project !== 'string' || !isId(project) ||
      !action(what) || (!puttingAway(what) && folders.profile(task) !== project)) throw unavailable
  return { task, project, what }
}

// The interface cannot hear keys in another renderer. Only their time matters for a restart of the whole app.
let lastKey = -Infinity
export const recentTabInput = () => performance.now() - lastKey < 60_000

// Requests can overlap on a reconnect. A late release from the old engine cannot put the new one's page away.
export class PageUses {
  private readonly ids = new Set<string>()
  since = 0
  stayed = false
  get active() { return !!this.ids.size }
  press(type: string) {
    if (type === 'mouseDown') return performance.now()
    if (type !== 'keyDown' && type !== 'rawKeyDown') return
    lastKey = performance.now()
    return lastKey
  }
  begin(id: string) {
    const first = !this.active
    if (first) {
      this.since = performance.now()
      this.stayed = false
    }
    this.ids.add(id)
    return first
  }
  finish(id: string) {
    if (!this.ids.delete(id) || this.active) return false
    // A delayed popup cannot borrow a press made while the agent was using the page.
    this.since = performance.now()
    return true
  }
}
