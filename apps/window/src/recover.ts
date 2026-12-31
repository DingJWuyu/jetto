import { app, dialog, nativeTheme, type BrowserWindow } from 'electron'
import { setTimeout as wait } from 'node:timers/promises'
import { at } from '../../../ui/src/bridge.ts'
import { chatAddress } from './contract.ts'
import { Crashes, stopped } from './crash.ts'
import type { Link } from './link.ts'
import { drive, trace } from './test.ts'

export function recover(win: BrowserWindow, link: Link, present: () => Promise<void>, failed: (text: string) => void, offscreen: boolean, chat?: string) {
  const page = win.webContents, crashes = new Crashes()
  const address = chat ? chatAddress + chat : at.page
  let retry: NodeJS.Timeout | undefined
  let plain = false, attempt = 0, finished = 0

  // Even the page without a script stopped. The system dialog works without a renderer.
  async function ask() {
    if (offscreen) { trace('The window keeps stopping.'); return }
    const system = process.platform === 'win32' ? 'Windows' : 'this computer'
    const { response } = await dialog.showMessageBox({
      title: 'Jetto', buttons: ['Try again', 'Quit Jetto'], cancelId: 1,
      message: "Jetto's window keeps stopping. Your chats and files are safe, and agents go on.",
      detail: `Starting ${system} again or updating the graphics driver often helps.`,
    })
    if (win.isDestroyed()) return
    if (response === 0) void load(false)
    else app.quit()
  }

  async function load(stop: boolean) {
    if (win.isDestroyed()) return
    // The plain page follows the system theme, even if the interface chose another one.
    if (stop && process.platform === 'win32') {
      win.setTitleBarOverlay({ height: 40, color: '#00000000', symbolColor: nativeTheme.shouldUseDarkColors ? '#cdd0d6' : '#16171A' })
    }
    plain = stop
    const current = ++attempt
    try {
      await win.loadURL(stop ? stopped : address)
      // Only now and then the word about the first load is this late, and then the next page counts as failed.
      if (drive && process.env.JETTO_TEST_CRASH === 'start' && current === 3) throw new Error('A late word')
    } catch {
      // A crash during the load rejects this first. The event that says so comes just after, and has the next try.
      // That try can hear the late word about the load before it, so its own page has the last word.
      do await wait(1000)
      while (current === attempt && !page.isDestroyed() && page.isLoadingMainFrame())
      if (current !== attempt || win.isDestroyed() || page.isDestroyed()) return
      if (finished !== current) return stop ? ask() : failed("Jetto can't open its page.")
    }
    if (current !== attempt || win.isDestroyed() || page.isDestroyed()) return
    if (stop) await present()
    if (drive && !win.isDestroyed() && !page.isDestroyed()) {
      const name = chat ? 'Chat ' + chat : 'Interface'
      trace(stop ? 'Plain page loaded.' : `${name} loaded in ${page.getOSProcessId()}.`)
    }
  }

  page.on('did-finish-load', () => { finished = attempt })
  win.once('closed', () => clearTimeout(retry))
  page.on('render-process-gone', () => {
    ++attempt
    // The last word is on the screen, and the window ends with it.
    if (link.over || win.isDestroyed() || page.isDestroyed()) return
    const pause = crashes.next(performance.now())
    // The main connection also hears the news and answers its buttons, so it goes on without a page.
    if (chat) link.close()
    else link.withoutPage()
    if (plain) { void ask(); return }
    trace(pause === undefined ? 'Page stopped.' : `Page stopped. Trying again after ${pause} ms.`)
    if (chat && pause === undefined) return failed('The chat window keeps stopping.')
    retry = setTimeout(() => void load(pause === undefined), pause ?? 0)
  })
  page.on('will-navigate', event => {
    // When the interface can't be drawn, its own button loads it again.
    if (!plain && event.url.split('#')[0] === address) return
    event.preventDefault()
    if (!plain || win.isDestroyed() || page.isDestroyed() || page.getURL() !== stopped) return
    if (event.url === at.page || event.url === at.page + 'index.html') void load(false)
    else if (event.url === at.page + 'close') win.close()
    else if (event.url === at.page + 'quit') app.quit()
  })
  if (drive && !chat && process.env.JETTO_TEST_CRASH === 'start') {
    const early = setInterval(() => {
      const pid = page.getOSProcessId()
      if (!pid) return
      clearInterval(early)
      process.kill(pid, 'SIGKILL')
    }, 1)
  }
  if (drive && !chat && process.env.JETTO_TEST_CRASH === '1') page.once('did-navigate', () => process.kill(page.getOSProcessId(), 'SIGKILL'))
  return { start: () => load(false), came_back: () => crashes.cameBack() }
}
