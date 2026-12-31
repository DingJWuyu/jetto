import { dialog, type WebContents } from 'electron'
import { openLink } from '../file-actions.ts'
import type { Display } from './display.ts'
import { files, local, mayGo, type PageUses } from './rules.ts'

type Options = {
  task: string
  place: Display
  page: WebContents
  uses: PageUses
  seen: (line: string) => boolean
  ask: (url: string) => void
}

export function navigation({ task, place, page, uses, seen, ask }: Options) {
  const { visible } = place
  let input = -Infinity, permission = -Infinity, told = false
  page.on('input-event', (_event, event) => {
    // The agent's script dispatches DOM events, so every press in the view is the user's.
    // A release belongs to the same gesture, even if the page opened a site on the press.
    const at = uses.press(event.type)
    if (at !== undefined) input = permission = at
  })
  page.on('did-navigate', () => { input = permission = -Infinity })
  function recent(at: number) { return performance.now() - at < 1000 && visible() }
  function pressed() { return recent(permission) }
  function beforeInput() { permission = -Infinity }
  // One press can open at most one site. A redirect is a choice by the server.
  function clicked(localLink = false) {
    const yes = (localLink || input >= uses.since) && recent(input)
    input = -Infinity
    return yes
  }
  function leave(url: URL, click: boolean) {
    if (page.isDestroyed() || !['http:', 'https:'].includes(url.protocol) || local(url) || files(url)) return
    const from = URL.parse(page.getURL())
    if (!click || uses.active || !from || !local(from) || files(from)) ask(url.href)
    else void openLink(url.href, seen).catch(() => {})
  }
  function link(address: string, fromMenu = false) {
    const url = URL.parse(address)
    const here = !!url && mayGo(task, url)
    // A choice from the context menu also uses up the press that opened it.
    const click = clicked(here) || fromMenu
    if (!url || page.isDestroyed()) return
    if (!here) return leave(url, click)
    if (!click) return
    told = true
    void page.loadURL(url.href).catch(() => {})
  }
  page.setWindowOpenHandler(({ url }) => {
    link(url)
    return { action: 'deny' }
  })
  page.on('will-navigate', event => {
    const url = URL.parse(event.url), click = clicked()
    if (url && mayGo(task, url)) return
    event.preventDefault()
    if (url) leave(url, click)
  })
  function frame(address: string) {
    const url = URL.parse(address)
    if (!url) return false
    return ['about:', 'data:', 'blob:', 'http:', 'https:'].includes(url.protocol) && (!files(url) || mayGo(task, url))
  }
  page.on('will-frame-navigate', event => {
    if (!event.isMainFrame && !frame(event.url)) event.preventDefault()
  })
  page.on('will-redirect', event => {
    if (!event.isMainFrame) {
      if (!frame(event.url)) event.preventDefault()
      return
    }
    const url = URL.parse(event.url)
    if (url && mayGo(task, url)) return
    event.preventDefault()
    if (url) leave(url, false)
  })
  page.on('certificate-error', (event, address, _error, _certificate, done) => {
    const url = URL.parse(address)
    event.preventDefault()
    done(!!url && local(url))
  })
  page.on('will-attach-webview', event => event.preventDefault())
  page.on('content-bounds-updated', event => event.preventDefault())
  // The menu of Jetto covers the page with its picture, and its commands still come from the user.
  page.on('did-start-navigation', event => { if (event.isMainFrame) told = false })
  page.on('will-prevent-unload', event => {
    // Chromium asks before will-navigate. Only a command or a press from the user can discard a form.
    if (uses.active && !told && !clicked()) {
      uses.stayed = true
      return
    }
    if (!visible() && !told) return
    told = false
    if (seen('Leave this page?') || dialog.showMessageBoxSync(place.win, {
      type: 'question', message: 'Leave this page?', detail: 'Changes you made may not be saved.',
      buttons: ['Leave', 'Stay'], defaultId: 0, cancelId: 1,
    }) === 0) event.preventDefault()
  })
  return { link, pressed, beforeInput, told() { told = true } }
}
