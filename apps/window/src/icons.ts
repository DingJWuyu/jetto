import { app, type BrowserWindow, nativeImage, type NativeImage, screen } from 'electron'
import { join } from 'node:path'
import { unavailable } from './contract.ts'
import { bitmap, bytes, fit, ico, picture, saved } from './icon.ts'
import { registry } from './process.ts'
import { read, replace } from './save.ts'
import { drive, keepPicture, trace } from './test.ts'

const mac = process.platform === 'darwin', windows = process.platform === 'win32'
const personal = 'Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize'

// The system and apps can have different colours. On Windows Server even a fresh nativeTheme could report the app's.
export async function lightTaskbar() {
  return windows && Number(await registry(personal, 'SystemUsesLightTheme')) > 0
}

export function icons(win: BrowserWindow, data: string, pale: boolean, windowsNow: () => BrowserWindow[], tray?: (icon: NativeImage) => void) {
  const file = join(data, 'appicon.bin'), cache = join(app.getPath('userData'), 'Jetto.ico')
  let both = saved(file), current: NativeImage | undefined

  function colour() {
    if (!tray) return
    const source = both ?? saved(file)
    if (!source) return
    const size = fit(Math.round(16 * screen.getPrimaryDisplay().scaleFactor))
    const { pixels, width, height } = bitmap(picture(source, pale, size), size, 0)
    tray(nativeImage.createFromBitmap(pixels, { width, height }))
  }
  if (tray) {
    const changed = (_: Electron.Event, _display: Electron.Display, metrics: string[]) => {
      if (metrics.includes('scaleFactor') || metrics.includes('bounds')) colour()
    }
    screen.on('display-metrics-changed', changed)
    win.once('closed', () => screen.off('display-metrics-changed', changed))
  }

  function dress(window: BrowserWindow) {
    if (current && !window.isDestroyed()) window.setIcon(current)
  }

  function show() {
    if (!both) return
    if (windows) {
      const image = ico(both, pale)
      if (!read(cache, image.length)?.equals(image)) replace(cache, image)
      const icon = nativeImage.createFromPath(cache)
      if (!icon.isEmpty()) current = icon
    } else {
      const { pixels, width, height } = bitmap(picture(both, false, 256), 256, mac ? 32 : 0)
      const icon = nativeImage.createFromBitmap(pixels, { width, height })
      if (mac) {
        app.dock!.setIcon(icon)
        if (drive) keepPicture('dock', icon)
      } else current = icon
    }
    if (current) windowsNow().forEach(dress)
    colour()
    if (drive) trace('Icon for ' + (pale ? 'light' : 'dark') + ' taskbar.')
  }

  if (mac && !both) app.dock!.setIcon(join(app.getAppPath(), 'icon.png'))
  show()
  if (windows) {
    let change = 0
    win.hookWindowMessage(0x001a, async () => { // WM_SETTINGCHANGE
      const at = ++change
      const light = await lightTaskbar()
      if (win.isDestroyed() || change !== at || pale === light) return
      pale = light
      show()
    })
  }
  function app_icon(pixels: unknown) {
    if (!(pixels instanceof Uint8Array) || pixels.length !== bytes || !(pixels.buffer instanceof ArrayBuffer)) throw unavailable
    if (!both?.equals(pixels)) {
      // IPC already made a private copy for the window.
      both = Buffer.from(pixels.buffer, pixels.byteOffset, pixels.byteLength)
      show()
      replace(file, both)
    }
    // Only Windows switches between these pictures when the system colours change.
    if (!windows) both = undefined
  }
  return { dress, app_icon }
}
