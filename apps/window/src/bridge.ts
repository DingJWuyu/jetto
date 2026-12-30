import type { BrowserWindow, IpcMainEvent, IpcMainInvokeEvent, WebContents } from 'electron'
import type { Answer, Calls, Events } from '../../../ui/src/bridge.ts'
import type { Problem } from '../../../ui/src/protocol.ts'
import { isCall, isEvent, origin, unavailable } from './contract.ts'
import type { Link } from './link.ts'

// Check the frame which sent the message, including when a navigation is already under way.
export function ours(page: WebContents, event: IpcMainEvent | IpcMainInvokeEvent) {
  const frame = event.senderFrame
  return event.sender === page && !!frame && frame === page.mainFrame && frame.origin === origin
}

function tell<K extends keyof Events>(page: WebContents, name: K, value: Events[K]) {
  if (isEvent(name) && !page.isDestroyed() && page.mainFrame.origin === origin) page.send(name, value)
}

// The types describe what the interface sends. At this end the arguments are untrusted.
type Handlers = { [K in keyof Calls]?: (args: unknown) => Calls[K]['gives'] | Promise<Calls[K]['gives']> }
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object'

export function bridge(win: BrowserWindow, data: string, link: Link, desktop: Pick<Required<Handlers>, 'clock_hours' | 'app_icon'>) {
  const page = win.webContents
  const handlers: Handlers = {
    attach: () => link.attach(text => tell(page, 'engine', text)),
    data_folder: () => data,
    came_back: () => null,
    ...desktop,
    startup: () => null,
    editors: () => [],
    windows: what => {
      if (object(what) && what.do === 'list') return []
      throw unavailable
    },
    notification_sounds: args => {
      if (object(args) && args.edit === null) return null
      throw unavailable
    },
    window: what => {
      if (!object(what)) throw unavailable
      switch (what.do) {
        case 'close': return win.close()
        case 'minimise': return win.minimize()
        case 'maximise': return win.isMaximized() ? win.unmaximize() : win.maximize()
        case 'full_screen': return win.setFullScreen(!win.isFullScreen())
        default: throw unavailable
      }
    },
    dictation: args => {
      if (!object(args) || !object(args.what) || args.what.do !== 'state') throw unavailable
      return { can: false, settings: false, models: [], mic: false, getting: null, trouble: null }
    },
  }
  const missing: Problem = { kind: 'other', text: unavailable, detail: null }
  win.on('enter-full-screen', () => tell(page, 'full_screen', true))
  win.on('leave-full-screen', () => tell(page, 'full_screen', false))
  page.ipc.handle('call', (event, name: unknown, args: unknown): Answer<unknown> | Promise<Answer<unknown>> => {
    if (!ours(page, event)) return new Promise(() => {})
    if (!isCall(name)) return { no: unavailable }
    const handler = handlers[name]
    if (!handler) return { no: missing }
    try {
      const result = handler(args)
      return result instanceof Promise ? result.then(yes => ({ yes }), () => ({ no: unavailable })) : { yes: result }
    } catch { return { no: unavailable } }
  })
  page.ipc.on('send', (event, text: unknown) => { if (ours(page, event)) link.send(text) })
}
