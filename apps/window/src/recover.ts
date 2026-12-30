import { app, dialog, nativeTheme, type BrowserWindow } from 'electron'
import { at } from '../../../ui/src/bridge.ts'
import { Crashes, stopped } from './crash.ts'
import type { Link } from './link.ts'
import { drive, trace } from './test.ts'

export function recover(win: BrowserWindow, link: Link, present: () => Promise<void>, failed: (text: string) => void, offscreen: boolean) {
  const page = win.webContents, crashes = new Crashes()
  let plain = false, attempt = 0

  // Even the page without a script stopped. The system dialog works without a renderer.
  async function ask() {
    if (offscreen) { trace('The window keeps stopping.'); return }
    const system = process.platform === 'win32' ? 'Windows' : 'this computer'
    const { response } = await dialog.showMessageBox({
      title: 'Jetto', buttons: ['Try again', 'Quit Jetto'], cancelId: 1,
      message: "Jetto's window keeps stopping. Your chats and files are safe, and agents go on.",
      detail: `Starting ${system} again or updating the graphics driver often helps.`,
    })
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
      await win.loadURL(stop ? stopped : at.page)
    } catch {
      // A crash during the first load also rejects its promise. The next try belongs to render-process-gone.
      if (current !== attempt || page.isDestroyed() || page.isCrashed()) return
      if (stop) return ask()
      return failed("Jetto can't open its page.")
    }
    if (current !== attempt || page.isDestroyed()) return
    if (stop) await present()
    if (drive) trace(stop ? 'Plain page loaded.' : `Interface loaded in ${page.getOSProcessId()}.`)
  }

  page.on('render-process-gone', () => {
    ++attempt
    link.close()
    const wait = crashes.next(performance.now())
    if (plain) { void ask(); return }
    trace(wait === undefined ? 'Page stopped.' : `Page stopped. Trying again after ${wait} ms.`)
    setTimeout(() => void load(wait === undefined), wait ?? 0)
  })
  page.on('will-navigate', event => {
    event.preventDefault()
    if (!plain || page.getURL() !== stopped) return
    if (event.url === at.page || event.url === at.page + 'index.html') void load(false)
    else if (event.url === at.page + 'close') win.close()
    else if (event.url === at.page + 'quit') app.quit()
  })
  return { start: () => load(false), came_back: () => crashes.cameBack() }
}
