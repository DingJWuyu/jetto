import type { WebContents } from 'electron'
import type { Heard } from '../../../../ui/src/webpage.ts'
import { fileOf, type PageFolder } from './rules.ts'

type WithoutTask<T> = T extends unknown ? Omit<T, 'task'> : never
export type Send = (message: WithoutTask<Heard>) => void

function reason(code: number) {
  switch (code) {
    case -102: case -106: case -109: return 'nobody'
    case -7: case -118: return 'slow'
    case -100: case -101: case -103: return 'cut'
    case -105: return 'name'
    case -320: case -324: return 'answer'
    default: return 'other'
  }
}

export function state(page: WebContents, task: string, project: PageFolder, send: Send, questions: { pending: boolean; login: boolean }) {
  let zoom = 1, scheme = '', loading = false, ready = false, left = false, visit = ''
  let soon: NodeJS.Timeout | undefined
  let error: string | null = null, failed = '', scroll: [number, number] | undefined
  function now() {
    // A new window can take over the first visit before Chromium commits a document.
    const committed = page.getURL()
    const url = failed || (loading && visit && (questions.login || !committed || committed === 'about:blank') ? visit : committed)
    const address = URL.parse(url), history = page.navigationHistory
    return {
      is: 'page' as const, url, file: address && fileOf(task, address), title: page.getTitle(), loading, ready, error,
      back: history.canGoBack(), forward: history.canGoForward(), asks: questions.pending, left,
    }
  }
  function show() {
    // Only the blank document left by a cancelled visit matters to the address bar.
    if (visit && !page.isDestroyed()) send(now())
  }
  function colour(value: string) {
    scheme = value
    const features = ['dark', 'light'].includes(value) ? [{ name: 'prefers-color-scheme', value }] : []
    return page.debugger.sendCommand('Emulation.setEmulatedMedia', { features })
  }
  page.on('did-start-navigation', event => {
    if (!event.isMainFrame || event.isSameDocument) return
    if (event.url !== 'about:blank') visit = event.url
    clearTimeout(soon)
    loading = true
    ready = false
    failed = ''
    error = null
    show()
  })
  page.on('did-navigate', (_event, url) => {
    if (page.isDestroyed()) return
    // The blank document needed to attach the debugger is not a visit.
    const history = page.navigationHistory
    if (history.getActiveIndex() === 1 && history.getEntryAtIndex(0)?.url === 'about:blank') history.removeEntryAtIndex(0)
    project.arrived(url)
    // Chromium chooses the zoom of the new origin when the document changes.
    page.setZoomFactor(zoom)
    if (scheme) void colour(scheme).catch(() => {})
    show()
  })
  page.on('did-navigate-in-page', (_event, _url, main) => { if (main) show() })
  page.on('page-title-updated', show)
  page.on('did-fail-load', (_event, code, _description, url, main) => {
    // Stopping a load or replacing it, including a handoff to a download, leaves the current page there.
    if (!main || code === -3) return
    error = reason(code)
    failed = url
    loading = false
    show()
  })
  page.on('did-stop-loading', () => {
    if (page.isDestroyed()) return
    loading = false
    if (page.getURL() === 'about:blank') scroll = undefined
    show()
  })
  // A page that can be used doesn't wait behind its old picture for a slow file.
  page.on('dom-ready', () => {
    clearTimeout(soon)
    if (loading) soon = setTimeout(() => {
      if (page.isDestroyed() || !loading) return
      back()
      ready = true
      show()
    }, 1000)
  })
  page.on('did-finish-load', back)
  function back() {
    if (page.isDestroyed() || !scroll || error) return
    const [x, y] = scroll
    scroll = undefined
    // The calls of webContents wait for the end of loading.
    void page.mainFrame.executeJavaScript(`scrollTo({left:${x},top:${y},behavior:'instant'})`).catch(() => {})
  }

  return {
    now, colour,
    begin() { left = false },
    leave(url: string) { left = true; send({ is: 'leaves', url }) },
    open(url: URL, to?: [number, number]) {
      scroll = to
      project.open(url)
      void page.loadURL(url.href).catch(() => {})
    },
    zoom(to: number) {
      zoom = Math.max(0.25, Math.min(5, to))
      page.setZoomFactor(zoom)
    },
  }
}
