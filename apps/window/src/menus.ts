import type { MenuItemConstructorOptions as Item } from 'electron'
import type { Events } from '../../../ui/src/bridge.ts'

type Go = (where?: Events['jetto-go']) => void
const line: Item = { type: 'separator' }

export function trayMenu(go: Go, quit: () => void): Item[] {
  return [
    { label: 'Open Jetto', click: () => go() },
    { label: 'New task', click: () => go({ new: true }) },
    line,
    { label: 'Quit Jetto', click: quit },
  ]
}

// The menu supplies the Mac's editing keys. A custom Quit goes through the same question as the Dock.
export function macMenu(go: Go, quit: () => void): Item[] {
  return [
    { label: 'Jetto', submenu: [
      { role: 'about', label: 'About Jetto' }, line,
      { label: 'Settings…', accelerator: 'Cmd+,', click: () => go({ view: { at: 'settings', page: 'look' } }) },
      line, { role: 'services' }, line,
      { role: 'hide', label: 'Hide Jetto' }, { role: 'hideOthers' }, { role: 'unhide', label: 'Show All' }, line,
      { label: 'Quit Jetto', accelerator: 'Cmd+Q', click: quit },
    ] },
    { label: 'File', submenu: [
      { label: 'New Task', accelerator: 'Cmd+N', click: () => go({ new: true }) }, line,
      { role: 'close', label: 'Close Window' },
    ] },
    { label: 'Edit', submenu: [
      { role: 'undo' }, { role: 'redo' }, line, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' },
    ] },
    { label: 'View', submenu: [{ role: 'togglefullscreen', label: 'Toggle Full Screen' }] },
    { role: 'window', label: 'Window', submenu: [
      { role: 'minimize' }, { role: 'zoom' }, line, { role: 'close', label: 'Close Window' },
    ] },
    { role: 'help', label: 'Help', submenu: [] },
  ]
}
