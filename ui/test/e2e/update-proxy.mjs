// No request leaves the machine. Chromium resolves a reserved name on the updater's own session.
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { assert, hosted, windows } from './lib.mjs'

const proxy = '127.0.0.1:17451'
const settings = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings'

// Only on a disposable runner, and put the two old values back even if the window fails.
function registry(verb, name, ...args) {
  assert.ok(windows && hosted)
  const result = spawnSync(join(process.env.SystemRoot, 'System32/reg.exe'), [verb, settings, '/v', name, ...args],
    { windowsHide: true, encoding: 'utf8' })
  if (verb === 'query' && result.status === 1) return null
  assert.equal(result.status, 0, 'reg.exe ' + verb + ' ' + name)
  if (verb === 'query') {
    const [, type, value] = /\s(REG_SZ|REG_DWORD)\s+([^\r\n]*)/.exec(result.stdout)
    return [type, value.trim()]
  }
}
const put = (name, type, value) => registry('add', name, '/t', type, '/d', value, '/f')

async function resolved(t, from = 0) {
  await t.wait(() => /Update proxy (found|missing)\./.test(t.w.outside().slice(from)), 'the update session to resolve the proxy')
  assert.match(t.w.outside().slice(from), /Update proxy found\./)
  assert.deepEqual(t.w.heard, [])
}

export const proxyFlow = process.platform === 'linux' ? [
  ['The update session finds the HTTPS proxy in the environment', resolved, { env: {
    XDG_CURRENT_DESKTOP: 'generic', https_proxy: 'http://' + proxy, HTTPS_PROXY: 'http://' + proxy,
    all_proxy: '', ALL_PROXY: '', no_proxy: '', NO_PROXY: '', JETTO_TEST_PROXY: proxy,
  } }],
] : windows && hosted ? [
  ['The update session finds the proxy in Windows Internet Settings', async t => {
    const server = registry('query', 'ProxyServer'), enabled = registry('query', 'ProxyEnable')
    try {
      put('ProxyServer', 'REG_SZ', proxy)
      put('ProxyEnable', 'REG_DWORD', '1')
      let from
      await t.w.again({ close: true, before() { from = t.w.outside().length } })
      await resolved(t, from)
    } finally {
      for (const [name, old] of [['ProxyEnable', enabled], ['ProxyServer', server]]) {
        if (old) put(name, ...old)
        else if (registry('query', name)) registry('delete', name, '/f')
      }
    }
  }, { env: { JETTO_TEST_PROXY: proxy } }],
] : []
