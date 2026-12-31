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
import { profile, ProjectFiles } from './project.ts'
import { address, mayGo, PageUses, puttingAway, request } from './rules.ts'
import { type Send, state } from './state.ts'

const tabs = new Map<string, ReturnType<typeof make>>()
const rest = /^\d+$/.test(process.env.JETTO_BROWSER_REST ?? '') ? Number(process.env.JETTO_BROWSER_REST) : 300_000

function make(win: BrowserWindow, folders: Folders, offscreen: boolean, task: string, project: string, initial?: Area) {
  const owner = win.webContents, { seen } = outside(folders.data, offscreen)
  const view = new WebContentsView({ webPreferences: {
    session: profile(folders.data, project), sandbox: true, contextIsolation: true, nodeIntegration: false,
    safeDialogs: true, backgroundThrottling: false, disableHtmlFullscreenWindowResize: true, plugins: true,
    devTools: true, spellcheck: true, navigateOnDragDrop: false,
  } })
  const page = view.webContents, uses = new PageUses()
  let timer: NodeJS.Timeout | undefined, closed = false
  const send: Send = what => {
    if (closed && what.is !== 'rests') return
    if (!owner.isDestroyed() && !owner.isCrashed()) tell(owner, 'browser', { task, ...what })
  }
  const files = new ProjectFiles(folders, task, page)
  const asks = questions(page, folders.data, send)
  const current = state(page, task, files.folder, send, asks)
  const place = display(win, view, initial, out => {
    clearTimeout(timer)
    timer = undefined
    if (!out || uses.active) return
    const still = () => !closed && timer === turn && !uses.active
    const turn = timer = setTimeout(() => { if (still()) close() }, rest)
    void remember(folders.data, task, page, current, still).catch(() => {})
  })
  const keys = input(win, page, send, seen, place.visible)
  const go = navigation({ win, page, task, uses, seen, ask: current.leave, visible: place.visible })
  menu(win, page, keys, go, place.visible, seen)

  function close() {
    if (closed) return
    closed = true
    unwatch()
    files.close()
    asks.close()
    clearTimeout(timer)
    if (!win.isDestroyed()) win.off('closed', close)
    tabs.delete(task)
    place.close()
    if (!page.isDestroyed()) page.close({ waitForBeforeUnload: false })
    if (!tabs.size) finished()
    send({ is: 'rests' })
  }
  const unwatch = folders.watchTask(task, close)
  win.once('closed', close)
  page.once('destroyed', close)
  const ready = files.start().then(keys.watchWheel).catch(() => {
    close()
    throw new Refusal("The browser can't start.")
  })

  async function act(what: Do, choose: Choose, url?: URL) {
    await ready
    if (closed || page.isDestroyed() || win.isDestroyed()) return null
    switch (what.do) {
      case 'open':
        // A restored page stays behind its picture until the interface uncovers it.
        if (what.at && !what.scroll) place.place(what.at)
        current.open(url!, what.scroll)
        break
      case 'now': asks.repeat(); return current.now()
      case 'answer':
        if (what.yes && (!win.isVisible() || win.isMinimized())) throw unavailable
        // A user choosing a folder can take longer than the deadline for a call to the page.
        void asks.answer(what, choose)
        break
      case 'place': place.place(what.at); break
      case 'aside': place.aside(); break
      case 'back': keys.step(true); break
      case 'forward': keys.step(false); break
      case 'stop': page.stop(); break
      case 'reload': if (what.fresh) page.reloadIgnoringCache(); else page.reload(); break
      case 'scheme': await current.colour(what.scheme); break
      case 'zoom': current.zoom(what.to); break
      case 'scroll':
        await page.executeJavaScriptInIsolatedWorld(1, [{ code: `scrollBy({left:${what.x},top:${what.y},behavior:'instant'})` }])
        break
      case 'find': keys.find(what); break
      case 'tools': keys.tools(); break
      case 'picture': return picture(page)
      case 'clear': await page.session.clearData(); break
      case 'close': close(); break
      default: throw unavailable
    }
    return null
  }
  return { win, project, act }
}

export async function browser(win: BrowserWindow, folders: Folders, offscreen: boolean, args: unknown, choose: Choose) {
  if (win.isDestroyed()) throw unavailable
  const { task, project, what } = request(folders, args)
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
    return await Promise.race([tab.act(what, choose, url), new Promise<never>((_, reject) => {
      timeout = setTimeout(() => reject(new Refusal("The page doesn't answer.")), 20_000)
    })])
  } finally { clearTimeout(timeout) }
}
