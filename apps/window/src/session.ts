// Every interface window has the same profile, protocols and preview addresses.
import { app, session, systemPreferences, webFrameMain, type WebContents } from 'electron'
import { join } from 'node:path'
import { tell } from './bridge.ts'
import { interfaceUrl, origin } from './contract.ts'
import type { Folders } from './folders.ts'
import { serve } from './page.ts'
import { servePicture } from './pictures.ts'
import { previews } from './see.ts'
import { languages } from './spelling.ts'
import { drive, trace } from './test.ts'

// Set the address before the first window. Even a missing dictionary must stay on this computer.
export function spelling(linked: boolean) {
  if (process.platform === 'darwin') return
  const ses = session.defaultSession
  ses.setSpellCheckerDictionaryDownloadURL('http://127.0.0.1:9/')
  const preferred = drive && process.env.JETTO_TEST_LANGUAGES ? process.env.JETTO_TEST_LANGUAGES.split(',') : app.getPreferredSystemLanguages()
  const lists = linked ? languages(preferred, ses.availableSpellCheckerLanguages) : []
  if (drive) {
    ses.on('spellcheck-dictionary-initialized', (_, language) => trace('Dictionary ready: ' + language))
    ses.on('spellcheck-dictionary-download-begin', (_, language) => trace('Dictionary missing: ' + language))
  }
  ses.setSpellCheckerLanguages(lists)
  ses.setSpellCheckerEnabled(lists.length > 0)
}

export function shared(folders: Folders, owns: (page: WebContents) => boolean, pressed: (page: WebContents) => boolean) {
  const ses = session.defaultSession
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
  function allowed(page: WebContents | null, permission: string, main: boolean, audio: boolean) {
    if (!main || !page || page.isDestroyed() || !owns(page) || page.mainFrame.origin !== origin || !interfaceUrl(page.mainFrame.url)) return false
    if (permission === 'clipboard-sanitized-write' || permission === 'clipboard-read') return true
    return permission === 'media' && audio && process.env.JETTO_POS === undefined && pressed(page)
  }
  ses.setPermissionCheckHandler((page, permission, _, details) => allowed(page, permission, details.isMainFrame, details.mediaType === 'audio'))
  ses.setPermissionRequestHandler((page, permission, answer, details) => {
    const media = 'mediaTypes' in details && details.mediaTypes
    const ok = () => allowed(page, permission, details.isMainFrame, !!media && media.length === 1 && media[0] === 'audio')
    if (!ok()) return answer(false)
    if (permission !== 'media' || process.platform !== 'darwin' || (drive && process.env.JETTO_TEST_MICROPHONE === '1')) return answer(true)
    // The page or its press may have gone while the system question was open.
    void systemPreferences.askForMediaAccess('microphone').then(yes => answer(yes && ok()), () => answer(false))
  })

  function protect(page: WebContents) {
    page.on('context-menu', (_, details) => {
      if (!page.isDestroyed() && details.isEditable && details.frame === page.mainFrame) {
        const zoom = page.getZoomFactor()
        tell(page, 'jetto-spelling', {
          x: details.x / zoom, y: details.y / zoom, word: details.misspelledWord, suggestions: details.dictionarySuggestions.slice(0, 5),
        })
      }
    })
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
