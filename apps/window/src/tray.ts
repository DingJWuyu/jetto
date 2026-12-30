import { app, type BrowserWindow, Menu, nativeImage, type NativeImage, Tray } from 'electron'
import { join } from 'node:path'
import { badge } from './badge.ts'
import { launcher } from './bus.ts'
import { shown } from './linux-tray.ts'
import { type ChatMenu, trayMenu } from './menus.ts'
import { drive, keepPicture, trace } from './test.ts'
import type { Waiting } from './waiting.ts'

const mac = process.platform === 'darwin', linux = process.platform === 'linux'

function image() {
  const icon = nativeImage.createFromPath(join(app.getAppPath(), process.platform === 'win32' ? 'icon.ico' : 'icon.png'))
  if (!mac) return icon.resize({ width: 16 })
  const small = icon.resize({ width: 18 })
  small.addRepresentation({ scaleFactor: 2, buffer: icon.resize({ width: 36 }).toPNG() })
  small.setTemplateImage(true)
  return small
}

function numbered(n: number, base?: NativeImage) {
  const size = base?.getSize().width ?? 32
  return nativeImage.createFromBitmap(badge(n, size, base?.toBitmap()), { width: size, height: size })
}

export function tray(all: () => BrowserWindow[], act: Parameters<typeof trayMenu>[0], quit: () => void, offscreen: boolean) {
  let current: Tray | undefined, host: string | undefined, base: NativeImage | undefined
  let menu: Menu, tasks: Waiting[] = [], chats: ChatMenu | undefined
  const count = launcher()

  function tip() {
    if (!tasks.length) return 'Jetto'
    return tasks.length === 1 ? 'Jetto: 1 task needs you' : 'Jetto: ' + tasks.length + ' tasks need you'
  }
  function drawing() {
    base ??= image()
    return mac || !tasks.length ? base : numbered(tasks.length, base)
  }
  function update(icon: Tray) {
    const next = Menu.buildFromTemplate(trayMenu(act, quit, tasks, chats))
    if (drive) next.on('menu-will-show', () => trace('Tray menu ' + JSON.stringify(next.items.map(item => item.label)) + '.'))
    menu = next
    if (mac) icon.setTitle(tasks.length ? String(tasks.length) : '')
    else icon.setContextMenu(menu)
    const text = tip()
    icon.setToolTip(text)
    if (drive) {
      trace('Tray tip ' + text + '.')
      if (mac) trace('Tray title ' + icon.getTitle() + '.')
    }
  }
  function remove() {
    current?.destroy()
    current = undefined
  }
  function install(place: string) {
    if (host === place && current) return true
    remove()
    try {
      const pixels = drawing()
      const icon = current = new Tray(pixels)
      update(icon)
      icon.on('click', () => act('open|'))
      // A permanently attached NSMenu also opens on a left click. That click should just bring Jetto back.
      if (mac) {
        icon.setIgnoreDoubleClickEvents(true)
        icon.on('right-click', () => icon.popUpContextMenu(menu))
      }
      host = place
      if (drive) {
        trace('Tray on ' + place + '.')
        keepPicture('tray', pixels)
        if (mac) {
          trace('Tray template ' + pixels.isTemplateImage() + '.')
          icon.on('mouse-enter', () => trace('Pointer over tray.'))
          icon.on('mouse-leave', () => trace('Pointer left tray.'))
          icon.on('mouse-down', () => trace('Tray button down.'))
          icon.on('mouse-up', () => trace('Tray button up.'))
          icon.on('click', () => trace('Tray clicked.'))
          icon.on('right-click', () => trace('Tray right-clicked.'))
        }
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

  function paint() {
    if (!current) return
    const pixels = drawing()
    current.setImage(pixels)
    if (drive) keepPicture('tray', pixels)
  }
  function colour(icon: NativeImage) {
    base = icon
    paint()
  }
  // Each window has a button of its own in the taskbar, and any of them can be the only one there.
  function overlay(windows = all()) {
    const pixels = tasks.length ? numbered(tasks.length) : null
    for (const win of windows) {
      if (win.isDestroyed()) continue
      win.setOverlayIcon(pixels, tip())
      if (drive) trace('Number ' + tasks.length + ' on ' + win.id + '.')
    }
    if (drive) keepPicture('overlay', pixels)
  }
  // Windows makes a new button whenever a window appears, also when it comes back from the tray.
  function number(win: BrowserWindow) {
    if (process.platform === 'win32' && !offscreen) win.on('show', () => { if (tasks.length) overlay([win]) })
  }

  function waiting(list: Waiting[]) {
    const changed = tasks.length !== list.length
    tasks = list
    if (changed) {
      if (mac) {
        app.dock!.setBadge(tasks.length ? String(tasks.length) : '')
        if (drive) trace('Dock badge ' + app.dock!.getBadge() + '.')
      } else {
        if (linux) void count(tasks.length)
        else overlay()
        paint()
      }
    }
    if (current) update(current)
  }
  function windows(actions?: ChatMenu) {
    chats = actions
    if (current) update(current)
  }
  return { available, remove, number, bounds: () => current?.getBounds(), colour, waiting, windows }
}
