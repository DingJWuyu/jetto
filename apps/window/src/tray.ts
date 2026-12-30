import { app, Menu, nativeImage, Tray } from 'electron'
import { join } from 'node:path'
import { shown } from './linux-tray.ts'
import { trayMenu } from './menus.ts'
import { drive, trace } from './test.ts'

const mac = process.platform === 'darwin', linux = process.platform === 'linux'

function image() {
  const icon = nativeImage.createFromPath(join(app.getAppPath(), process.platform === 'win32' ? 'icon.ico' : 'icon.png'))
  if (!mac) return icon
  const small = icon.resize({ width: 18 })
  small.addRepresentation({ scaleFactor: 2, buffer: icon.resize({ width: 36 }).toPNG() })
  small.setTemplateImage(true)
  return small
}

export function tray(open: Parameters<typeof trayMenu>[0], quit: () => void, offscreen: boolean) {
  let current: Tray | undefined, host: string | undefined
  function remove() {
    current?.destroy()
    current = undefined
  }
  function install(place: string) {
    if (host === place && current) return true
    remove()
    try {
      const menu = Menu.buildFromTemplate(trayMenu(open, quit))
      const icon = current = new Tray(image())
      icon.setToolTip('Jetto')
      icon.on('click', () => open())
      // A permanently attached NSMenu also opens on a left click. That click should just bring Jetto back.
      if (mac) {
        icon.setIgnoreDoubleClickEvents(true)
        icon.on('right-click', () => icon.popUpContextMenu(menu))
      } else icon.setContextMenu(menu)
      host = place
      if (drive) {
        trace('Tray on ' + place + '.')
        if (mac) {
          icon.on('mouse-enter', () => trace('Pointer over tray.'))
          icon.on('mouse-leave', () => trace('Pointer left tray.'))
          icon.on('mouse-down', () => trace('Tray button down.'))
          icon.on('mouse-up', () => trace('Tray button up.'))
          icon.on('click', () => trace('Tray clicked.'))
          icon.on('right-click', () => trace('Tray right-clicked.'))
        }
        menu.on('menu-will-show', () => trace('Tray menu ' + JSON.stringify(menu.items.map(item => item.label)) + '.'))
      }
      return true
    } catch {
      remove()
      return false
    }
  }

  // A panel can come and go while the window is open. Electron chooses the backend when creating the icon.
  async function available() {
    if (offscreen) return true
    if (!linux) return install('system') || mac
    const place = await shown()
    if (!place) { remove(); return false }
    return install(place)
  }

  return { available, remove, bounds: () => current?.getBounds() }
}
