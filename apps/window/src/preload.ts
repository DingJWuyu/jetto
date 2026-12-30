// This is the whole surface of the isolated world. No IPC object or Electron event crosses it.
import { contextBridge, ipcRenderer } from 'electron'
import type { Answer, Bridge, Calls, Events } from '../../../ui/src/bridge.ts'
import { beforeDrawing } from './bar.ts'
import { fromPage, isCall, isEvent, origin, unavailable } from './contract.ts'

// Chromium's first paint can be just the background. The interface then draws the bar while the engine
// answers, and an empty body while the first screen loads. Wait for that screen, including a backup or error.
function firstScreen() {
  const watch = new MutationObserver(check)
  function check() {
    const app = document.querySelector('#root > .app')
    if (!app?.firstElementChild || app.querySelector(':scope > main > .body:empty')) return
    if (app.classList.contains('first-app') && !app.querySelector('[data-backup], [role=alert]')) return
    watch.disconnect()
    ipcRenderer.send('screen')
  }
  watch.observe(document, { childList: true, subtree: true })
  check()
}

function expose() {
  firstScreen()
  let full = false
  ipcRenderer.on('full_screen', (_, value: boolean) => { full = value })
  const bridge: Bridge = {
    can: { browser: false, scripts: false },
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
    drop() { throw new Error(unavailable) },
  }
  beforeDrawing(bridge)
  contextBridge.exposeInMainWorld('jetto', bridge)
}

if (process.isMainFrame && location.origin === origin) expose()
