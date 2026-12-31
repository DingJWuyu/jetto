import { app, BrowserWindow, screen } from 'electron'
import { once } from 'node:events'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { ours } from './bridge.ts'
import type { Chat } from './chats.ts'
import type { Link } from './link.ts'
import { type Kept, place, smallest } from './screen.ts'
import { drive, trace } from './test.ts'
import type { One } from './windows.ts'

export function make(link: Link, old: Kept | undefined, wayland: boolean, position: Electron.Point | undefined, dark: boolean, chat?: Chat): One {
  const start = place(screen, wayland, old, position), offscreen = !!position
  const win = new BrowserWindow({
    title: 'Jetto', alwaysOnTop: !wayland && !!chat?.saved.top, ...start.bounds, ...smallest, skipTaskbar: offscreen,
    icon: join(app.getAppPath(), process.platform === 'win32' ? 'icon.ico' : 'icon.png'),
    show: false, backgroundColor: dark ? '#131416' : '#ffffff', titleBarStyle: 'hidden',
    ...(process.platform === 'darwin' ? { trafficLightPosition: { x: 13, y: 12 } } : { frame: false }),
    ...(process.platform === 'win32' && { titleBarOverlay: { color: '#00000000', symbolColor: '#cdd0d6', height: 40 } }),
    webPreferences: {
      preload: join(app.getAppPath(), 'preload.js'), sandbox: true, contextIsolation: true,
      nodeIntegration: false, devTools: drive,
    },
  })
  // The native frame is measured during creation. At a fractional display scale, centring it
  // and then moving it can add a few pixels. Apply the corner and size together once it exists.
  if (!wayland && process.platform !== 'darwin') {
    const bounds = win.getBounds(), wanted = start.bounds
    if (drive) trace('Requested ' + JSON.stringify(wanted) + ', created ' + JSON.stringify(bounds) + '.')
    if (bounds.width !== wanted.width || bounds.height !== wanted.height) win.setBounds(wanted)
  }
  if (process.platform === 'linux' && !wayland) finishDrawing(win)
  return { win, page: win.webContents, link: chat ? link.other() : link, start }
}

// On X11 with software drawing, hiding a busy page can leave it waiting for its last
// frame. Give the compositor a moment to finish that frame without showing the window.
// A separate chat hides before it closes, and still has to save its draft then.
function finishDrawing(win: BrowserWindow) {
  const page = win.webContents
  let pending: NodeJS.Timeout | undefined
  win.on('show', () => clearTimeout(pending))
  win.on('hide', () => {
    if (page.isDestroyed() || page.isCrashed()) return
    const check = pending = setTimeout(() => {
      if (win.isDestroyed() || win.isVisible() || page.isDestroyed() || page.isCrashed() || !page.getBackgroundThrottling()) return
      if (drive) trace('Drawing the last hidden frame.')
      page.setBackgroundThrottling(false)
      setTimeout(() => { if (!page.isDestroyed()) page.setBackgroundThrottling(true) }, 100)
    }, 500)
    const answered = () => clearTimeout(check)
    void page.executeJavaScript('void 0').then(answered, answered)
  })
}

export function firstScreen({ win, page, start }: One, wayland: boolean, chat: boolean, ending: () => boolean, ready: () => void) {
  let painted = false
  const firstPaint = once(win, 'ready-to-show').then(() => { if (!chat) trace('First paint.') })
  page.ipc.on('screen', async (event, composer: unknown, corner: unknown) => {
    if (painted || ending() || win.isDestroyed() || !ours(page, event)) return
    if (drive && typeof composer === 'number') trace('Composer ready at ' + composer + ' ms.')
    start.align(win, corner)
    if (drive && corner) trace('Outer corner ' + JSON.stringify(corner) + ', aligned ' + JSON.stringify(win.getBounds()) + '.')
    await present()
  })
  let crashed = false

  async function present() {
    if (painted || ending() || win.isDestroyed()) return
    // Ask the compositor for a frame after the first screen has arrived. Animation frames can take
    // a second each in a hidden window. One pixel is enough and nothing from the picture is kept.
    // On Wayland there is no surface to capture until the compositor configures the painted window.
    if (!wayland) {
      await firstPaint
      if (win.isDestroyed() || page.isDestroyed() || ending()) return
      const pid = page.getOSProcessId()
      try {
        // Chromium rejects the picture of a page that stops only now and then, so the test does both.
        if (drive && !chat && process.env.JETTO_TEST_CRASH === 'paint' && !crashed) {
          crashed = true
          process.kill(pid, 'SIGKILL')
          throw new Error('The page stopped.')
        }
        await page.capturePage({ x: 0, y: 0, width: 1, height: 1 })
      } catch {
        // The page can stop while it is drawn. Then the next one shows the window, and it needs a moment to be heard of.
        await wait(1000)
        if (win.isDestroyed() || page.isCrashed() || page.getOSProcessId() !== pid) return
      }
    }
    if (painted || ending() || win.isDestroyed()) return
    if (!chat) trace(wayland ? 'Page ready for Wayland.' : 'Page painted.')
    painted = true
    ready()
  }
  return present
}
