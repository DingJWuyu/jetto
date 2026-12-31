import { app, net, session, shell, type WebContents } from 'electron'
import { dirname, join } from 'node:path'
import { tell } from './bridge.ts'
import { Dictation } from './dictation.ts'
import { requests } from './fetch.ts'
import { outside } from './outside.ts'
import { processor } from './processor.ts'
import { drive } from './test.ts'

// No page uses this session. A model needs no cache, account, language or browser version.
function network() {
  const ses = session.fromPartition('dictation', { cache: false })
  ses.webRequest.onBeforeSendHeaders(({ requestHeaders }, send) => {
    for (const name of Object.keys(requestHeaders)) {
      if (/^(accept-language|sec-ch-ua.*)$/i.test(name)) delete requestHeaders[name]
    }
    send({ requestHeaders })
  })
  return ses
}

export function speech(data: string, pages: () => Iterable<{ page: WebContents }>) {
  const windows = process.platform === 'win32'
  const program = drive && process.env.JETTO_TEST_DICTATION || join(dirname(process.execPath), windows ? 'jetto-dictation.exe' : 'jetto-dictation')
  let connection: Electron.Session | undefined
  const d = new Dictation({
    folder: join(data, 'dictation'), program, fake: process.argv.includes('--fake'),
    capable: () => processor(app.getPath('userData')),
    get: requests(options => net.request({ ...options, session: connection ??= network() })),
    changed(state) { for (const { page } of pages()) tell(page, 'dictation', state) },
    settings() {
      if (!windows && process.platform !== 'darwin') return
      const url = windows ? 'ms-settings:privacy-microphone' : 'x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone'
      if (!outside(data, process.env.JETTO_POS !== undefined).seen('open ' + url)) void shell.openExternal(url).catch(() => {})
    },
  })

  function attach(page: WebContents) {
    const id = page.id, leave = () => d.leave(id)
    page.once('destroyed', leave)
    page.on('render-process-gone', leave)
    page.on('did-start-navigation', event => { if (event.isMainFrame && !event.isSameDocument) leave() })
    return {
      dictation: (args: unknown) => d.command(id, args),
      dictation_listen: (args: unknown) => d.listen(id, args, event => tell(page, 'dictation-heard', event)),
      dictation_sound: (args: unknown) => d.sound(id, args),
    }
  }
  return { attach, pressed: (page: WebContents) => d.pressed(page.id), quit: () => d.quit() }
}
