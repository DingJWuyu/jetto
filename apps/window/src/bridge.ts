import type { BrowserWindow, IpcMainEvent, IpcMainInvokeEvent, WebContents, WebFrameMain } from 'electron'
import { isAbsolute } from 'node:path'
import type { Answer, Calls, Events } from '../../../ui/src/bridge.ts'
import type { Problem } from '../../../ui/src/protocol.ts'
import { allowed, isCall, isEvent, origin, Refusal, type Role, unavailable } from './contract.ts'
import type { Link } from './link.ts'
import { dropped } from './pictures.ts'

// An entry in the page's history can change the fragment without changing the document.
const isInterface = (frame: WebFrameMain) => frame.origin === origin && new URL(frame.url).pathname === '/'

// Check the frame which sent the message, including when a navigation is already under way.
export function ours(page: WebContents, event: IpcMainEvent | IpcMainInvokeEvent) {
  const frame = event.senderFrame
  return !page.isDestroyed() && event.sender === page && !!frame && frame === page.mainFrame && isInterface(frame)
}

// Asking a page that has just crashed for its frame throws. The windows after it in a list still have to hear the news.
function listens(page: WebContents) {
  try { return !page.isDestroyed() && !page.isCrashed() && isInterface(page.mainFrame) }
  catch { return false }
}

export function tell<K extends keyof Events>(page: WebContents, name: K, value: Events[K]) {
  if (isEvent(name) && listens(page)) page.send(name, value)
}

// The types describe what the interface sends. At this end the arguments are untrusted.
type Handlers = { [K in keyof Calls]?: (args: unknown) => Calls[K]['gives'] | Promise<Calls[K]['gives']> }
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object'

type Desktop = Pick<Required<Handlers>, 'came_back' | 'clock_hours' | 'app_icon' | 'window' | 'title_bar' | 'startup' | 'set_startup'> & Handlers

export function bridge(win: BrowserWindow, data: string, link: Link, role: Role, desktop: Desktop) {
  const page = win.webContents
  const handlers: Handlers = {
    attach: () => {
      // A page that comes back after a crash finds the window as it is.
      if (win.isFullScreen()) tell(page, 'full_screen', true)
      link.attach(text => tell(page, 'engine', text), state => tell(page, 'backing-up', state))
    },
    data_folder: () => data,
    ...desktop,
    notification_sounds: args => {
      if (object(args) && args.edit === null) return null
      throw unavailable
    },
    dictation: args => {
      if (!object(args) || !object(args.what) || args.what.do !== 'state') throw unavailable
      return { can: false, settings: false, models: [], mic: false, getting: null, trouble: null }
    },
  }
  const refused = (e: unknown) => ({ no: e instanceof Refusal ? e.problem : unavailable })
  const missing: Problem = { kind: 'other', text: unavailable, detail: null }
  win.on('enter-full-screen', () => { if (!win.isDestroyed()) tell(page, 'full_screen', true) })
  win.on('leave-full-screen', () => { if (!win.isDestroyed()) tell(page, 'full_screen', false) })
  page.ipc.handle('call', (event, name: unknown, args: unknown): Answer<unknown> | Promise<Answer<unknown>> => {
    if (win.isDestroyed() || !ours(page, event)) return new Promise(() => {})
    if (!isCall(name) || !allowed(role, name, args)) return { no: unavailable }
    const handler = handlers[name]
    if (!handler) return { no: missing }
    try {
      const result = handler(args)
      return result instanceof Promise ? result.then(yes => ({ yes }), refused) : { yes: result }
    } catch (e) { return refused(e) }
  })
  page.ipc.on('arrived', event => { event.returnValue = true })
  // No page call takes paths for a drop. Only the isolated preload can use this channel.
  page.ipc.on('drop', async (event, paths: unknown) => {
    if (win.isDestroyed() || !ours(page, event) || !Array.isArray(paths) || !paths.length ||
        !paths.every(p => typeof p === 'string' && isAbsolute(p) && !p.includes('\0'))) return
    const frame = event.senderFrame
    const kept = await dropped(data, paths)
    if (!win.isDestroyed() && listens(page) && page.mainFrame === frame) tell(page, 'dropped', kept)
  })
  page.ipc.on('send', (event, text: unknown) => { if (!win.isDestroyed() && ours(page, event)) link.send(text) })
}
