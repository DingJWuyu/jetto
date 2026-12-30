import { BrowserWindow, screen, type WebContentsView } from 'electron'
import type { Area } from '../../../../ui/src/webpage.ts'
import { drive, trace } from '../test.ts'

let hidden: BrowserWindow | undefined
// A view in a window that has been hidden stops answering capturePage. One that has never been shown keeps drawing.
function away() {
  if (!hidden || hidden.isDestroyed()) hidden = new BrowserWindow({
    show: false, frame: false, skipTaskbar: true, focusable: false, width: 1280, height: 800,
    webPreferences: { sandbox: true, spellcheck: false, devTools: false, backgroundThrottling: false },
  })
  return hidden
}

export function finished() {
  if (hidden && !hidden.isDestroyed()) hidden.destroy()
  hidden = undefined
}

// The interface measures physical pixels, including its own zoom. Electron places views in display units.
export function bounds(at: Area, scale: number) {
  const dip = (n: number) => Math.round(n / scale)
  const x = dip(at.x), y = dip(at.y)
  return { x, y, width: dip(at.x + at.width) - x, height: dip(at.y + at.height) - y }
}

export function display(win: BrowserWindow, view: WebContentsView, rest: (out: boolean) => void) {
  const page = view.webContents, owner = win.webContents
  let at: Area | null = null, aside = false, host = win
  const live = () => !win.isDestroyed() && !page.isDestroyed()
  const visible = () => live() && host === win && win.isVisible() && !!at && !aside
  function move(to: BrowserWindow) {
    if (to === host) return
    if (!host.isDestroyed()) host.contentView.removeChildView(view)
    host = to
    host.contentView.addChildView(view)
  }
  function park() {
    if (!live() || host !== win) return
    move(away())
    const zoom = page.getZoomFactor()
    view.setBounds({ x: 0, y: 0, width: Math.round(1280 * zoom), height: Math.round(800 * zoom) })
    view.setVisible(true)
    if (drive) trace('Browser out of sight.')
    rest(true)
  }
  function show() {
    if (!live() || !at || !win.isVisible() || win.isMinimized()) return
    if (host !== win) {
      rest(false)
      move(win)
    }
    const scale = screen.getDisplayMatching(win.getBounds()).scaleFactor
    view.setBounds(bounds(at, scale))
    view.setVisible(!aside)
    if (drive) trace('Browser bounds ' + JSON.stringify(view.getBounds()) + ' at ' + scale)
  }
  function place(next: Area | null) {
    if (!live()) return
    at = next && next.width > 0 && next.height > 0 ? next : null
    aside = false
    if (!at || !win.isVisible() || win.isMinimized()) park()
    else show()
  }
  function out() { place(null) }
  function leaving(event: Electron.Event<Electron.WebContentsDidStartNavigationEventParams>) {
    if (event.isMainFrame && !event.isSameDocument) out()
  }
  view.setVisible(false)
  win.contentView.addChildView(view)
  owner.on('did-start-navigation', leaving)
  owner.on('render-process-gone', out)
  win.on('hide', park)
  win.on('minimize', park)
  win.on('show', show)
  win.on('restore', show)
  return {
    visible, place,
    aside() {
      aside = true
      if (live() && host === win) {
        view.setVisible(false)
        if (drive) trace('Browser aside.')
      }
    },
    close() {
      if (!owner.isDestroyed()) {
        owner.off('did-start-navigation', leaving)
        owner.off('render-process-gone', out)
      }
      if (!win.isDestroyed()) {
        win.off('hide', park)
        win.off('minimize', park)
        win.off('show', show)
        win.off('restore', show)
      }
      if (!host.isDestroyed() && !page.isDestroyed()) host.contentView.removeChildView(view)
    },
  }
}
