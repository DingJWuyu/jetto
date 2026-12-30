import { app, type BrowserWindow, nativeImage } from 'electron'
import { join } from 'node:path'
import { unavailable } from './contract.ts'
import { bitmap, bytes, ico, picture, saved } from './icon.ts'
import { registry } from './process.ts'
import { read, replace } from './save.ts'
import { dockPicture, drive, trace } from './test.ts'

const mac = process.platform === 'darwin', windows = process.platform === 'win32'
const personal = 'Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize'

// The system and apps can have different colours. On Windows Server even a fresh nativeTheme could report the app's.
export async function lightTaskbar() {
  return windows && Number(await registry(personal, 'SystemUsesLightTheme')) > 0
}

export function icons(win: BrowserWindow, data: string, pale: boolean) {
  const file = join(data, 'appicon.bin'), cache = join(app.getPath('userData'), 'Jetto.ico')
  let both = saved(file)

  function show() {
    if (!both) return
    if (windows) {
      const image = ico(both, pale)
      if (!read(cache, image.length)?.equals(image)) replace(cache, image)
      const icon = nativeImage.createFromPath(cache)
      if (!icon.isEmpty()) win.setIcon(icon)
    } else {
      const { pixels, width, height } = bitmap(picture(both, false, 256), 256, mac ? 32 : 0)
      const icon = nativeImage.createFromBitmap(pixels, { width, height })
      if (mac) {
        app.dock!.setIcon(icon)
        if (drive) dockPicture(icon)
      } else win.setIcon(icon)
    }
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
  return (pixels: unknown) => {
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
}
