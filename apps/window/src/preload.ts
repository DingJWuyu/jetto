// This is the whole surface of the isolated world. No IPC object or Electron event crosses it.
import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { Answer, Bridge, Calls, Events } from '../../../ui/src/bridge.ts'
import { beforeDrawing } from './bar.ts'
import { fromPage, isCall, isEvent, origin, unavailable } from './contract.ts'

declare const TEST_BUILD: boolean

// Chromium's first paint can be just the background. The interface then draws the bar while the engine
// answers, an empty body while loading and an empty welcome while looking for chats to import.
// Wait for the first actual screen, including a backup, the import progress message or an error.
function firstScreen() {
  const watch = new MutationObserver(check)
  function check() {
    const app = document.querySelector('#root > .app')
    if (!app?.firstElementChild || app.querySelector(':scope > main > .body:empty, .hello:empty')) return
    if (app.classList.contains('first-app') && !app.querySelector('[data-backup], [role=alert]')) return
    watch.disconnect()
    let composer
    if (TEST_BUILD) {
      const box = app.querySelector<HTMLTextAreaElement>('.start .box textarea')
      if (box?.checkVisibility() && !box.disabled && !box.readOnly) composer = Math.round(performance.now())
    }
    // Chromium includes the invisible Windows resize border in the corner it reports to the page.
    ipcRenderer.send('screen', composer, process.platform === 'win32' ? { x: screenX, y: screenY } : undefined)
  }
  watch.observe(document, { childList: true, subtree: true })
  check()
}

function expose() {
  // This runs before the main process has heard that the page is here. Chromium then refuses it the local storage, and
  // asks only once: the page would stay without its drafts and settings. The news and this question take the same way.
  // Electron reports a sandboxed preload even when --no-sandbox turns off Chromium's process sandbox.
  const sandboxed = ipcRenderer.sendSync('arrived') === true && process.sandboxed
  firstScreen()
  let full = false
  ipcRenderer.on('full_screen', (_, value: boolean) => {
    full = value
    document.documentElement.toggleAttribute('data-full', full)
  })
  function drop(files: File[]) {
    if (!Array.isArray(files)) return false
    const paths = files.map(file => webUtils.getPathForFile(file))
    if (!paths.length || paths.some(path => !path)) return false
    ipcRenderer.send('drop', paths)
    return true
  }
  // A file from another program may have bytes but no path. The composer keeps those like a paste.
  addEventListener('drop', event => {
    if (event.dataTransfer && drop([...event.dataTransfer.files])) {
      event.preventDefault()
      event.stopImmediatePropagation()
    }
  }, true)
  // A middle click follows the same checks as a left click, including the question for a new site.
  addEventListener('auxclick', event => {
    if (event.button !== 1 || event.defaultPrevented || !(event.target instanceof Element)) return
    const link = event.target.closest<HTMLAnchorElement>('a[href]')
    if (!link) return
    event.preventDefault()
    if (['http:', 'https:', 'mailto:'].includes(link.protocol)) link.click()
  })
  const bridge: Bridge = {
    can: { browser: sandboxed, scripts: sandboxed },
    async call<K extends keyof Calls>(name: K, ...args: Calls[K]['args'] extends void ? [] : [Calls[K]['args']]) {
      if (!isCall(name)) throw unavailable
      const answer: Answer<Calls[K]['gives']> = await ipcRenderer.invoke('call', name, ...args)
      if ('no' in answer) throw answer.no
      return answer.yes
    },
    send(request) {
      if (!fromPage(request)) throw new Error("Jetto can't send this request.")
      ipcRenderer.send('send', request)
    },
    on<K extends keyof Events>(name: K, hear: (said: Events[K]) => void) {
      if (!isEvent(name) || typeof hear !== 'function') throw new Error(unavailable)
      const listener = (_: unknown, said: Events[K]) => hear(said)
      ipcRenderer.on(name, listener)
      if (name === 'full_screen') hear(full as Events[K])
      return () => { ipcRenderer.off(name, listener) }
    },
    drop(files) { drop(files) },
  }
  beforeDrawing(bridge)
  contextBridge.exposeInMainWorld('jetto', bridge)
}

if (process.isMainFrame && location.origin === origin && location.pathname === '/') expose()
