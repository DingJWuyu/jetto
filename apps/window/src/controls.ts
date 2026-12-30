// The page measures the bar in CSS pixels. The window and its buttons use unscaled screen units.
import type { BrowserWindow } from 'electron'
import type { Calls } from '../../../ui/src/bridge.ts'
import { unavailable, zoom } from './contract.ts'
import { drive, trace } from './test.ts'

type Bar = Calls['title_bar']['args']
const colour = (s: unknown) => typeof s === 'string' && /^#[0-9a-f]{6}$/i.test(s)

export function controls(win: BrowserWindow, remember: (theme: Bar['theme']) => void) {
  let bar: Bar | undefined
  const page = win.webContents
  function draw() {
    if (!bar || win.isFullScreen()) return
    const height = Math.round(bar.height * page.getZoomFactor())
    if (process.platform === 'win32') {
      // Leave the background clear. The page under it includes glass, the right sidebar and any open dialog.
      win.setTitleBarOverlay({ height, color: '#00000000', symbolColor: bar.sign })
    } else if (process.platform === 'darwin') {
      // AppKit centres the coloured disc eight points below the top of its button.
      win.setWindowButtonPosition({ x: 13, y: Math.round((height - 16) / 2) })
    }
    if (drive) trace(`Bar ${height} ${bar.back} ${bar.sign}.`)
  }
  win.on('leave-full-screen', draw)

  return {
    title_bar(value: unknown) {
      const b = value as Bar
      if (!b || typeof b.height !== 'number' || !(b.height >= 20 && b.height <= 100) || !colour(b.back) || !colour(b.sign)) throw unavailable
      if (b.theme !== 'light' && b.theme !== 'dark' && b.theme !== 'system') throw unavailable
      remember(b.theme)
      if (b.back !== bar?.back) win.setBackgroundColor(b.back)
      bar = b
      draw()
    },
    window(what: unknown) {
      if (!what || typeof what !== 'object' || !('do' in what)) throw unavailable
      switch (what.do) {
        case 'close': return win.close()
        case 'minimise': return win.minimize()
        case 'maximise': return win.isMaximized() ? win.unmaximize() : win.maximize()
        case 'full_screen': return win.setFullScreen(!win.isFullScreen())
        case 'zoom':
          if (!('to' in what) || !zoom(what.to)) throw unavailable
          page.setZoomFactor(what.to)
          draw()
          return
        default: throw unavailable
      }
    },
  }
}
