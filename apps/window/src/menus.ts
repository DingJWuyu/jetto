import type { MenuItemConstructorOptions as Item } from 'electron'
import type { Waiting } from './waiting.ts'

type Act = (what: string) => void
export type ChatMenu = { front: () => void; back: () => void }
const line: Item = { type: 'separator' }

function chatItems(chats?: ChatMenu): Item[] {
  return chats ? [
    { label: 'All windows to the front', click: chats.front },
    { label: 'Put all chats back', click: chats.back },
  ] : []
}

export function trayMenu(act: Act, quit: () => void, tasks: Waiting[] = [], chats?: ChatMenu): Item[] {
  const menu: Item[] = [
    { label: 'Open Jetto', click: () => act('open|') },
    { label: 'New task', click: () => act('new|') },
    ...chatItems(chats),
  ]
  if (tasks.length) {
    menu.push(line, { label: 'Needs you', enabled: false })
    for (const { id, title } of tasks) {
      // A single ampersand marks a keyboard shortcut. Electron takes it out on a Mac too, which has none.
      menu.push({ label: title.replaceAll('&', '&&'), click: () => act('open|' + id) })
    }
  }
  menu.push(line, { label: 'Quit Jetto', click: quit })
  return menu
}

// The menu supplies the Mac's editing keys. A custom Quit goes through the same question as the Dock.
export function macMenu(act: Act, quit: () => void, chats?: ChatMenu): Item[] {
  return [
    { label: 'Jetto', submenu: [
      { role: 'about', label: 'About Jetto' }, line,
      { label: 'Settings…', accelerator: 'Cmd+,', click: () => act('settings|') },
      line, { role: 'services' }, line,
      { role: 'hide', label: 'Hide Jetto' }, { role: 'hideOthers' }, { role: 'unhide', label: 'Show All' }, line,
      { label: 'Quit Jetto', accelerator: 'Cmd+Q', click: quit },
    ] },
    { label: 'File', submenu: [
      { label: 'New Task', accelerator: 'Cmd+N', click: () => act('new|') }, line,
      { role: 'close', label: 'Close Window' },
    ] },
    { label: 'Edit', submenu: [
      { role: 'undo' }, { role: 'redo' }, line, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' },
    ] },
    { label: 'View', submenu: [{ role: 'togglefullscreen', label: 'Toggle Full Screen' }] },
    { role: 'window', label: 'Window', submenu: [
      { role: 'minimize' }, { role: 'zoom' }, line, { role: 'close', label: 'Close Window' },
      ...chatItems(chats),
    ] },
    { role: 'help', label: 'Help', submenu: [] },
  ]
}
