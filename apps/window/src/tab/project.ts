// Only this view answers for its task's files. Chromium handles every other request, including redirects and streams.
import { app, session, type Session, type WebContents } from 'electron'
import { join } from 'node:path'
import type { Folders } from '../folders.ts'
import { sameName } from '../save-file.ts'
import { nothing, site } from '../site.ts'
import { drive, trace } from '../test.ts'
import { files, local, ownSite, PageFolder } from './rules.ts'

// A choice in the native menu allows a single Save As dialog for that picture, in that document.
const pictures = new WeakMap<WebContents, { url: string; visible: () => boolean }>()
export function savePicture(page: WebContents, url: string, visible: () => boolean) {
  pictures.set(page, { url, visible })
  page.downloadURL(url)
}

const ready = new WeakSet<Session>()
const addresses = new WeakMap<WebContents, string>()
const inspectors = new WeakMap<WebContents, WebContents>()

// Electron sets page.devToolsWebContents only after the frontend loads. Its first
// request belongs to the remote contents created synchronously by openDevTools.
export function openTools(page: WebContents) {
  function created(_event: Electron.Event, tools: WebContents) {
    if (tools.getType() === 'remote' && tools.session === page.session) inspectors.set(tools, page)
  }
  app.once('web-contents-created', created)
  try { page.openDevTools({ mode: 'detach' }) }
  finally { app.off('web-contents-created', created) }
}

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
      if (drive && process.env.JETTO_POS) {
        item.setSavePath(join(data, 'test-picture'))
        item.once('done', (_event, state) => trace('Picture download ' + state + '.'))
      } else item.setSaveDialogOptions({ defaultPath: sameName(item.getFilename()), properties: ['showOverwriteConfirmation'] })
      return
    }
    event.preventDefault()
    if (drive && !refused) { refused = true; trace('A download was refused.') }
  })
  ses.webRequest.onBeforeRequest((request, done) => {
    const url = URL.parse(request.url)
    if (url?.protocol === 'devtools:') {
      const page = request.webContents && inspectors.get(request.webContents)
      return done({ cancel: url.host !== 'devtools' || !page || !addresses.has(page) })
    }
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
  readonly folder: PageFolder

  constructor(folders: Folders, task: string, page: WebContents) {
    this.folders = folders
    this.task = task
    this.page = page
    this.folder = new PageFolder(task)
    addresses.set(page, ownSite(task))
    if (drive) page.on('devtools-opened', () => {
      const tools = !page.isDestroyed() && page.devToolsWebContents
      if (tools && inspectors.get(tools) === page) trace('Developer tools opened.')
    })
    page.on('did-start-navigation', event => {
      if (event.isMainFrame && !event.isSameDocument) pictures.delete(page)
    })
  }

  close() {
    addresses.delete(this.page)
    pictures.delete(this.page)
  }

  async start() {
    const page = this.page
    // The debugger has no target until the first document has loaded.
    await page.loadURL('about:blank')
    if (page.isDestroyed() || !addresses.has(page)) return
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

  private async serve({ requestId, resourceType, request }: Paused) {
    const page = this.page
    if (page.isDestroyed() || !addresses.has(page)) return
    const url = new URL(request.url), document = resourceType === 'Document'
    // A first image can need its folder before the navigation notice. getURL reports the committed document.
    const base = this.folder.forPage(document ? request.url : page.getURL())
    const top = this.folders.task(this.task)
    const range = new Headers(request.headers).get('range')
    // Fetch.fulfillRequest takes the whole answer in one message. Even an open range must fit in one piece.
    const response = request.method === 'GET' && top && base !== undefined && url.origin === ownSite(this.task)
      ? await site(top, base, url.pathname, range, false) : nothing()
    if (page.isDestroyed() || !addresses.has(page)) return
    const { bytes, status, headers } = response
    if (top !== this.folders.task(this.task) || !Buffer.isBuffer(bytes)) throw new Error()
    await page.debugger.sendCommand('Fetch.fulfillRequest', {
      requestId, responseCode: status, body: bytes.toString('base64'),
      responseHeaders: Array.from(headers, ([name, value]) => ({ name, value })),
    })
  }
}
