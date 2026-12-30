// A text box in the site keeps its editing keys. Jetto gets the same commands as when the chat has focus.
import type { BrowserWindow, WebContents } from 'electron'
import { drive, driveKeys } from '../test.ts'
import type { Send } from './state.ts'

const mac = process.platform === 'darwin'

// Chromium omits wheel zoom on macOS. Only a trusted wheel in an isolated world can send its direction.
async function macWheel(page: WebContents, turn: (key: string) => void) {
  const worldName = 'JettoWheel', name = 'turnWheel'
  page.debugger.on('message', (_event, method, params) => {
    if (method === 'Runtime.bindingCalled' && params.name === name && (params.payload === '+' || params.payload === '-')) {
      turn(params.payload)
    }
  })
  await Promise.all([page.debugger.sendCommand('Runtime.enable'), page.debugger.sendCommand('Page.enable')])
  if (page.isDestroyed()) return
  await page.debugger.sendCommand('Runtime.addBinding', { name, executionContextName: worldName })
  if (page.isDestroyed()) return
  await page.debugger.sendCommand('Page.addScriptToEvaluateOnNewDocument', {
    worldName,
    source: `addEventListener('wheel', event => {
      if (!event.isTrusted || !(event.ctrlKey || event.metaKey) || !event.deltaY) return
      event.preventDefault()
      turnWheel(event.deltaY < 0 ? '+' : '-')
    }, { capture: true, passive: false })`,
  })
}

function ours(key: string, ctrl: boolean, alt: boolean, shift: boolean) {
  if (!ctrl) return !alt && (key === 'F6' || key === 'F11')
  if (key === 'Tab') return true
  return alt ? key === 'b' : !shift && /^[bfjklnw]$/.test(key)
}

export function input(win: BrowserWindow, page: WebContents, send: Send, seen: (line: string) => boolean, visible: () => boolean) {
  const owner = win.webContents
  const history = page.navigationHistory
  const step = (back: boolean) => {
    if (back ? history.canGoBack() : history.canGoForward()) {
      if (back) history.goBack()
      else history.goForward()
    }
  }
  function tools(x?: number, y?: number) {
    if (seen('tools')) return
    if (!page.isDevToolsOpened()) page.openDevTools({ mode: 'detach' })
    if (x !== undefined && y !== undefined) page.inspectElement(x, y)
  }
  function print() { if (visible() && !seen('print')) page.print() }
  const zoom = (key: string) => send({ is: 'key', key, ctrl: true, alt: false, shift: false })
  // Chromium can send the wheel and the end of its gesture in the same turn.
  let wheel = false
  function turn(key: string) {
    if (wheel || !visible()) return
    wheel = true
    setImmediate(() => { wheel = false })
    zoom(key)
  }
  function watchWheel() {
    if (page.isDestroyed()) return
    if (mac) return macWheel(page, turn)
    page.on('zoom-changed', (_event, direction) => turn(direction === 'in' ? '+' : '-'))
  }
  if (drive) driveKeys(page)
  page.on('before-input-event', (event, e) => {
    if (e.type !== 'keyDown' || e.isComposing || page.isDestroyed() || owner.isDestroyed()) return
    const { shift, alt } = e, ctrl = mac ? e.meta || (e.control && e.key === 'Tab') : e.control
    // On a Mac Option+B can be the integral sign.
    const key = alt && ctrl && e.code === 'KeyB' ? 'b' : e.key.length === 1 ? e.key.toLowerCase() : e.key
    if (ours(key, ctrl, alt, shift)) {
      owner.focus()
      send({ is: 'key', key, ctrl, alt, shift })
    } else if (!alt && (key === 'F5' || (ctrl && key === 'r'))) {
      if (shift) page.reloadIgnoringCache()
      else page.reload()
    } else if (alt && !ctrl && !shift && (key === 'ArrowLeft' || key === 'ArrowRight')) step(key === 'ArrowLeft')
    else if (mac && ctrl && !alt && !shift && (key === '[' || key === ']')) step(key === '[')
    else if (ctrl && !alt && ['+', '=', '-', '0'].includes(key)) zoom(key === '=' ? '+' : key)
    else if (!alt && (key === 'F12' || (ctrl && shift && key === 'i'))) tools()
    else if (ctrl && !alt && !shift && key === 'p') print()
    else return
    event.preventDefault()
  })
  page.on('before-mouse-event', (event, e) => {
    // Chromium reports side buttons too, though Electron's type only lists left, middle and right.
    const button: string | undefined = e.button
    if ((button !== 'back' && button !== 'forward') || !visible()) return
    event.preventDefault()
    if (e.type === 'mouseUp') step(button === 'back')
  })
  function command(_event: Electron.Event, command: string) {
    if (!visible() || !page.isFocused()) return
    if (command === 'browser-backward' || command === 'browser-forward') step(command === 'browser-backward')
  }
  win.on('app-command', command)
  page.once('destroyed', () => { if (!win.isDestroyed()) win.off('app-command', command) })

  let request = 0
  page.on('found-in-page', (_event, r) => {
    if (r.requestId === request && r.finalUpdate) send({ is: 'found', at: r.activeMatchOrdinal, of: r.matches })
  })
  function find(text?: string, back?: boolean) {
    if (text) request = page.findInPage(text, { forward: !back, findNext: back === undefined })
    else {
      request = 0
      page.stopFindInPage('clearSelection')
    }
  }
  return { find, tools, print, step, watchWheel }
}
