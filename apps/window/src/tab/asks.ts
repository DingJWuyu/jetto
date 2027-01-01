// A session belongs to a project. A permission belongs to one document of one tab.
import { systemPreferences, type DownloadItem, type Session, type WebContents } from 'electron'
import { basename } from 'node:path'
import type { Do, Line } from '../../../../ui/src/webpage.ts'
import { statSync } from '../disk.ts'
import { fakeMedia } from '../test.ts'
import { download } from './download.ts'
import { local } from './rules.ts'
import type { Send } from './state.ts'
import { wish } from './wish.ts'

type Answer = Extract<Do, { do: 'answer' }>
type Ask = Pick<Line, 'name' | 'size'> & { what: string; from: string }
type Reply = (answer?: Answer) => void
type Transfer = NonNullable<ReturnType<typeof download>>
type Details = Electron.MediaAccessPermissionRequest & Electron.FilesystemPermissionRequest
export type Choose = (args: { name: string }) => Promise<string | null>

let next = 0
export const requests = new Map<WebContents, ReturnType<typeof questions>>()

export function permissions(ses: Session) {
  ses.setDevicePermissionHandler(() => false)
  ses.setDisplayMediaRequestHandler((_request, done) => done(null))
  ses.setPermissionCheckHandler((page, permission, origin, details) => {
    if (permission === 'fullscreen') return true
    if (permission === 'fileSystem') return file(ses, origin, details)
    return !!page && !!requests.get(page)?.allowed(permission, origin, details)
  })
  ses.setPermissionRequestHandler((page, permission, done, details) => {
    if (permission === 'fullscreen') return done(true)
    const tab = requests.get(page)
    if (!tab) return done(false)
    void tab.permission(permission, details).then(done, () => done(false))
  })
}

type File = Electron.PermissionCheckHandlerHandlerDetails
function empty(path: string) {
  try { return statSync(path).size === 0 } catch { return false }
}

// Electron leaves out the page when it checks a file, and gives the same check after Save and after Open.
// The user has chosen every file in a dialog or dropped it on the site, but a site can also keep one in its storage.
// A document that the user hasn't used yet gets none of them back.
function file(ses: Session, origin: string, details: File) {
  const from = URL.parse(origin)
  if (!from || !local(from) || !details.filePath) return false
  const tabs = [...requests].filter(([page]) => !page.isDestroyed() && page.session === ses &&
    URL.parse(page.getURL())?.origin === from.origin)
  if (tabs.some(([, tab]) => tab.granted(details))) return true
  // During a drop and after a system dialog neither page has the focus.
  const tab = (tabs.find(([page]) => page.isFocused()) ?? tabs.find(([, tab]) => tab.visible()) ?? tabs[0])?.[1]
  if (!tab) return false
  const used = tabs.some(([, tab]) => tab.used)
  if (!details.isDirectory && details.fileAccessType === 'readable') return used
  // Save empties the file before this check. An empty file has nothing to lose.
  if (!details.isDirectory && used && empty(details.filePath)) {
    tab.grant(details)
    return true
  }
  // Chromium cannot wait for the user here. It refuses this time, and the file keeps its contents.
  tab.wants(from.origin, details)
  return false
}

function needsPress(kind: string) {
  return kind === 'clipboard-sanitized-write' || kind === 'pointerLock'
}

export function questions(page: WebContents, data: string, send: Send, pressed: () => boolean, visible: () => boolean,
    downloading: (active: boolean) => void, asking: () => void) {
  const waiting = new Map<number, { ask: Ask; reply: Reply; choosing?: boolean; transfer?: Transfer }>()
  let grants = new Set<string>(), refused = new Set<string>(), used = false
  const folders = new Map<string, Promise<boolean>>()
  // The next document and the one on screen can wait for the same sign-in.
  let login: { key: string; replies: Reply[]; next: boolean; here: boolean } | undefined
  // The address that the page itself is on its way to, as opposed to a frame in it.
  let going: string | undefined
  let untilLogin = new AbortController()
  // All of them, and those with a place to go.
  const transfers = new Set<Transfer>(), accepted = new Set<Transfer>()

  function over(id: number, answer?: Answer) {
    const pending = waiting.get(id)
    if (!pending) return
    waiting.delete(id)
    send({ is: 'over', id })
    pending.reply(answer)
  }
  function ask(ask: Ask, reply: Reply, transfer?: Transfer) {
    for (const other of waiting.values()) if (other.ask.what === ask.what) { reply(); return }
    const id = ++next
    waiting.set(id, { ask, reply, transfer })
    asking()
    send({ is: 'asks', id, ...ask })
    return id
  }

  // File access is specific to the chosen file or folder, even in the same document. Changing includes reading.
  const fileKey = ({ filePath, isDirectory }: File, access: string) => JSON.stringify([filePath, isDirectory, access])
  const granted = (details: File) =>
    grants.has(fileKey(details, 'writable')) || grants.has(fileKey(details, details.fileAccessType!))
  const grant = (details: File) => { grants.add(fileKey(details, details.fileAccessType!)) }
  function aboutFile(from: string, details: File): Ask {
    const what = !details.isDirectory ? 'file' : details.fileAccessType === 'writable' ? 'files' : 'folder'
    return { what, from, name: basename(details.filePath!) }
  }
  function wants(from: string, details: File) {
    const question = aboutFile(from, details), key = fileKey(details, details.fileAccessType!), document = grants
    if (refused.has(key) || [...waiting.values()].some(other => other.ask.what === question.what)) return
    ask(question, a => {
      if (document !== grants) return
      if (a?.yes) grant(details)
      else refused.add(key)
    })
  }
  // After its dialog Chromium asks for reading and changing a folder at once. One answer serves both.
  async function folder(from: string, details: File) {
    if (!details.filePath) return false
    if (granted(details)) return true
    const { filePath, fileAccessType } = details, document = grants
    const asked = folders.get(filePath)
    if (asked) return asked
    const answer = new Promise<boolean>(resolve =>
      ask(aboutFile(from, details), a => resolve(!!a?.yes && document === grants)))
    if (fileAccessType === 'writable') folders.set(filePath, answer)
    const yes = await answer
    if (folders.get(filePath) === answer) folders.delete(filePath)
    if (yes) grant(details)
    return yes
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
    return !!what && grants.has(what)
  }
  async function permission(kind: string, details: Details) {
    const from = URL.parse(details.requestingUrl)?.origin, document = grants
    if (!from || !here(from, details)) return false
    if (needsPress(kind)) return pressed()
    if (kind === 'fileSystem') return folder(from, details)
    const types = kind === 'media' ? details.mediaTypes : [undefined]
    if (!types?.length) return false
    for (const type of types) {
      const what = wish(kind, type)
      if (!what) return false
      if (grants.has(what)) continue
      const yes = await new Promise<boolean>(resolve => ask({ what, from }, a => resolve(!!a?.yes)))
      if (!yes || document !== grants) return false
      if (process.platform === 'darwin' && !fakeMedia && (what === 'camera' || what === 'microphone')) {
        if (!await systemPreferences.askForMediaAccess(what) || document !== grants) return false
      }
      document.add(what)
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
    const next = details.isRequestForNavigation && page.isLoadingMainFrame() && details.url === going
    // The next document goes before what the one on screen still loads.
    if (next && login && login.key !== key) stopLogin()
    if (login) {
      if (login.key === key) { login.replies.push(reply); login.next ||= next; login.here ||= !next }
      else done()
      return
    }
    const replies = [reply]
    login = { key, replies, next, here: !next }
    // Only a sign-in for the next document holds the debugger. A background request leaves the page usable.
    if (page.isLoadingMainFrame()) untilLogin.abort()
    ask({ what: 'login', from: url.origin }, answer => {
      login = undefined
      untilLogin = new AbortController()
      for (const reply of replies) reply(answer)
    })
  })
  function reset() {
    grants = new Set()
    refused = new Set()
    used = false
    if (login) login.here = false
    // A download goes on while another page loads, and so does the question about it. A busy page can arrive after the user
    // has typed the next address. The sign-in for that one stays.
    for (const [id, { ask }] of [...waiting]) {
      if (ask.what !== 'save' && !(ask.what === 'login' && login?.next)) over(id)
    }
  }
  function stopLogin() {
    for (const [id, { ask }] of waiting) if (ask.what === 'login') over(id)
  }
  page.on('input-event', (_event, event) => {
    if (['mouseDown', 'keyDown', 'rawKeyDown'].includes(event.type)) used = true
  })
  // An address can turn into a download. Only a committed document replaces the old one.
  page.on('did-navigate', reset)
  page.on('did-start-navigation', event => {
    if (!event.isMainFrame || event.isSameDocument) return
    stopLogin()
    going = event.url
  })
  page.on('did-redirect-navigation', event => { if (event.isMainFrame) going = event.url })
  // Back to another place in the same document ends a visit without starting one.
  page.on('did-stop-loading', () => {
    if (!login?.next || page.isLoadingMainFrame()) return
    if (login.here) login.next = false
    else stopLogin()
  })

  const tab = {
    permission, allowed, granted, grant, wants, stopLogin, visible,
    get used() { return used },
    use() { used = true },
    get pending() { return !!waiting.size },
    get login() { return !!login },
    get untilLogin() { return untilLogin.signal },
    repeat() { for (const [id, { ask }] of waiting) send({ is: 'asks', id, ...ask }) },
    // One question about a file at a time, so that a page can't flood the panel. Accepted files arrive side by side.
    download(item: DownloadItem) {
      if (page.isDestroyed() || [...waiting.values()].some(({ ask }) => ask.what === 'save')) return false
      const name = item.getFilename(), size = item.getTotalBytes()
      const from = URL.parse(item.getURL())?.origin
      const source = from && from !== 'null' ? from : URL.parse(page.getURL())?.origin ?? ''
      let id: number | undefined
      const transfer = download(data, item, saved => {
        transfers.delete(transfer!)
        accepted.delete(transfer!)
        downloading(!!accepted.size)
        if (id) over(id)
        if (saved !== undefined) send({ is: 'saved', name: saved || name, ok: !!saved })
      })
      if (!transfer) { send({ is: 'saved', name, ok: false }); return false }
      transfers.add(transfer)
      id = ask({ what: 'save', name, size, from: source }, a => {
        if (!a?.yes) transfer.cancel()
      }, transfer)
      return true
    },
    async answer(a: Answer, choose: Choose) {
      const pending = waiting.get(a.id)
      if (!pending || (pending.choosing && a.yes)) return
      if (a.yes && pending.transfer) {
        pending.choosing = true
        const path = await choose({ name: pending.ask.name! }).catch(() => null)
        if (path && waiting.has(a.id)) {
          accepted.add(pending.transfer)
          downloading(true)
          await pending.transfer.save(path)
          over(a.id, a)
        }
        pending.choosing = false
      } else over(a.id, a)
    },
    close() {
      requests.delete(page)
      stopLogin()
      reset()
      for (const transfer of [...transfers]) transfer.cancel()
    },
  }
  requests.set(page, tab)
  return tab
}
