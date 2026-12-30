import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { test } from 'node:test'
import { Crashes, plainPage, stopped } from '../src/crash.ts'
import { policy, serve } from '../src/page.ts'

test('each crash waits longer, then even a manual try leads back to the plain page', () => {
  const crashes = new Crashes()
  assert.equal(crashes.cameBack(), null)
  for (const [when, wait] of [[0, 0], [1000, 1000], [3000, 4000]]) {
    assert.equal(crashes.next(when), wait)
    assert.equal(crashes.cameBack(), 'page')
    assert.equal(crashes.cameBack(), null)
  }
  assert.equal(crashes.next(8000), undefined)
  assert.equal(crashes.next(20_000), undefined)
  assert.equal(crashes.cameBack(), null)
})

test('only crashes less than two minutes old count', () => {
  const crashes = new Crashes()
  assert.equal(crashes.next(0), 0)
  assert.equal(crashes.next(119_999), 1000)
  assert.equal(crashes.next(120_000), 1000)
  for (let n = 2; n <= 10; n++) assert.equal(crashes.next(120_000 * n), 0)
})

const root = resolve(import.meta.dirname, '../../../ui/public')
test('even without the lost page’s address the plain page has a fixed place and forbids scripts', async () => {
  assert.equal(stopped, 'jetto://app/stopped.html')
  const response = await serve(root, new Request(stopped))
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('Content-Security-Policy'), policy.replace("script-src 'self'", "script-src 'none'"))
  assert.doesNotMatch(await response.text(), /<script|<link|\ssrc=|\sonclick=/i)
})

test('the plain page has the right words, drag area and one set of buttons on each system', () => {
  const html = readFileSync(resolve(root, 'stopped.html'), 'utf8')
  for (const os of ['darwin', 'linux', 'win32'] as const) {
    const plain = plainPage(html, os)
    assert.match(plain, /<header style="app-region: drag">/)
    assert.match(plain, /href="\/".*>Load the window again<\/a>/)
    assert.match(plain, /href="\/quit".*>Quit Jetto<\/a>/)
    assert.equal(plain.includes('href="/close"'), os === 'linux')
    assert.equal(plain.includes('app-region: no-drag'), os === 'linux')
    const words = os === 'darwin' ? 'this Mac again often helps.' : (os === 'linux' ? 'this computer' : 'Windows') + ' again or updating the graphics driver often helps.'
    assert.ok(plain.includes('Your chats and files are safe, and agents go on. Starting ' + words))
  }
})
