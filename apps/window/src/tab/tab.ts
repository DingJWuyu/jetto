// A task has one page. It has no preload and shares neither its session nor its renderer with the interface.
import { type BrowserWindow, WebContentsView } from 'electron'
import { EventEmitter } from 'node:events'
import type { PageDo } from '../../../../ui/src/protocol.ts'
import type { Area, Do } from '../../../../ui/src/webpage.ts'
import { tell } from '../bridge.ts'
import { Refusal, unavailable } from '../contract.ts'
import { type Folders, isId } from '../folders.ts'
import type { PageQuestion } from '../link.ts'
import { outside } from '../outside.ts'
import type { One } from '../windows.ts'
import { act as agentAct, address as destination, no } from './agent.ts'
import { type Choose, questions } from './asks.ts'
import { display, finished } from './display.ts'
import { input } from './input.ts'
import { inspect, limited } from './inspect.ts'
import { last, picture, remember, sweep } from './last.ts'
import { menu } from './menu.ts'
import { navigation } from './navigation.ts'
import { point } from './point.ts'
import { profile, ProjectFiles } from './project.ts'
import { response } from './response.ts'
import { address, mayGo, PageUses, puttingAway, request } from './rules.ts'
import { type Send, state } from './state.ts'

export { quitDownloads } from './download.ts'

const tabs = new Map<string, ReturnType<typeof make>>()
const rest = /^\d+$/.test(process.env.JETTO_BROWSER_REST ?? '') ? Number(process.env.JETTO_BROWSER_REST) : 300_000
const goesOn = 20_000
const gone = "The page isn't open anymore."

function make(win: BrowserWindow, folders: Folders, offscreen: boolean, task: string, project: string, initial?: Area) {
  const location = folders.location(task), { seen } = outside(folders.data, offscreen)
  const view = new WebContentsView({ webPreferences: {
    session: profile(folders.data, project), sandbox: true, contextIsolation: true, nodeIntegration: false,
    safeDialogs: true, backgroundThrottling: false, disableHtmlFullscreenWindowResize: true, plugins: true,
    devTools: true, spellcheck: true, navigateOnDragDrop: false,
    // Electron checks a write after Save has emptied the file. The check cannot tell Save from Open.
    disableBlinkFeatures: 'FileSystemAccessLocal',
  } })
  const page = view.webContents, uses = new PageUses()
  const ended = new AbortController()
  let timer: NodeJS.Timeout | undefined, closed = false
  const send: Send = what => {
    if (closed && what.is !== 'rests' && what.is !== 'crashed') return
    const { owner } = place
    if (!owner.isDestroyed() && !owner.isCrashed()) tell(owner, 'browser', { task, ...what })
  }
  const files = new ProjectFiles(location, folders.data, task, page)
  const visit = new EventEmitter()
  let hidden = false, saving = false
  const asks = questions(page, folders.data, send, () => go.pressed(), active => {
    if (saving === active) return
    saving = active
    scheduleRest()
  }, () => {
    // On the first visit the panel needs the tab before it can show the question.
    if (!uses.active) return
    const { url, file } = current.now()
    send({ is: 'agent', url, file })
    visit.emit('change')
  })
  const current = state(page, task, files.folder, send, asks)
  page.on('did-stop-loading', () => visit.emit('change'))
  const place = display(win, view, initial, out => {
    hidden = out
    scheduleRest()
    if (!out) answers.repeat()
  })
  function scheduleRest() {
    clearTimeout(timer)
    timer = undefined
    if (closed || !hidden || saving || uses.active) return
    const still = () => !closed && timer === turn && !uses.active
    const turn = timer = setTimeout(() => { if (still()) close() }, rest)
    void remember(folders.data, task, page, current, still).catch(() => {})
  }
  const go = navigation({ place, page, task, uses, seen, ask: current.leave })
  const keys = input(place, page, files, send, seen, go.told)
  menu(place, page, keys, go, seen)
  const answers = response(page, send, place.visible)
  const agent = { visit, uses, held: () => asks.login, now: current.now, send, ...inspect(page) }

  function close() { end('rests') }
  function end(is: 'rests' | 'crashed') {
    if (closed) return
    closed = true
    ended.abort(new Refusal(gone))
    unwatch()
    files.close()
    asks.close()
    clearTimeout(timer)
    if (!place.win.isDestroyed()) place.win.off('closed', close)
    tabs.delete(task)
    place.close()
    answers.close()
    if (!page.isDestroyed()) page.close({ waitForBeforeUnload: false })
    if (!tabs.size) finished()
    send({ is })
  }
  let unwatch = folders.watchTask(task, close, location)
  // The asking connection can already know this task while its window awaits the first snapshot.
  location.project ??= project
  function home(to: BrowserWindow, next: Folders) {
    if (closed || to.isDestroyed() || place.win === to) return
    send({ is: 'rests' })
    if (!place.win.isDestroyed()) place.win.off('closed', close)
    place.home(to)
    keys.home(to)
    to.once('closed', close)
    unwatch()
    unwatch = next.watchTask(task, close, location)
  }
  win.once('closed', close)
  page.once('destroyed', close)
  page.once('render-process-gone', () => end('crashed'))
  const ready = files.start().then(() => keys.watch(answers.printing)).catch(() => {
    close()
    throw new Refusal("The browser can't start.")
  })

  async function open(url: URL, scroll?: [number, number], signal?: AbortSignal) {
    if (!await files.before(url.href) || closed) return
    if (signal) signal.throwIfAborted()
    else go.told()
    current.open(url, scroll)
  }

  async function use(id: string, what: PageDo, url: URL | undefined, folder: string | undefined, connection: AbortSignal) {
    const signal = AbortSignal.any([connection, ended.signal])
    signal.throwIfAborted()
    // The connection with the first file can be ahead of the window showing the chat.
    location.folder ??= folder
    if (folder !== location.folder) return no("This task isn't there.")
    if (uses.begin(id)) {
      scheduleRest()
      current.begin()
      place.draw()
    }
    try {
      await limited(signal, async active => {
        await ready
        active.throwIfAborted()
        answers.check()
        if (url) await open(url, undefined, active)
      })
      return await agentAct(what, agent, signal)
    } catch (error) {
      signal.throwIfAborted()
      throw error
    } finally {
      if (uses.finish(id) && !closed && hidden) timer = setTimeout(scheduleRest, goesOn)
    }
  }

  async function act(from: BrowserWindow, what: Do, choose: Choose, url?: URL) {
    await ready
    if (closed || page.isDestroyed() || from.isDestroyed()) return null
    if (from !== place.win) throw unavailable
    if (!puttingAway(what)) answers.check()
    switch (what.do) {
      case 'open':
        // A restored page stays behind its picture until the interface uncovers it.
        if (what.at && !what.scroll) place.place(what.at)
        await open(url!, what.scroll)
        break
      case 'now': asks.repeat(); answers.repeat(); return current.now()
      case 'answer':
        if (what.yes && (!from.isVisible() || from.isMinimized())) throw unavailable
        // A user choosing a folder can take longer than the deadline for a call to the page.
        void asks.answer(what, choose)
        break
      case 'place': place.place(what.at); break
      case 'aside': place.aside(); break
      case 'back': keys.step(true); break
      case 'forward': keys.step(false); break
      case 'stop':
        files.stop()
        asks.stopLogin()
        // A visit that hadn't begun yet ends without an event.
        send(current.now())
        break
      case 'reload': await keys.reload(what.fresh); break
      case 'scheme': await current.colour(what.scheme); break
      case 'zoom': current.zoom(what.to); break
      case 'scroll':
        await page.mainFrame.executeJavaScript(`scrollBy({left:${what.x},top:${what.y},behavior:'instant'})`)
        break
      case 'find': keys.find(what); break
      case 'tools': keys.tools(); break
      case 'picture': return picture(page)
      case 'marks': return point(page)
      case 'where': return point(page, files.top, what)
      case 'clear': await Promise.all([page.session.clearAuthCache(), page.session.clearData()]); break
      case 'close': close(); break
      default: throw unavailable
    }
    return null
  }
  return { get win() { return place.win }, project, act, use, home }
}

export function home(task: string, win: BrowserWindow, folders: Folders) {
  tabs.get(task)?.home(win, folders)
}

function create(win: BrowserWindow, folders: Folders, offscreen: boolean, task: string, project: string, at?: Area) {
  if (!tabs.size) void sweep(folders.data)
  const tab = make(win, folders, offscreen, task, project, at)
  tabs.set(task, tab)
  return tab
}

export async function agent(folders: Folders, offscreen: boolean, question: PageQuestion, signal: AbortSignal, owner: () => One) {
  const { task, what, id } = question, project = question.project || task
  if (!isId(task) || !isId(project)) return no("This task isn't there.")
  if (!folders.profile(task)) await limited(signal, active => folders.waitForTask(task, active))
  const top = folders.task(task)
  if (!top || folders.profile(task) !== project) return no("This task isn't there.")
  let url: URL | undefined
  if (what.do === 'open') {
    const to = await limited(signal, () => destination(top, what.at))
    url = to.url ? new URL(to.url) : address(task, to.path!)
    if (folders.task(task) !== top || folders.profile(task) !== project) return no("This task isn't there.")
  }
  signal.throwIfAborted()
  const { win, link } = owner()
  const { folder } = folders.location(task)
  const here = link.folders.location(task)
  if ((here.project && here.project !== project) || (here.folder && here.folder !== folder)) return no("This task isn't there.")
  let tab = tabs.get(task)
  if (win.isDestroyed() || (tab && (tab.win !== win || tab.project !== project))) return no(gone)
  if (!tab) {
    if (!url) return no('No page is open. Open one first.')
    tab = create(win, link.folders, offscreen, task, project)
  }
  return tab.use(id, what, url, folder, signal)
}

export async function browser(win: BrowserWindow, folders: Folders, offscreen: boolean, args: unknown, choose: Choose,
    owns: (task: string) => boolean) {
  if (win.isDestroyed()) throw unavailable
  const { task, project, what } = request(folders, args)
  if (!owns(task)) throw unavailable
  if (what.do === 'last') return last(folders.data, task)
  let tab = tabs.get(task), url
  if (tab && (tab.win !== win || (tab.project !== project && !puttingAway(what)))) throw unavailable
  if (what.do === 'open') {
    url = what.url !== undefined ? URL.parse(what.url) : address(task, what.path!)
    if (!url || !mayGo(task, url)) throw new Refusal("This address isn't on this computer.")
    tab ??= create(win, folders, offscreen, task, project, what.at)
  }
  if (!tab) return null
  let timeout: NodeJS.Timeout | undefined
  try {
    return await Promise.race([tab.act(win, what, choose, url), new Promise<never>((_, reject) => {
      timeout = setTimeout(() => reject(new Refusal("The page doesn't answer.")), 20_000)
    })])
  } finally { clearTimeout(timeout) }
}
