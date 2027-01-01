// A text box in the site keeps its editing keys. Jetto gets the same commands as when the chat has focus.
import type { WebContents } from 'electron'
import { latin } from '../../../../ui/src/latin-key.ts'
import type { Do } from '../../../../ui/src/webpage.ts'
import { drive, driveKeys } from '../test.ts'
import type { Display } from './display.ts'
import { historyButtons } from './history.ts'
import { openTools, type ProjectFiles } from './project.ts'
import type { Send } from './state.ts'

const mac = process.platform === 'darwin'

const worldName = 'JettoInput', name = 'jettoInput'
// Runtime.disable takes the binding away from every document after this one.
export const bind = (page: WebContents) => page.debugger.sendCommand('Runtime.addBinding', { name, executionContextName: worldName })

// The site cannot call this binding. Only trusted events in an isolated world reach the window.
async function watchPage(page: WebContents, turn: (key: string) => void, printing: (open: boolean) => void, dropped: () => void) {
  page.debugger.on('message', (_event, method, params, worker) => {
    if (worker || method !== 'Runtime.bindingCalled' || params.name !== name || page.isDestroyed()) return
    const event = params.payload
    if (event === 'beforeprint' || event === 'afterprint') printing(event === 'beforeprint')
    else if (event === 'drop') dropped()
    else if (mac && (event === '+' || event === '-')) turn(event)
  })
  await Promise.all([page.debugger.sendCommand('Runtime.enable'), page.debugger.sendCommand('Page.enable')])
  if (page.isDestroyed()) return
  await bind(page)
  if (page.isDestroyed()) return
  await page.debugger.sendCommand('Page.addScriptToEvaluateOnNewDocument', {
    worldName,
    // A frame that prints is the only one to hear of it, and its dialog holds the whole page.
    source: `for (const type of ['beforeprint', 'afterprint', 'drop']) {
      addEventListener(type, event => { if (event.isTrusted) jettoInput(type) }, true)
    }` + (mac ? `addEventListener('wheel', event => {
      if (!event.isTrusted || !(event.ctrlKey || event.metaKey) || !event.deltaY) return
      event.preventDefault()
      jettoInput(event.deltaY < 0 ? '+' : '-')
    }, { capture: true, passive: false })` : ''),
  })
}

function ours(key: string, ctrl: boolean, alt: boolean, shift: boolean) {
  if (!ctrl) return !alt && (key === 'F6' || key === 'F11')
  if (key === 'Tab') return true
  return alt ? key === 'b' : !shift && /^[bfjklnw]$/.test(key)
}

export function input(place: Display, page: WebContents, files: ProjectFiles, send: Send, seen: (line: string) => boolean, told: () => void) {
  const { visible } = place
  const { step, home } = historyButtons(place.win, page, visible, told)
  const reload = (fresh = false) => files.reload(told, fresh)
  function tools(x?: number, y?: number) {
    if (seen('tools')) return
    if (!page.isDevToolsOpened()) openTools(page)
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
  function watch(printing: (open: boolean) => void, dropped: () => void) {
    if (page.isDestroyed()) return
    // Chromium omits wheel zoom on macOS.
    if (!mac) page.on('zoom-changed', (_event, direction) => turn(direction === 'in' ? '+' : '-'))
    return watchPage(page, turn, printing, dropped)
  }
  if (drive) driveKeys(page)
  page.on('before-input-event', (event, e) => {
    const { owner } = place
    if (e.type !== 'keyDown' || e.isComposing || page.isDestroyed() || owner.isDestroyed()) return
    const { shift, alt } = e, ctrl = mac ? e.meta || (e.control && e.key === 'Tab') : e.control
    // On a Mac Option+B can be the integral sign.
    const said = latin({ key: e.key, code: e.code, ctrlKey: ctrl, altKey: alt, shiftKey: shift })
    const key = alt && ctrl && e.code === 'KeyB' ? 'b' : said.length === 1 ? said.toLowerCase() : said
    if (ours(key, ctrl, alt, shift)) {
      owner.focus()
      send({ is: 'key', key, ctrl, alt, shift })
    } else if (!alt && (key === 'F5' || (ctrl && key === 'r'))) void reload(shift).catch(() => {})
    else if (alt && !ctrl && !shift && (key === 'ArrowLeft' || key === 'ArrowRight')) step(key === 'ArrowLeft')
    else if (mac && ctrl && !alt && !shift && (key === '[' || key === ']')) step(key === '[')
    else if (ctrl && !alt && ['+', '=', '-', '0'].includes(key)) zoom(key === '=' ? '+' : key)
    else if (!alt && (key === 'F12' || (ctrl && shift && key === 'i'))) tools()
    else if (ctrl && !alt && !shift && key === 'p') print()
    else return
    event.preventDefault()
  })

  let request = 0
  page.on('found-in-page', (_event, r) => {
    if (r.requestId === request && r.finalUpdate) send({ is: 'found', at: r.activeMatchOrdinal, of: r.matches })
  })
  // Chromium moves focus from the text box to the document when it finds a match.
  // Keep the element in the page's isolated world so its contents stay there.
  function inPage(code: string) {
    void page.executeJavaScriptInIsolatedWorld(1, [{ code }]).catch(() => {})
  }
  function find({ text, back, focus }: Extract<Do, { do: 'find' }>) {
    if (focus === 'remember') return inPage('globalThis.beforeFind = document.activeElement; void 0')
    if (text) request = page.findInPage(text, { forward: !back, findNext: back === undefined })
    else {
      request = 0
      page.stopFindInPage('clearSelection')
      if (focus === 'restore' && visible() && place.win.isFocused()) {
        // The renderer can receive this script before it hears that its view has focus.
        page.focus()
        inPage('globalThis.beforeFind?.focus({preventScroll:true}); delete globalThis.beforeFind')
      } else if (text === undefined) inPage('delete globalThis.beforeFind')
    }
  }
  return { find, tools, print, step, reload, home, watch }
}
