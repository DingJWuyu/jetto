import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import type { BrowserWindow } from 'electron'
import { bridge } from '../src/bridge.ts'
import { controls } from '../src/controls.ts'
import { isCall, isEvent, origin, unavailable } from '../src/contract.ts'
import type { Link } from '../src/link.ts'
import { serve } from '../src/page.ts'

test('names from Object and names outside the contract cannot cross IPC', () => {
  for (const name of ['__proto__', 'toString', 'constructor', '', 'attach ', ['attach'], undefined, 42]) {
    assert.equal(isCall(name), false)
    assert.equal(isEvent(name), false)
  }
  assert.ok(isCall('attach') && !isEvent('attach'))
  assert.ok(isEvent('engine') && !isCall('engine'))
})

test('the main process ignores a child frame, another window, a foreign origin and a frame that is gone', async () => {
  const ipc = Object.assign(new EventEmitter(), {
    handle(name: string, f: (...args: unknown[]) => unknown) { assert.equal(name, 'call'); call = f },
  })
  let call!: (...args: unknown[]) => unknown, hear!: (text: string) => void
  const sent: unknown[] = [], calls: unknown[] = []
  const page = {
    mainFrame: { origin, url: origin + '/' }, ipc, isDestroyed: () => false, isCrashed: () => false,
    send: (name: string, value: unknown) => sent.push([name, value]),
  }
  const link = { attach: (f: typeof hear) => { hear = f }, send: (text: string) => calls.push(text) }
  let full = false
  const win = Object.assign(new EventEmitter(), { webContents: page, isFullScreen: () => full, isDestroyed: () => false })
  const frame = win as unknown as BrowserWindow
  bridge(frame, 'here', link as unknown as Link, 'main', {
    startup: () => false, set_startup: () => {},
    came_back: () => null, ...controls(frame, () => {}, () => ({ x: 0, y: 0 }), () => ({ width: 880, height: 510 })), clock_hours: async () => '24' as const, app_icon: () => {},
  })
  const own = { sender: page, senderFrame: page.mainFrame }
  assert.deepEqual(await call(own, 'clock_hours'), { yes: '24' })
  assert.deepEqual(call(own, 'data_folder'), { yes: 'here' })
  assert.deepEqual(call(own, 'constructor'), { no: unavailable })
  assert.deepEqual(call(own, 'window', null), { no: unavailable })
  assert.deepEqual(call(own, 'open_url'), { no: { kind: 'other', text: unavailable, detail: null } })
  assert.deepEqual(call(own, 'attach'), { yes: undefined })
  ipc.emit('send', own, 'from the page')
  hear('snapshot')
  const denied = (event: unknown) => {
    ipc.emit('send', event, 'from somewhere else')
    const reply = call(event, 'data_folder')
    assert.ok(reply instanceof Promise)
    return Promise.race([reply, Promise.resolve('no reply')])
  }
  for (const event of [{ ...own, sender: {} }, { ...own, senderFrame: { origin } }, { ...own, senderFrame: null }]) {
    assert.equal(await denied(event), 'no reply')
  }
  page.mainFrame.url = origin + '/#here'
  assert.deepEqual(call(own, 'data_folder'), { yes: 'here' })
  hear('after pushState')
  page.mainFrame.url = origin + '/stopped.html'
  assert.equal(await denied(own), 'no reply')
  hear('on the plain page')
  page.mainFrame.url = origin + '/'
  page.mainFrame.origin = 'https://app'
  assert.equal(await denied(own), 'no reply')
  hear('after navigation')
  assert.deepEqual(calls, ['from the page'])
  assert.deepEqual(sent.splice(0), [['engine', 'snapshot'], ['engine', 'after pushState']])
  page.mainFrame.origin = origin
  full = true
  assert.deepEqual(call(own, 'attach'), { yes: undefined })
  assert.deepEqual(sent, [['full_screen', true]], 'a page that comes back in full screen hears so')
})

test('only local interface files are served, with the same policy on the page and its scripts', async t => {
  const root = mkdtempSync(join(tmpdir(), 'jetto-ui-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  mkdirSync(join(root, 'assets'))
  writeFileSync(join(root, 'index.html'), 'the interface')
  writeFileSync(join(root, 'assets', 'app.js'), 'script')
  const get = (url: string, method = 'GET') => serve(root, new Request(url, { method }))
  for (const [path, type, body] of [['/', 'text/html', 'the interface'], ['/?chat=a1', 'text/html', 'the interface'], ['/assets/app.js', 'text/javascript', 'script']]) {
    const page = await get(origin + path)
    assert.equal(page.status, 200)
    assert.equal(page.headers.get('content-type'), type)
    assert.equal(page.headers.get('x-content-type-options'), 'nosniff')
    const policy = page.headers.get('content-security-policy')!.split('; ')
    for (const name of ['connect-src', 'object-src', 'base-uri', 'form-action', 'frame-ancestors']) {
      assert.ok(policy.includes(name + " 'none'"), name)
    }
    assert.deepEqual(policy.filter(rule => /pic:|doc:|run:/.test(rule)), [
      "img-src 'self' data: blob: pic://localhost", 'media-src blob: pic://localhost doc:', 'frame-src doc: run:',
    ])
    assert.equal(new Set(policy.map(rule => rule.split(' ')[0])).size, policy.length)
    for (const name of ['default-src', 'script-src']) assert.ok(policy.includes(name + " 'self'"))
    assert.doesNotMatch(policy.join(' '), /https?:|unsafe-eval|\*/)
    assert.equal(await page.text(), body)
  }
  for (const url of ['https://app/', 'jetto://other/', 'jetto://app:80/', 'jetto://app/%2Findex.html',
    'jetto://app/.hidden.js', 'jetto://app/file.txt', 'jetto://app/assets/missing.js']) {
    assert.equal((await get(url)).status, 404)
  }
  assert.equal((await get(origin + '/', 'POST')).status, 404)
})
