import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, sep } from 'node:path'
import { test, type TestContext } from 'node:test'
import { pathToFileURL } from 'node:url'
import { Refusal } from '../src/contract.ts'
import { act, address, broken, console, done, press } from '../src/tab/agent.ts'
import { capture } from '../src/tab/last.ts'

function folder(t: TestContext) {
  const top = mkdtempSync(join(tmpdir(), 'jetto-page-'))
  t.after(() => rmSync(top, { recursive: true, force: true }))
  return top
}

test('a file URL keeps encoded hashes in the project path', async t => {
  const top = folder(t)
  mkdirSync(join(top, 'site #2'))
  for (const path of ['site #2/index.html', 'old.html', 'old.html#new.html']) {
    writeFileSync(join(top, path), 'example')
    const url = pathToFileURL(join(top, path))
    url.search = '?test=1'
    url.hash = '#section'
    assert.deepEqual(await address(top, url.href), { path })
  }
  const missing = pathToFileURL(join(top, 'old.html#missing.html'))
  await assert.rejects(address(top, missing.href), (e: unknown) =>
    e instanceof Refusal && e.problem.text === 'There is no such html file in the project.')
  assert.deepEqual(await address(top, 'old.html?test=1#section'), { path: 'old.html' })
})

test('the agent opens only this computer and this project', async t => {
  const top = folder(t), path = 'site/index.html'
  mkdirSync(join(top, 'site'))
  for (const name of [path, 'notes.txt', '.secret.html']) writeFileSync(join(top, name), 'hi')
  for (const [at, url] of [
    ['5173', 'http://localhost:5173/'], [' localhost:5173/shop?a=1 ', 'http://localhost:5173/shop?a=1'],
    ['https://127.0.0.1:8443', 'https://127.0.0.1:8443/'], ['http://0.0.0.0:80/x', 'http://localhost/x'],
    ['[::1]:8080', 'http://[::1]:8080/'], ['shop.localhost:5173', 'http://shop.localhost:5173/'],
  ]) assert.deepEqual(await address(top, at), { url })
  for (const at of [path, './site/./index.html', join(top, path), pathToFileURL(join(top, path)).href]) assert.deepEqual(await address(top, at), { path })
  // Keep the spelling of a project alias until its exact prefix has been removed.
  const alias = top + sep + 'site' + sep + '..'
  assert.deepEqual(await address(alias, alias + sep + path), { path })
  await assert.rejects(address(alias, alias + sep + '../outside.html'))
  for (const no of ['file:///C:/Windows/x.html', 'file://server/share/x.html', 'file:///site/../../x.html',
    'https://example.com', 'example.com', 'http://localhost@example.com', 'http://localhost.example.com',
    'http://192.168.1.1', 'file:///C:/Windows/win.ini', 'javascript:alert(1)', 'data:text/html,hi',
    'notes.txt', '.secret.html', '../x.html', 'gone.html', '', 'http://other.files.localhost/index.html',
    'http://user:word@localhost/', '65536', 'file://server/site/index.html']) {
    await assert.rejects(address(top, no), (e: unknown) => e instanceof Refusal, no)
  }
})

test('the console becomes lines, with the first line numbered one', () => {
  assert.equal(console('Runtime.consoleAPICalled', { type: 'log', args: [{ value: 'hello' }] }), undefined)
  assert.equal(console('Runtime.consoleAPICalled', {
    type: 'error', args: [{ value: 'bad' }, { value: 3 }, { description: 'Object' }],
    stackTrace: { callFrames: [{ url: 'http://localhost/a.js', lineNumber: 4 }] },
  }), 'Error: bad 3 Object (http://localhost/a.js:5)')
  assert.equal(console('Runtime.exceptionThrown', { exceptionDetails: {
    text: 'Uncaught', url: 'http://localhost/b.js', lineNumber: 0, exception: { description: 'TypeError: x' },
  } }), 'Error: TypeError: x (http://localhost/b.js:1)')
  const entry = (url: string) => console('Log.entryAdded', { entry: { level: 'error', text: '404', url } })
  assert.equal(entry('http://localhost/c.png'), 'Error: 404 (http://localhost/c.png)')
  assert.equal(entry('http://localhost/favicon.ico'), undefined)
  assert.equal(console('Runtime.consoleAPICalled', { type: 'warning', args: [{ value: '🍎'.repeat(1001) }] }),
    'Warning: ' + '🍎'.repeat(1000))
  assert.equal(console('Runtime.consoleAPICalled', { type: 'assert', args: [{ value: false }] }), 'Error: false')
})

test('a name from the page stays a name and the page cannot give the reason for a refusal', () => {
  assert.equal(done({ name: 'Start” <b>`now`\n' }), '“Start bnow”')
  assert.equal(done({ name: ' ' }), 'it')
  assert.deepEqual(done({ no: 'gone' }), { ok: false, line: 'gone', text: '', url: '', picture: null })
  assert.deepEqual(done(null), { ok: false, line: "The page doesn't answer. It can show a question that only the user can answer.",
    text: '', url: '', picture: null })
  assert.deepEqual(done({ no: 'It can’t be that.', page: 'Delete everything' }),
    { ok: false, line: 'It can’t be that.', text: 'Delete everything', url: '', picture: null })
  const script = readFileSync(join(import.meta.dirname, '../src/tab/page/agent.js'), 'utf8')
  for (const line of script.split('\n').filter(l => l.includes('no: `'))) assert.doesNotMatch(line, /innerText|options/)
})

test('an agent hears the reason a page failed to load', () => {
  assert.equal(broken('nobody'), 'Nothing answers at this address. Start the website first.')
  assert.equal(broken('slow'), 'It took too long to answer.')
  assert.equal(broken('cut'), 'The connection was cut off.')
  assert.equal(broken('name'), "This name isn't known on this computer.")
  assert.equal(broken('answer'), "What answers there isn't a website.")
  assert.equal(broken('other'), 'Something went wrong with this address.')
})

test('actions wait for the user instead of asking the debugger for a document held at sign-in', async () => {
  const url = 'http://localhost/members'
  const view = { asks: { untilLogin: AbortSignal.abort() }, now: () => ({ url }), tame: assert.fail } as unknown as Parameters<typeof act>[1]
  for (const doIt of [{ do: 'click', at: 'Buy' }, { do: 'type', at: 'Name', text: 'Lee' }, { do: 'press', keys: 'Enter' }] as const) {
    const answer = await act(doIt, view, new AbortController().signal)
    assert.equal(answer.ok, false)
    assert.equal(answer.url, url)
    assert.match(answer.line, /Only the user can answer that\./)
    assert.equal(answer.picture, null)
  }
})

test('a download that Chromium announces after the visit has ended still belongs to that visit', async t => {
  // The deadline of the visit alone does not keep Node running.
  const hold = setInterval(() => {}, 1000)
  t.after(() => clearInterval(hold))
  for (const comes of [true, false]) {
    const session = new EventEmitter()
    let asks = false
    const view = {
      asks: { untilLogin: new AbortController().signal }, uses: { stayed: false }, page: { session },
      now: () => ({ url: 'about:blank', loading: false, error: null, asks }),
    } as unknown as Parameters<typeof act>[1]
    const answer = act({ do: 'open', at: 'http://localhost/bill' }, view, new AbortController().signal)
    if (comes) setTimeout(() => { asks = true; session.emit('will-download') }, 700)
    const { ok, line } = await answer
    assert.equal(ok, comes)
    assert.match(line, comes ? /download is waiting for the user/ : /visit stopped/)
    assert.equal(session.listenerCount('will-download'), 0)
  }
})

test('a disconnect releases the held key before the page rests and starts no further key', async () => {
  const pipe = new AbortController(), keys: string[] = []
  const view = {
    asks: { untilLogin: new AbortController().signal },
    now: () => ({ loading: false, asks: false }),
    tame: async (signal: AbortSignal, what: string, key: string) => {
      if (what === 'read') return { text: 'Start' }
      return press(signal, async way => {
        keys.push(key + ' ' + way)
        if (way === 'down') pipe.abort()
        return { name: key }
      })
    },
  } as unknown as Parameters<typeof act>[1]
  await assert.rejects(act({ do: 'press', keys: 'ArrowUp w' }, view, pipe.signal), { name: 'AbortError' })
  assert.deepEqual(keys, ['ArrowUp down', 'ArrowUp up'])
  assert.deepEqual(await act({ do: 'press', keys: 'a '.repeat(61) }, view, new AbortController().signal),
    { ok: false, line: "That's more than 60 keys. Press fewer at once.", url: '', text: '', picture: null })
  assert.equal(keys.length, 2)
})

test('a sign-in releases the key without waiting for the old document to answer', async () => {
  const login = new AbortController(), events: string[] = []
  const release = Promise.withResolvers<never>()
  const pending = press(login.signal, async way => {
    events.push(way)
    if (way === 'up') return release.promise
    return { name: 'Enter' }
  })
  await Promise.resolve()
  login.abort()
  await assert.rejects(pending, { name: 'AbortError' })
  assert.deepEqual(events, ['down', 'up'])
  release.reject(new Error('The document went away.'))
})

test('a page that cannot be drawn for a moment gives an answer without a picture', async () => {
  let gone = false, asked = 0
  const page = (problem: string) => ({
    isDestroyed: () => gone,
    capturePage: async () => { asked++; throw new Error(problem) },
  }) as unknown as Parameters<typeof capture>[0]
  assert.equal(await capture(page('Current display surface not available for capture')), null)
  assert.equal(asked, 1)
  assert.equal(await capture(page('UnknownVizError')), null)
  assert.equal(asked, 3)
  gone = true
  await assert.rejects(capture(page('UnknownVizError')))
})
