// Every interface window has the same profile, protocols and preview addresses.
import { app, session, webFrameMain, type WebContents } from 'electron'
import { join } from 'node:path'
import { origin } from './contract.ts'
import type { Folders } from './folders.ts'
import { serve } from './page.ts'
import { servePicture } from './pictures.ts'
import { previews } from './see.ts'
import { drive, trace } from './test.ts'

export function shared(folders: Folders, owns: (page: WebContents) => boolean) {
  const ses = session.defaultSession
  ses.setSpellCheckerEnabled(false)
  ses.on('will-download', event => event.preventDefault())
  const see = previews(folders, app.getAppPath(), !app.commandLine.hasSwitch('no-sandbox'))
  // Only a web page with permission can ask for parts from the internet. It cannot go there itself.
  ses.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] }, (request, done) => {
    const allowed = request.resourceType !== 'mainFrame' && request.resourceType !== 'subFrame' &&
      /^(https|wss):/.test(request.url) && see.internet(request.frame?.url ?? '')
    done({ cancel: !allowed })
  })
  const root = join(app.getAppPath(), 'ui')
  ses.protocol.handle('pic', request => servePicture(folders, request))
  ses.protocol.handle('doc', see.serve)
  ses.protocol.handle('run', see.serve)
  ses.protocol.handle('jetto', request => {
    if (drive) {
      // Chromium leaves local protocol requests out of the page's resource timing entries.
      const part = /^jetto:\/\/app\/assets\/(overview|pulls|issues|task-title)-[a-z0-9_-]+\.js$/i.exec(request.url)
      if (part) trace('Read ' + part[1] + '.')
    }
    return serve(root, request)
  })
  // The interface can copy a picture. Pasting is a user action and needs no clipboard read permission.
  const copy = (page: Electron.WebContents | null, permission: string, main: boolean) =>
    permission === 'clipboard-sanitized-write' && main && !!page && !page.isDestroyed() && owns(page) && page.mainFrame.origin === origin
  ses.setPermissionRequestHandler((page, permission, answer, details) => answer(copy(page, permission, details.isMainFrame)))
  ses.setPermissionCheckHandler((page, permission, _, details) => copy(page, permission, details.isMainFrame))

  function protect(page: WebContents) {
    page.on('will-attach-webview', event => event.preventDefault())
    page.on('will-frame-navigate', event => {
      if (!event.isMainFrame && !see.frame(event.url, event.initiator?.url ?? '')) event.preventDefault()
    })
    if (drive) page.on('did-frame-navigate', (_, url, _code, _status, main, processId, routingId) => {
      if (page.isDestroyed() || main || !url.startsWith('run://')) return
      const frame = webFrameMain.fromId(processId, routingId)
      if (frame) trace('Scripted preview in ' + frame.osProcessId + '.')
    })
  }
  return { protect, see }
}
