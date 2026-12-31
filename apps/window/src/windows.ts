// The main window and each chat have a page and a pipe of their own. Only the main window owns the tray and Quit.
import { app, type BrowserWindow, dialog, screen, type WebContents } from 'electron'
import type { Events } from '../../../ui/src/bridge.ts'
import type { Then } from '../../../ui/src/link.ts'
import { tell } from './bridge.ts'
import { type Chat, Chats, command, patience } from './chats.ts'
import { interfaceUrl, Refusal, unavailable } from './contract.ts'
import type { Link } from './link.ts'
import { nextChat, type place, smallest } from './screen.ts'
import { drive, trace } from './test.ts'

type Go = Events['jetto-go']
export type One = { win: BrowserWindow; page: WebContents; link: Link; start: ReturnType<typeof place> }
export type Own = One & { chat: Chat; focus: boolean; ready?: boolean; go?: Go; timer?: NodeJS.Timeout }
type Options = {
  data: string; offscreen: boolean; wayland: boolean; main: One
  make: (chat: Chat) => One
  load: (one: Own) => void
  home: (task: string, one: One) => void
  front: (go?: Go) => void
  changed: () => void
}

export function windows({ data, offscreen, wayland, main, make, load, home, front, changed }: Options) {
  const chats = new Chats(data)
  const all = new Map<number, One | Own>([[main.page.id, main]])
  let begun = false, ending = false

  function of(chat: Chat) {
    for (const one of all.values()) if ('chat' in one && one.chat === chat) return one
  }

  function announce() {
    const list = chats.list(!wayland)
    for (const { page } of all.values()) tell(page, 'chats', list)
    changed()
  }

  function show(one: Own) {
    const { win, page, focus } = one
    if (!one.ready || win.isDestroyed() || ending) return
    if (process.platform === 'darwin' && !offscreen && app.isHidden()) app.show()
    if (win.isMinimized()) win.restore()
    if (!win.isVisible()) {
      if (offscreen || (!focus && !wayland)) win.showInactive()
      else win.show()
    }
    if (focus && !offscreen) win.focus()
    if (one.go) { tell(page, 'jetto-go', one.go); one.go = undefined }
    if (drive) trace('Chat ' + one.chat.saved.task + ' shown.')
  }

  function bring(one: Own, go?: Go) {
    clearTimeout(one.timer)
    one.chat.pending = undefined
    one.chat.leaving = undefined
    one.focus = true
    one.go = go
    show(one)
  }

  function finish(chat: Chat, draft: Record<string, string> | null) {
    const left = chats.finish(chat, draft)
    if (!left) return
    // The chat has confirmed its draft. Chromium would hold it back for about a second more. The main page
    // writes it once again, and neither write has an order with the messages that tell of it.
    const { session } = main.page
    session.flushStorageData()
    setTimeout(() => session.flushStorageData(), 250)
    const one = of(chat)
    home(left.task, main)
    if (one && !one.win.isDestroyed()) one.win.destroy()
    if (left.then !== 'nothing') front()
    // Navigation consults the list. Send it before asking the main window to open the chat.
    announce()
    tell(main.page, 'chats-left', left)
  }

  function failed(one: Own) {
    if (ending || one.win.isDestroyed()) return
    one.chat.leaving = 'open'
    finish(one.chat, null)
  }

  async function blocked(one: Own, attempt: number, timedOut: boolean) {
    const { chat, win } = one
    if (ending || win.isDestroyed()) return
    const decision = chats.blocked(chat, attempt, timedOut)
    if (!decision) return
    clearTimeout(one.timer)
    const { ask, prompt } = decision
    let discard = false
    if (ask) {
      const title = 'Close this chat window?'
      const message = 'The chat hasn’t confirmed that it saved your draft. Closing now could lose text or attachments.'
      const buttons = ['Close anyway', 'Keep open']
      if (drive) trace('Question ' + JSON.stringify([title, ...buttons]))
      if (!offscreen) {
        // A sheet on a hidden window cannot be answered.
        one.focus = true
        show(one)
        const words = process.platform === 'darwin' ? { message: title, detail: message } : { title, message }
        const result = await dialog.showMessageBox(win, { ...words, buttons, cancelId: 1, defaultId: 1 }).catch(() => undefined)
        if (ending || win.isDestroyed()) return
        discard = result?.response === 0
      }
    }
    if (discard) {
      if (chats.approve(chat, prompt, true)) finish(chat, null)
    } else if (chats.cancel(chat, prompt)) bring(one)
  }

  function leave(chat: Chat, then: Then) {
    if (ending) return
    const attempt = chats.request(chat, then)
    if (!attempt) return
    const one = of(chat)
    if (!one?.ready) {
      // Until the first showing, only the previous window could have taken input.
      if (chats.approve(chat, attempt)) finish(chat, null)
      return
    }
    if (one.win.isDestroyed()) return
    one.win.hide()
    one.timer = setTimeout(() => void blocked(one, attempt, true), patience)
    tell(one.page, 'jetto-close', attempt)
  }

  function create(chat: Chat, focus: boolean) {
    const one: Own = { ...make(chat), chat, focus }
    const { win, page, link } = one, id = page.id
    all.set(id, one)
    win.on('close', event => {
      if (ending || win.isDestroyed()) return
      event.preventDefault()
      leave(chat, 'nothing')
    })
    win.once('closed', () => {
      all.delete(id)
      clearTimeout(one.timer)
      link.close()
    })
    try { load(one); home(chat.saved.task, one) }
    catch (e) { win.destroy(); throw e }
    return one
  }

  function ready(one: Own) {
    const { win, chat, start } = one
    if (ending || win.isDestroyed()) return
    start.remember(win, () => chats.save(), kept => {
      chat.saved.kept = kept
      // Pulling the edge by hand ends narrow mode.
      if (chat.saved.wide !== null && kept.width > smallest.minWidth + 60) {
        chat.saved.wide = null
        announce()
      }
    })
    if (start.large) win.maximize()
    one.ready = true
    if (!chat.pending) show(one)
    chats.save()
  }

  function begin() {
    if (begun || ending) return
    begun = true
    if (!chats.all.size) return
    for (const [task, chat] of chats.all) {
      try { create(chat, false) }
      catch { chats.all.delete(task) }
    }
    announce()
  }

  // A focused chat speaks for itself. Only the main page knows which of its chats are visible.
  function looking(task: string) {
    const at = ({ win, page }: One) => !win.isDestroyed() && !page.isDestroyed() && win.isVisible() && win.isFocused() &&
      !win.isMinimized() && !page.isCrashed() && interfaceUrl(page.getURL())
    if (at(main)) return 'main'
    const chat = chats.all.get(task), own = chat && of(chat)
    return own && at(own) ? 'chat' : 'away'
  }

  function go(task: string | null, where?: Go) {
    const chat = task && chats.all.get(task)
    if (!chat) return front(where)
    begin()
    const one = of(chat)
    if (one) bring(one, where)
    else front(where)
  }

  function open(task: string, mouse: boolean) {
    if (chats.all.has(task)) return go(task)
    begin()
    const last = [...chats.all.values()].findLast(c => c.saved.kept)?.saved.kept
    const kept = nextChat(screen, wayland, main.win.getBounds(), last, mouse)
    const chat = chats.add({ task, kept, top: false, wide: null })
    try { create(chat, true) }
    catch (e) { chats.all.delete(task); throw e }
    chats.save()
    announce()
  }

  function narrow({ win, chat }: Own, on: boolean) {
    const resize = () => {
      if (ending || win.isDestroyed()) return
      const [width, height] = win.getContentSize(), was = chat.saved.wide
      const next = on ? smallest.minWidth : was && was > 560 ? Math.round(was) : 900
      win.setContentSize(next, height)
      chat.saved.wide = on ? was ?? width : null
      chats.save()
      announce()
    }
    if (win.isMaximized()) {
      win.once('unmaximize', resize)
      win.unmaximize()
    } else resize()
  }

  function handle(me: One | Own, args: unknown) {
    const what = command(args)
    const own = 'chat' in me ? me : undefined
    if (me.win.isDestroyed()) throw unavailable
    // A page can still change its title while Jetto ends. Nobody there waits for the refusal, so it would be an error.
    if (ending) return new Promise<never>(() => {})
    switch (what.do) {
      case 'list': return chats.list(!wayland)
      case 'title': return me.win.setTitle(what.text)
      case 'open': return open(what.task, !!what.mouse)
      case 'go': return go(what.task, what.go)
      case 'leave': {
        // The sidebar may bring a chat back. A chat can hand over only its own draft.
        if (own && what.task !== undefined && what.task !== own.chat.saved.task) throw unavailable
        const chat = own?.chat ?? (what.task && chats.all.get(what.task))
        if (chat) leave(chat, what.then)
        return
      }
    }
    if (!own) throw unavailable
    switch (what.do) {
      case 'blocked': return blocked(own, what.attempt, false)
      case 'done':
        if (chats.approve(own.chat, what.attempt)) finish(own.chat, what.draft)
        return
      case 'top':
        if (wayland) throw new Refusal('This desktop doesn’t let a window stay on top by itself. Try the menu of its title bar.')
        me.win.setAlwaysOnTop(what.on)
        own.chat.saved.top = what.on
        chats.save()
        announce()
        return
      case 'narrow': return narrow(own, what.on)
    }
  }

  function allFront() {
    front()
    for (const one of all.values()) if ('chat' in one) bring(one)
  }
  function allBack() {
    for (const chat of chats.all.values()) leave(chat, 'nothing')
    // At a quiet start, return saved chats before showing the main window creates them.
    front()
  }

  return {
    all, begin, ready, failed, handle, go, looking, allFront, allBack,
    owner(task: string) {
      const chat = chats.all.get(task)
      return (chat && of(chat)) || main
    },
    owns(one: One | Own, task: string) {
      return chats.all.get(task) === ('chat' in one ? one.chat : undefined)
    },
    any: () => chats.all.size > 0,
    end() {
      ending = true
      if (begun && chats.all.size) chats.save()
    },
  }
}
