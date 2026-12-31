// A task has one page. It has no preload and shares neither its session nor its renderer with the interface.
import { type BrowserWindow, WebContentsView } from 'electron'
import type { Area, Do } from '../../../../ui/src/webpage.ts'
import { tell } from '../bridge.ts'
import { Refusal, unavailable } from '../contract.ts'
import type { Folders } from '../folders.ts'
import { outside } from '../outside.ts'
import { type Choose, questions } from './asks.ts'
import { display, finished } from './display.ts'
import { input } from './input.ts'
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

function make(win: BrowserWindow, folders: Folders, offscreen: boolean, task: string, project: string, initial?: Area) {
  const location = folders.location(task), { seen } = outside(folders.data, offscreen)
  const view = new WebContentsView({ webPreferences: {
    session: profile(folders.data, project), sandbox: true, contextIsolation: true, nodeIntegration: false,
    safeDialogs: true, backgroundThrottling: false, disableHtmlFullscreenWindowResize: true, plugins: true,
    devTools: true, spellcheck: true, navigateOnDragDrop: false,
  } })
  const page = view.webContents, uses = new PageUses()
  let timer: NodeJS.Timeout | undefined, closed = false
  const send: Send = what => {
    if (closed && what.is !== 'rests' && what.is !== 'crashed') return
    const { owner } = place
    if (!owner.isDestroyed() && !owner.isCrashed()) tell(owner, 'browser', { task, ...what })
  }
  const files = new ProjectFiles(location, folders.data, task, page)
  let hidden = false, saving = false
  const asks = questions(page, folders.data, send, () => go.pressed(), active => {
    if (saving === active) return
    saving = active
    scheduleRest()
  })
  const current = state(page, task, files.folder, send, asks)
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
  const keys = input(place, page, files, send, seen)
  const go = navigation({ place, page, task, uses, seen, ask: current.leave })
  menu(place, page, files, keys, go, seen)
  const answers = response(page, send, place.visible)

  function close() { end('rests') }
  function end(is: 'rests' | 'crashed') {
    if (closed) return
    closed = true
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

  async function act(from: BrowserWindow, what: Do, choose: Choose, url?: URL) {
    await ready
    if (closed || page.isDestroyed() || from.isDestroyed()) return null
    if (from !== place.win) throw unavailable
    if (!puttingAway(what)) answers.check()
    switch (what.do) {
      case 'open':
        // A restored page stays behind its picture until the interface uncovers it.
        if (what.at && !what.scroll) place.place(what.at)
        if (!await files.before(url!.href) || closed) return null
        go.told()
        current.open(url!, what.scroll)
        break
      case 'now': asks.repeat(); answers.repeat(); return current.now()
      case 'answer':
        if (what.yes && (!from.isVisible() || from.isMinimized())) throw unavailable
        // A user choosing a folder can take longer than the deadline for a call to the page.
        void asks.answer(what, choose)
        break
      case 'place': place.place(what.at); break
      case 'aside': place.aside(); break
      case 'back': if (keys.step(true)) go.told(); break
      case 'forward': if (keys.step(false)) go.told(); break
      case 'stop':
        files.stop()
        asks.stopLogin()
        // A visit that hadn't begun yet ends without an event.
        send(current.now())
        break
      case 'reload': go.told(); await files.reload(what.fresh); break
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
  return { get win() { return place.win }, get saving() { return saving }, project, act, home }
}

// A download that the user has accepted, in any chat.
export const downloading = () => [...tabs.values()].some(tab => tab.saving)

export function home(task: string, win: BrowserWindow, folders: Folders) {
  tabs.get(task)?.home(win, folders)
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
    if (!tab) {
      if (!tabs.size) void sweep(folders.data)
      tab = make(win, folders, offscreen, task, project, what.at)
      tabs.set(task, tab)
    }
  }
  if (!tab) return null
  let timeout: NodeJS.Timeout | undefined
  try {
    return await Promise.race([tab.act(win, what, choose, url), new Promise<never>((_, reject) => {
      timeout = setTimeout(() => reject(new Refusal("The page doesn't answer.")), 20_000)
    })])
  } finally { clearTimeout(timeout) }
}
