// Only this view answers for its task's files. Chromium handles every other request, including redirects and streams.
import { app, session, type Session, type WebContents } from 'electron'
import { join } from 'node:path'
import type { Location } from '../folders.ts'
import { sameName } from '../save-file.ts'
import { nothing, site } from '../site.ts'
import { drive, trace } from '../test.ts'
import { permissions, requests } from './asks.ts'
import { prepareDownloads } from './download.ts'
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
  ses.setUserAgent(ses.getUserAgent().replace(/ (jetto|electron)[^\s/]*\/\S+/gi, ''))
  if (process.platform !== 'darwin') {
    ses.setSpellCheckerDictionaryDownloadURL('http://127.0.0.1:9/')
    ses.setSpellCheckerLanguages(session.defaultSession.getSpellCheckerLanguages())
  }
  permissions(ses)
  prepareDownloads(data)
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
    if (page && requests.get(page)?.download(item)) return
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
  private readonly location: Location
  private readonly copy: string
  private readonly task: string
  private readonly page: WebContents
  private watching = false
  private turn = 0
  private arriving?: Promise<void>
  readonly folder: PageFolder

  constructor(location: Location, data: string, task: string, page: WebContents) {
    this.location = location
    this.copy = join(data, 'copies', task)
    this.task = task
    this.page = page
    this.folder = new PageFolder(task)
    addresses.set(page, ownSite(task))
    if (drive) page.on('devtools-opened', () => {
      const tools = !page.isDestroyed() && page.devToolsWebContents
      if (tools && inspectors.get(tools) === page) trace('Developer tools opened.')
    })
    page.on('did-start-navigation', event => {
      if (!event.isMainFrame || event.isSameDocument) return
      pictures.delete(page)
      if (this.own(event.url)) this.watch(true)
    })
    // A visit that ends without a new document leaves the page that was there.
    const here = () => { if (!page.isDestroyed()) this.watch(this.own(page.getURL())) }
    page.on('did-navigate', here)
    page.on('did-stop-loading', here)
  }

  // A task without a folder of its own works in its managed copy.
  get top() { return this.location.folder ?? this.copy }
  private own(url: string) { return URL.parse(url)?.origin === ownSite(this.task) }

  // Workers of project files wait at their start until the debugger answers for them. It has to know plain workers too:
  // they would wait forever, although the page's own session answers for them. On a website nothing may wait: its service
  // worker also belongs to the tabs of other chats.
  private watch(on: boolean) {
    if (on === this.watching) return
    this.watching = on
    void this.page.debugger.sendCommand('Target.setAutoAttach', { autoAttach: on, waitForDebuggerOnStart: on, flatten: true,
      filter: [{ type: 'worker' }, { type: 'service_worker' }, { exclude: true }] }).catch(() => {})
    if (!on) void this.forget().catch(() => {})
  }

  // Chromium looks for a newer service worker past the debugger and gets nothing, so an old one would go on showing old files.
  // Every visit that the user asks for starts without one, and the page registers it again.
  private forget() {
    return this.page.session.clearStorageData({ origin: ownSite(this.task), storages: ['serviceworkers'] })
  }
  // The user can ask for another visit or press Stop before this one begins. Only the last wish counts.
  async before(url: string) {
    const turn = ++this.turn
    await (this.own(url) && this.forget())
    return turn === this.turn && !this.page.isDestroyed()
  }
  stop() {
    this.turn++
    this.page.stop()
  }
  async reload(told: () => void, fresh: boolean) {
    const page = this.page
    if (!await this.before(page.getURL())) return
    told()
    if (fresh) page.reloadIgnoringCache()
    else page.reload()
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
    await this.forget()
    if (page.isDestroyed() || !addresses.has(page)) return
    page.debugger.attach('1.3')
    const intercept = (worker?: string) =>
      page.debugger.sendCommand('Fetch.enable', { patterns: [{ urlPattern: ownSite(this.task) + '/*' }] }, worker)
    page.debugger.on('message', (_event, method, params, worker) => {
      if (method === 'Fetch.requestPaused') void this.serve(params, worker || undefined).catch(() => {
        // A navigation can cancel the request while its file is being read.
        if (!page.isDestroyed()) void page.debugger.sendCommand('Fetch.failRequest',
          { requestId: params.requestId, errorReason: 'Failed' }, worker || undefined).catch(() => {})
      })
      else if (method === 'Target.targetCreated' && URL.parse(params.targetInfo.url)?.origin === ownSite(this.task))
        void page.debugger.sendCommand('Target.attachToTarget', { targetId: params.targetInfo.targetId, flatten: true }).catch(() => {})
      // A shared worker that starts again under the same session would wait for a debugger that thinks it runs.
      else if (method === 'Inspector.targetCrashed' && worker)
        void page.debugger.sendCommand('Target.detachFromTarget', { sessionId: worker }).catch(() => {})
      else if (method === 'Target.attachedToTarget') void intercept(params.sessionId).catch(() => {}).then(() =>
        params.waitingForDebugger && page.debugger.sendCommand('Runtime.runIfWaitingForDebugger', {}, params.sessionId)).catch(() => {})
    })
    await intercept()
    // A shared worker belongs to no page. The page's session answers for its script.
    await page.debugger.sendCommand('Target.setDiscoverTargets', { discover: true, filter: [{ type: 'shared_worker' }, { exclude: true }] })
  }

  // The visit can also end without a new document.
  private arrival() {
    const page = this.page
    return this.arriving ??= new Promise<void>(done => {
      const end = () => {
        clearTimeout(timer)
        page.off('did-navigate', end)
        page.off('did-stop-loading', end)
        this.arriving = undefined
        done()
      }
      const timer = setTimeout(end, 2000)
      page.on('did-navigate', end)
      page.on('did-stop-loading', end)
    })
  }

  private async serve({ requestId, resourceType, request }: Paused, worker?: string) {
    const page = this.page
    if (page.isDestroyed() || !addresses.has(page)) return
    const url = new URL(request.url), document = resourceType === 'Document'
    // On a busy computer a new document asks for its files before this process hears that it has arrived. Until then the
    // old document would count, and a website gets no files.
    if (this.folder.coming(request.url, page.getURL()) && page.isLoadingMainFrame()) await this.arrival()
    if (page.isDestroyed() || !addresses.has(page)) return
    // A first image can need its folder before the navigation notice. getURL reports the committed document.
    const base = this.folder.forPage(document ? request.url : page.getURL())
    const { top } = this
    const range = new Headers(request.headers).get('range')
    // Fetch.fulfillRequest takes the whole answer in one message. Even an open range must fit in one piece.
    const response = request.method === 'GET' && base !== undefined && url.origin === ownSite(this.task)
      ? await site(top, base, url.pathname, range, false) : nothing()
    if (page.isDestroyed() || !addresses.has(page)) return
    const { bytes, status, headers } = response
    if (top !== this.top || !Buffer.isBuffer(bytes)) throw new Error()
    await page.debugger.sendCommand('Fetch.fulfillRequest', {
      requestId, responseCode: status, body: bytes.toString('base64'),
      responseHeaders: Array.from(headers, ([name, value]) => ({ name, value })),
    }, worker)
  }
}
