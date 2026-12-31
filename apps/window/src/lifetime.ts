import { app, type BrowserWindow, dialog, Menu, Notification, powerMonitor, shell, type WebContents } from 'electron'
import { setTimeout as wait } from 'node:timers/promises'
import type { Events } from '../../../ui/src/bridge.ts'
import { tell } from './bridge.ts'
import { Drafts } from './drafts.ts'
import type { Link } from './link.ts'
import { macMenu } from './menus.ts'
import { inside, News } from './news.ts'
import { type Act, type Notifications, plainly, withdraw } from './notify.ts'
import { linuxNotifications } from './notify-linux.ts'
import { macNotifications } from './notify-mac.ts'
import { group, register, windowsNotifications } from './notify-win.ts'
import { outside } from './outside.ts'
import { play } from './play.ts'
import { start } from './process.ts'
import { type Question, quit } from './quitting.ts'
import { commands, drive, trace } from './test.ts'
import { tray } from './tray.ts'
import { updatesFor } from './update-window.ts'
import { waiting } from './waiting.ts'
import type { windows } from './windows.ts'

const mac = process.platform === 'darwin', linux = process.platform === 'linux'

function notifications(data: string, act: Act): Notifications {
  if (process.platform === 'win32') return windowsNotifications(Notification, act, group(data), register(data, app.getAppPath()))
  const sound = () => { void play(false, () => shell.beep()) }
  const plain = plainly(sound)
  if (linux) return linuxNotifications(act, plain, sound)
  return macNotifications(Notification, act, () => powerMonitor.getSystemIdleState(1) === 'locked',
    /\.app\/Contents\/MacOS\/[^/]+$/.test(process.execPath), plain)
}

export function lifetime(win: BrowserWindow, data: string, link: Link, chats: ReturnType<typeof windows>, offscreen: boolean, visible: boolean,
    firstShow: () => () => void, over: () => Promise<void> | undefined) {
  const page = win.webContents, session = page.session
  const drafts = new Drafts(() => [...chats.all.values()].filter(w => !w.page.isDestroyed()).map(w => w.page))
  const updates = updatesFor(page, data, link, drafts, end)
  let painted = false, ending = false, change = 0
  const desktop = offscreen ? undefined : notifications(data, what => {
    if (!ending && !win.isDestroyed()) act(what)
  })
  const { note, firstClose, sounds, announce, actions } = outside(data, offscreen, desktop)
  const act = actions(chats.go, (task, question, choice) => link.answer(task, question, choice))
  const icon = tray(() => [...chats.all.values()].map(w => w.win), act, () => app.quit(), offscreen)
  const count = waiting(tasks => offscreen ? note('waiting ' + tasks.length) : icon.waiting(tasks))
  const news = new News()
  link.observe = push => {
    if (ending || win.isDestroyed()) return
    for (const notice of news.announcements(push)) {
      const looking = offscreen || notice.kind === 'over' ? 'away' : chats.looking(notice.task)
      if (looking === 'away') announce(notice)
      if (drive && looking === 'chat') trace('News already in the chat window.')
      if (looking === 'main') {
        const event = inside(notice)
        if (event) tell(page, 'jetto-news', event)
      }
    }
    count(push)
  }
  let save: (() => void) | undefined, go: Events['jetto-go'] | undefined
  let answer: ((yes: boolean) => void) | undefined, deadline: NodeJS.Timeout | undefined

  function away() {
    if (!ending) updates.away(painted && !win.isDestroyed() && !win.isVisible() && !chats.any())
  }

  function front(where?: Events['jetto-go']) {
    if (ending || win.isDestroyed()) return
    change++
    visible = true
    if (where) go = where
    if (painted) present()
  }

  // Only a new request to come forward can cancel a pending Close. The first paint can arrive during that check.
  function present() {
    if (ending || win.isDestroyed()) return
    if (mac && !offscreen && app.isHidden()) app.show()
    const back = !win.isVisible() && !!save
    save ??= firstShow()
    if (win.isMinimized()) win.restore()
    if (!win.isVisible()) {
      if (offscreen) win.showInactive()
      else win.show()
    }
    if (!offscreen) win.focus()
    chats.begin()
    if (go) { tell(page, 'jetto-go', go); go = undefined }
    if (drive && back && win.isVisible()) trace('Window back.')
  }

  // Neither a late panel nor an X11 tray can reach an icon created before it was ready.
  // Only a quiet start needs the window brought forward when neither appears.
  async function begin() {
    for (let attempt = 0; !ending; attempt++) {
      if (await icon.available()) return
      if (!linux || attempt === 15) {
        if (!visible) front()
        return
      }
      await wait(2000)
    }
  }

  async function close() {
    if (link.quitting.taken || ending) return
    const at = ++change
    const hide = await icon.available()
    if (at !== change || ending || link.quitting.taken || win.isDestroyed()) return
    if (!hide) { app.quit(); return }
    visible = false
    win.hide()
    firstClose()
  }

  // `now`: the system ends the program as soon as this returns.
  function end(now = false) {
    if (ending) return
    ending = true
    updates.close()
    const downloads = over()
    chats.end()
    save?.()
    const leave = () => {
      session.flushStorageData()
      for (const one of chats.all.values()) one.link.close()
      icon.remove()
      trace('Window quitting.')
      // A hung page cannot be allowed to stop the choice to discard, or the end of a session.
      app.exit(0)
    }
    const cleared = withdraw(desktop)
    if (!painted || now) return leave()
    session.flushStorageData()
    // The last word can still be in the composer's delayed save, also after the checks of Quit.
    // The answer of a page can overtake what it wrote just before: the two go to Chromium's store by different ways.
    const saved = drafts.ask(1000, true).then(() => wait(250))
    // Give the service at most one second, alongside the last save.
    void Promise.allSettled([saved, cleared, downloads]).then(leave)
  }

  async function ask({ title, message, buttons, line }: Question, parent = false) {
    if (ending) return false
    // Without a window on the screen a Mac shows a question that holds the whole program, also when the session ends.
    if (title === 'Jetto is still open') chats.allFront()
    else if (!parent && (mac || title !== 'Quit without checking drafts?')) front()
    if (drive) trace('Question ' + JSON.stringify([title, ...buttons]))
    if (offscreen) {
      note(line)
      if (drive && process.env.JETTO_TEST_ASK === '1') return new Promise<boolean>(resolve => { answer = resolve })
      return false
    }
    const cancelId = buttons.length - 1
    const question = mac && title !== 'Jetto' ? { message: title, detail: message } : { title, message }
    const options = { ...question, buttons, defaultId: cancelId, cancelId }
    const over = parent ? [...chats.all.values()].map(w => w.win).find(w => w.isVisible()) : mac && win.isVisible() ? win : undefined
    const result = over ? await dialog.showMessageBox(over, options) : await dialog.showMessageBox(options)
    return result.response === 0
  }

  async function request(signingOut = false, restart?: () => boolean) {
    // Before the first picture there is nothing to lose. Electron can hand us a signal from then as Quit.
    if (!painted) return end()
    // Claim as soon as the restart or Quit lets go. Waiting for the helper here lets the old engine reconnect.
    const stopped = signingOut && updates.cancelRestart()
    if (signingOut && link.quitting.taken) await link.quitting.wait()
    const cancel = link.quitting.claim()
    if (!cancel || ending) {
      if (drive && !ending) trace('Quit already pending.')
      return
    }
    try {
      if (stopped) await stopped
      const result = await quit({
        check: last => drafts.check(last), thaw: () => { if (!ending) drafts.thaw() },
        stop: () => { trace('Quit asks the engine to stop.'); return link.stopEngine() }, ask,
      }, signingOut)
      if (result !== 'cancel') {
        const whole = result === 'stopped' && !ending && !deadline && !page.isDestroyed()
        if (whole) trace('Engine confirmed stop.')
        if (restart && !ending) {
          // The last check of the drafts holds the text boxes.
          if (!restart()) return drafts.thaw()
        } else if (whole) {
          // An update waits for the next Quit when Jetto only starts again with its protection.
          await updates.atQuit()
        }
        end()
      }
    } finally {
      if (!ending) {
        if (signingOut) {
          clearTimeout(deadline)
          deadline = undefined
        }
        cancel()
        trace('Quit cancelled.')
      }
    }
  }

  function shutdown(signingOut = mac) {
    if (ending || deadline) return
    session.flushStorageData()
    if (signingOut) {
      // Electron routes the following terminate: through before-quit. Let that event wait for this one decision.
      deadline = setTimeout(() => end(), 25_000)
      void request(true)
    } else end()
  }

  win.on('show', away)
  win.on('hide', away)
  win.on('close', event => {
    event.preventDefault()
    if (ending) return
    session.flushStorageData()
    void close()
  })
  app.on('before-quit', event => {
    event.preventDefault()
    if (!ending) void request()
  })
  if (mac) app.on('activate', (_, any) => {
    trace('Dock reopen.')
    if (!ending && !win.isDestroyed() && (!any || !win.isVisible() || win.isMinimized())) act('open|')
  })
  if (process.platform === 'win32') {
    win.on('query-session-end', () => {
      session.flushStorageData()
      void drafts.ask().then(() => session.flushStorageData())
    })
    win.on('session-end', () => {
      // Electron can terminate the process as soon as this handler returns. The renderer and
      // Chromium's storage service run independently, but a promise on this thread cannot finish.
      const pause = new Int32Array(new SharedArrayBuffer(4))
      void drafts.ask(1000, true)
      Atomics.wait(pause, 0, 0, 500)
      session.flushStorageData()
      Atomics.wait(pause, 0, 0, 250)
      end(true)
    })
  } else {
    for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP'] as const) process.on(signal, () => end())
    // Electron counts who listens for `shutdown` just before it adds the first listener of any kind.
    // On Linux that one would hear nothing, so another has to come first. Sleep can end with an empty battery.
    powerMonitor.on('suspend', () => session.flushStorageData())
    powerMonitor.on('shutdown', (event?: Electron.Event) => {
      // Linux goes on at once unless this event is prevented. Our end lets it go on.
      if (linux) event?.preventDefault()
      shutdown()
    })
  }
  let separate: boolean | undefined
  function menus() {
    const any = chats.any()
    if (any === separate) return
    separate = any
    away()
    const items = any ? { front: chats.allFront, back: chats.allBack } : undefined
    icon.windows(items)
    Menu.setApplicationMenu(mac ? Menu.buildFromTemplate(macMenu(act, () => app.quit(), items)) : null)
  }
  menus()
  if (drive) {
    win.on('hide', () => trace('Window hidden.'))
    if (mac) {
      win.on('show', () => trace('Window visible.'))
      win.on('focus', () => trace('Window focused.'))
      win.on('blur', () => trace('Window lost focus.'))
    }
    commands(command => {
      if (command === 'hide' && !win.isDestroyed()) win.hide()
      if (command === 'show') front()
      if (command.startsWith('act ') && !ending) act(command.slice(4))
      if (command === 'quit') app.quit()
      if (command === 'end') end()
      if (command === 'shutdown') powerMonitor.emit('shutdown')
      if (command === 'sign-out') { shutdown(true); trace('Signing out.') }
      if (command === 'yes' || command === 'no') { answer?.(command === 'yes'); answer = undefined }
      if (command === 'tray') trace('Tray bounds ' + JSON.stringify(icon.bounds()))
    })
  }
  void begin()
  return {
    front, menus, number: icon.number,
    async ask(question: Question) {
      // Quit can bring a quiet window to the screen for the first time.
      while (!ending && link.quitting.taken) await link.quitting.wait()
      if (!ending) return ask(question, true)
    },
    restart: (launcher: string, here: () => boolean) => request(false, () => {
      if (!here()) return false
      // Electron's relauncher lives on the AppImage mount that goes away with this window.
      // The system shell waits for our pipe to close on exit before starting the permanent launcher.
      const args = process.argv.slice(1).filter(a => a !== '--no-sandbox' && a !== '--tray')
      start('/bin/sh', ['-c', 'read -r wait; exec "$@"', 'jetto', launcher, ...args],
        { detached: true, stdio: ['pipe', 'ignore', 'ignore'] }).unref()
      return true
    }),
    notification_sounds: (args: unknown) => sounds.notification_sounds(args),
    news_sound: (args: unknown) => sounds.news_sound(args, () => { void play(offscreen, () => shell.beep()) }),
    colour: offscreen || mac ? undefined : icon.colour,
    ready() {
      painted = true
      if (visible) present()
      else trace('Quiet start.')
      away()
    },
    updates(from: WebContents, what: unknown) {
      if (what && typeof what === 'object' && 'do' in what && what.do === 'typed') {
        drafts.reply(from, what)
        if (from === page) return updates.answer({ do: 'state' })
        return
      }
      return updates.answer(what)
    },
  }
}
