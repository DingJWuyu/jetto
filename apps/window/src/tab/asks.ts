// A session belongs to a project. A permission belongs to one document of one tab.
import { systemPreferences, type DownloadItem, type Session, type WebContents } from 'electron'
import type { Do, Line } from '../../../../ui/src/webpage.ts'
import { fakeMedia } from '../test.ts'
import { download } from './download.ts'
import { local } from './rules.ts'
import type { Send } from './state.ts'
import { wish } from './wish.ts'

type Answer = Extract<Do, { do: 'answer' }>
type Ask = Pick<Line, 'name' | 'size'> & { what: string; from: string }
type Reply = (answer?: Answer) => void
type Details = Electron.MediaAccessPermissionRequest & Electron.FilesystemPermissionRequest
export type Choose = (args: { name: string }) => Promise<string | null>

let next = 0
export const requests = new WeakMap<WebContents, ReturnType<typeof questions>>()

export function permissions(ses: Session) {
  ses.setDevicePermissionHandler(() => false)
  ses.setDisplayMediaRequestHandler((_request, done) => done(null))
  ses.setPermissionCheckHandler((page, permission, origin, details) => {
    if (permission === 'fullscreen') return true
    return !!page && !!requests.get(page)?.allowed(permission, origin, details)
  })
  ses.setPermissionRequestHandler((page, permission, done, details) => {
    if (permission === 'fullscreen') return done(true)
    const tab = requests.get(page)
    if (!tab) return done(false)
    void tab.permission(permission, details).then(done, () => done(false))
  })
}

function needsPress(kind: string) {
  return kind === 'clipboard-sanitized-write' || kind === 'pointerLock'
}

export function questions(page: WebContents, data: string, send: Send, pressed: () => boolean,
    downloading: (active: boolean) => void, asking: () => void) {
  const waiting = new Map<number, { ask: Ask; reply: Reply; choosing?: boolean }>()
  let grants = new Set<string>()
  let login: { key: string; replies: Reply[] } | undefined
  let untilLogin = new AbortController()
  let saving: ReturnType<typeof download> | undefined

  function over(id: number, answer?: Answer) {
    const pending = waiting.get(id)
    if (!pending) return
    waiting.delete(id)
    send({ is: 'over', id })
    pending.reply(answer)
  }
  function ask(ask: Ask, reply: Reply) {
    for (const other of waiting.values()) if (other.ask.what === ask.what) { reply(); return }
    const id = ++next
    waiting.set(id, { ask, reply })
    asking()
    send({ is: 'asks', id, ...ask })
    return id
  }

  // File access is specific to the chosen file and mode, even in the same document.
  function key(what: string, details: Electron.PermissionCheckHandlerHandlerDetails) {
    return what === 'files' ? JSON.stringify([what, details.filePath, details.fileAccessType, details.isDirectory]) : what
  }
  function here(origin: string, details: Electron.PermissionCheckHandlerHandlerDetails) {
    if (!details.isMainFrame || page.isDestroyed()) return false
    const url = URL.parse(origin)
    return !!url && local(url) && url.origin === URL.parse(page.getURL())?.origin &&
      (!details.securityOrigin || URL.parse(details.securityOrigin)?.origin === url.origin)
  }
  function allowed(kind: string, origin: string, details: Electron.PermissionCheckHandlerHandlerDetails) {
    if (!here(origin, details)) return false
    if (needsPress(kind)) return pressed()
    const what = wish(kind, details.mediaType)
    return !!what && grants.has(key(what, details))
  }
  async function permission(kind: string, details: Details) {
    const from = URL.parse(details.requestingUrl)?.origin, document = grants
    if (!from || !here(from, details)) return false
    if (needsPress(kind)) return pressed()
    const types = kind === 'media' ? details.mediaTypes : [undefined]
    if (!types?.length) return false
    for (const type of types) {
      const what = wish(kind, type)
      if (!what) return false
      if (grants.has(key(what, details))) continue
      const yes = await new Promise<boolean>(resolve => ask({ what, from }, a => resolve(!!a?.yes)))
      if (!yes || document !== grants) return false
      if (process.platform === 'darwin' && !fakeMedia && (what === 'camera' || what === 'microphone')) {
        if (!await systemPreferences.askForMediaAccess(what) || document !== grants) return false
      }
      document.add(key(what, details))
    }
    return true
  }

  page.on('select-bluetooth-device', (event, _devices, done) => { event.preventDefault(); done('') })
  page.on('login', (event, details, auth, done) => {
    event.preventDefault()
    const url = URL.parse(details.url)
    if (!url || !local(url) || auth.isProxy) return done()
    // One page can ask for its style sheet and several scripts before the user has answered.
    const key = JSON.stringify([url.origin, auth.scheme, auth.realm])
    const reply: Reply = a => {
      if (a?.yes && a.name !== undefined && a.password !== undefined) done(a.name, a.password)
      else done()
    }
    if (login) {
      if (login.key === key) login.replies.push(reply)
      else done()
      return
    }
    const replies = [reply]
    login = { key, replies }
    // A sign-in can hold a debugger command that was already sent to the previous document.
    untilLogin.abort()
    ask({ what: 'login', from: url.origin }, answer => {
      login = undefined
      untilLogin = new AbortController()
      for (const reply of replies) reply(answer)
    })
  })
  function reset() {
    grants = new Set()
    for (const id of [...waiting.keys()]) over(id)
    saving?.cancel()
  }
  function stopLogin() {
    for (const [id, { ask }] of waiting) if (ask.what === 'login') over(id)
  }
  // An address can turn into a download. Only a committed document replaces the old one.
  page.on('did-navigate', reset)
  page.on('did-start-navigation', event => {
    if (event.isMainFrame && !event.isSameDocument) stopLogin()
  })

  const tab = {
    permission, allowed, stopLogin,
    get pending() { return !!waiting.size },
    get login() { return !!login },
    get untilLogin() { return untilLogin.signal },
    repeat() { for (const [id, { ask }] of waiting) send({ is: 'asks', id, ...ask }) },
    download(item: DownloadItem) {
      if (saving || page.isDestroyed()) return false
      const name = item.getFilename(), size = item.getTotalBytes()
      const from = URL.parse(item.getURL())?.origin
      const source = from && from !== 'null' ? from : URL.parse(page.getURL())?.origin ?? ''
      let id: number | undefined
      saving = download(data, item, saved => {
        saving = undefined
        downloading(false)
        if (id) over(id)
        if (saved !== undefined) send({ is: 'saved', name: saved || name, ok: !!saved })
      })
      if (!saving) { send({ is: 'saved', name, ok: false }); return false }
      id = ask({ what: 'save', name, size, from: source }, a => {
        if (!a?.yes) saving?.cancel()
      })
      return true
    },
    async answer(a: Answer, choose: Choose) {
      const pending = waiting.get(a.id)
      if (!pending || (pending.choosing && a.yes)) return
      if (a.yes && pending.ask.what === 'save') {
        pending.choosing = true
        const path = await choose({ name: pending.ask.name! }).catch(() => null)
        if (path && waiting.has(a.id)) {
          downloading(true)
          await saving?.save(path)
          over(a.id, a)
        }
        pending.choosing = false
      } else over(a.id, a)
    },
    close() { requests.delete(page); reset() },
  }
  requests.set(page, tab)
  return tab
}
