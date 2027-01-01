// Only the main process can reach this session. It has no page, disk cache or saved sign-in.
import { app, net, powerMonitor, session, type WebContents } from 'electron'
import { tell } from './bridge.ts'
import { type Copy, detect } from './copy.ts'
import type { Drafts } from './drafts.ts'
import { requests } from './fetch.ts'
import type { Link } from './link.ts'
import { source } from './source.ts'
import { recentTabInput } from './tab/rules.ts'
import { downloading } from './tab/tab.ts'
import { drive, trace } from './test.ts'
import { Updater } from './updates.ts'

export function updatesFor(page: WebContents, data: string, link: Link, drafts: Drafts, end: () => void) {
  const program = drive && process.env.JETTO_POS ? process.env.JETTO_TEST_PROGRAM : undefined
  // Windows setup has no manual-only form. The test can still exercise the same page and check on Windows.
  const copy: Copy = program && process.env.JETTO_TEST_MANUAL === '1' ? { kind: 'package' } : detect(program)
  let updates: Electron.Session | undefined
  function network() {
    if (updates) return updates
    updates = session.fromPartition('updates', { cache: false })
    // Chromium adds the user's languages even to a request with no credentials.
    updates.webRequest.onBeforeSendHeaders(({ requestHeaders }, send) => {
      for (const name of Object.keys(requestHeaders)) {
        if (/^(accept-language|sec-ch-ua.*)$/i.test(name)) delete requestHeaders[name]
      }
      send({ requestHeaders })
    })
    return updates
  }
  if (drive && process.env.JETTO_TEST_PROXY) {
    void network().resolveProxy('https://jetto.invalid/').then(proxy => {
      trace(proxy === 'PROXY ' + process.env.JETTO_TEST_PROXY ? 'Update proxy found.' : 'Update proxy missing.')
    })
  }
  return new Updater(data, app.getVersion(), copy, source(copy.kind), {
    power: powerMonitor,
    quitting: link.quitting,
    async drafts(last) {
      if (page.isDestroyed()) return
      const saved = await drafts.ask(undefined, last)
      if (saved) saved.now ||= recentTabInput()
      return saved
    },
    thaw: () => drafts.thaw(), end,
    stop: cmd => link.stopEngine(cmd),
    downloading,
    get: requests(options => net.request({ ...options, session: network() }), drive),
    async calm() {
      const answer = await link.calm()
      if (drive && answer?.works.length) trace('Update check waits for work.')
      return answer
    },
    tell: state => tell(page, 'updates', state),
    space: drive && process.env.JETTO_TEST_FREE === '0' ? async () => 0 : undefined,
  })
}
