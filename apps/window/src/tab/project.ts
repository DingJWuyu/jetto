// Only this view answers for its task's files. Chromium handles every other request, including redirects and streams.
import { session, type Session, type WebContents } from 'electron'
import { join } from 'node:path'
import type { Folders } from '../folders.ts'
import { sameName } from '../save-file.ts'
import { nothing, site } from '../site.ts'
import { drive, trace } from '../test.ts'
import { fileOf, files, local, ownSite } from './rules.ts'

// A choice in the native menu allows a single Save As dialog for that picture, in that document.
const pictures = new WeakMap<WebContents, { url: string; visible: () => boolean }>()
export function savePicture(page: WebContents, url: string, visible: () => boolean) {
  pictures.set(page, { url, visible })
  page.downloadURL(url)
}

const ready = new WeakSet<Session>()
const addresses = new WeakMap<WebContents, string>()
export function profile(data: string, project: string) {
  const ses = session.fromPath(join(data, 'browser', 'chromium', project))
  if (ready.has(ses)) return ses
  ready.add(ses)
  ses.setUserAgent(ses.getUserAgent().replace(/ (jetto|electron)\/\S+/gi, ''))
  if (process.platform !== 'darwin') {
    ses.setSpellCheckerDictionaryDownloadURL('http://127.0.0.1:9/')
    ses.setSpellCheckerLanguages(session.defaultSession.getSpellCheckerLanguages())
  }
  ses.setPermissionCheckHandler((_page, permission) => permission === 'fullscreen')
  ses.setPermissionRequestHandler((_page, permission, done) => done(permission === 'fullscreen'))
  ses.setDevicePermissionHandler(() => false)
  let refused = false
  ses.on('will-download', (event, item, page) => {
    const picture = page && pictures.get(page)
    // Electron 45.8.2 can report the page's origin even for webContents.downloadURL.
    if (picture && picture.visible() && picture.url === item.getURLChain()[0] &&
        (!item.getInitiatorOrigin() || item.getInitiatorOrigin() === URL.parse(page.getURL())?.origin)) {
      pictures.delete(page)
      if (drive && process.env.JETTO_POS) item.setSavePath(join(data, 'test-picture'))
      else item.setSaveDialogOptions({ defaultPath: sameName(item.getFilename()), properties: ['showOverwriteConfirmation'] })
      return
    }
    event.preventDefault()
    if (drive && !refused) { refused = true; trace('A download was refused.') }
  })
  ses.webRequest.onBeforeRequest((request, done) => {
    const url = URL.parse(request.url)
    const own = request.webContents ? addresses.get(request.webContents) : request.initiatorOrigin
    const deny = !url || (files(url) && url.origin !== own) || ['file:', 'jetto:', 'pic:', 'run:', 'doc:'].includes(url.protocol) ||
      (request.resourceType === 'mainFrame' && url.href !== 'about:blank' && !local(url))
    done({ cancel: deny })
  })
  // Only a request that escaped Fetch would reach the network. Nothing on port 80 may answer for us.
  ses.webRequest.onBeforeSendHeaders({ urls: ['*://*.files.localhost/*'] }, (_request, done) => done({ cancel: true }))
  return ses
}

type Paused = {
  requestId: string
  resourceType: string
  request: { url: string; method: string; headers: Record<string, string> }
}

export class ProjectFiles {
  private readonly folders: Folders
  private readonly task: string
  private readonly page: WebContents
  private base?: string
  private opening?: { url: string; base: string }

  constructor(folders: Folders, task: string, page: WebContents) {
    this.folders = folders
    this.task = task
    this.page = page
    addresses.set(page, ownSite(task))
    page.on('did-start-navigation', event => {
      if (event.isMainFrame && !event.isSameDocument) pictures.delete(page)
    })
  }

  async start() {
    const page = this.page
    // The debugger has no target until the first document has loaded.
    await page.loadURL('about:blank')
    if (page.isDestroyed()) return
    page.debugger.attach('1.3')
    page.debugger.on('message', (_event, method, params) => {
      if (method === 'Fetch.requestPaused') void this.serve(params).catch(() => {
        // A navigation can cancel the request while its file is being read.
        if (!page.isDestroyed()) void page.debugger.sendCommand('Fetch.failRequest',
          { requestId: params.requestId, errorReason: 'Failed' }).catch(() => {})
      })
    })
    await page.debugger.sendCommand('Fetch.enable', { patterns: [{ urlPattern: ownSite(this.task) + '/*' }] })
  }

  // Only the interface can choose a new folder. The old page may still be making requests while a new one loads.
  open(url: URL) {
    const file = fileOf(this.task, url)
    this.opening = file === null ? undefined : { url: url.href.split('#')[0], base: file.slice(0, file.lastIndexOf('/') + 1) }
  }
  arrived(url: string) {
    if (this.opening?.url === url.split('#')[0]) this.base = this.opening.base
    this.opening = undefined
  }

  private async serve({ requestId, resourceType, request }: Paused) {
    const page = this.page
    if (page.isDestroyed()) return
    const url = new URL(request.url), document = resourceType === 'Document'
    const base = document && this.opening?.url === request.url ? this.opening.base : this.base
    const own = document || URL.parse(page.getURL())?.origin === ownSite(this.task)
    const top = this.folders.task(this.task)
    const range = new Headers(request.headers).get('range')
    // Fetch.fulfillRequest takes the whole answer in one message. Even an open range must fit in one piece.
    const response = own && request.method === 'GET' && top && base !== undefined && url.origin === ownSite(this.task)
      ? await site(top, base, url.pathname, range, false) : nothing()
    if (page.isDestroyed()) return
    const { bytes, status, headers } = response
    if (!Buffer.isBuffer(bytes)) throw new Error()
    await page.debugger.sendCommand('Fetch.fulfillRequest', {
      requestId, responseCode: status, body: bytes.toString('base64'),
      responseHeaders: Array.from(headers, ([name, value]) => ({ name, value })),
    })
  }
}
