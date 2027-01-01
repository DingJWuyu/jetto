import type { BrowserWindow, WebContents } from 'electron'

export function historyButtons(win: BrowserWindow, page: WebContents, visible: () => boolean, platform = process.platform) {
  const history = page.navigationHistory
  const step = (back: boolean) => {
    if (!(back ? history.canGoBack() : history.canGoForward())) return false
    if (back) history.goBack()
    else history.goForward()
    return true
  }
  let fromMouse: boolean | undefined
  page.on('before-mouse-event', (event, e) => {
    // Chromium reports side buttons even though Electron's type omits them.
    const button: string | undefined = e.button
    if ((button !== 'back' && button !== 'forward') || !visible()) return
    event.preventDefault()
    const back = button === 'back'
    if (platform === 'win32') {
      // Windows can send the matching command in the same turn as the button.
      fromMouse = back
      setImmediate(() => { fromMouse = undefined })
    }
    if (e.type === 'mouseUp') step(back)
  })

  if (platform === 'win32') {
    function command(_event: Electron.Event, name: string) {
      if ((name !== 'browser-backward' && name !== 'browser-forward') || !visible() || !page.isFocused()) return
      const back = name === 'browser-backward'
      if (back !== fromMouse) step(back)
    }
    win.on('app-command', command)
    page.once('destroyed', () => { if (!win.isDestroyed()) win.off('app-command', command) })
  }
  return step
}
