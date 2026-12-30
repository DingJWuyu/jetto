import { screen, type BrowserWindow, type WebContentsView } from 'electron'
import type { Area } from '../../../../ui/src/webpage.ts'

// The interface measures physical pixels, including its own zoom. Electron places views in display units.
export function display(win: BrowserWindow, view: WebContentsView) {
  const page = view.webContents, owner = win.webContents
  let at: Area | null = null, aside = false
  const visible = () => !win.isDestroyed() && !page.isDestroyed() && win.isVisible() && !!at && !aside
  function place(next: Area | null) {
    if (page.isDestroyed() || win.isDestroyed()) return
    at = next && next.width > 0 && next.height > 0 ? next : null
    aside = false
    if (!at) { view.setVisible(false); return }
    const scale = screen.getDisplayMatching(win.getBounds()).scaleFactor
    const dip = (n: number) => Math.round(n / scale)
    const x = dip(at.x), y = dip(at.y)
    view.setBounds({ x, y, width: dip(at.x + at.width) - x, height: dip(at.y + at.height) - y })
    view.setVisible(true)
  }
  function out() { place(null) }
  function leaving(event: Electron.Event<Electron.WebContentsDidStartNavigationEventParams>) {
    if (event.isMainFrame && !event.isSameDocument) out()
  }
  view.setVisible(false)
  win.contentView.addChildView(view)
  owner.on('did-start-navigation', leaving)
  owner.on('render-process-gone', out)
  return {
    visible, place,
    aside() {
      aside = true
      if (!page.isDestroyed()) view.setVisible(false)
    },
    close() {
      if (!owner.isDestroyed()) {
        owner.off('did-start-navigation', leaving)
        owner.off('render-process-gone', out)
      }
      if (!win.isDestroyed() && !page.isDestroyed()) win.contentView.removeChildView(view)
    },
  }
}

export async function picture(page: Electron.WebContents) {
  const image = await page.capturePage()
  if (image.isEmpty()) return null
  return 'data:image/jpeg;base64,' + image.toJPEG(88).toString('base64')
}
