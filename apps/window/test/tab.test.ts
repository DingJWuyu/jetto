import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import type { BrowserWindow, WebContents } from 'electron'
import { linkSync, mkdirSync, mkdtempSync, realpathSync, rmSync, truncateSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test, type TestContext } from 'node:test'
import type { Push, Task, World } from '../../../ui/src/protocol.ts'
import { unavailable } from '../src/contract.ts'
import { Folders } from '../src/folders.ts'
import { known, lineOf, placeOf, site } from '../src/site.ts'
import { historyButtons } from '../src/tab/history.ts'
import { address, fileOf, local, mayGo, PageFolder, PageUses, recentTabInput, request } from '../src/tab/rules.ts'
import { clocks } from './clocks.ts'

test('only a user key in a tab starts a fresh minute for a restart', async t => {
  const { advance } = clocks(t), a = new PageUses(), b = new PageUses()
  assert.equal(a.press('mouseDown'), 0)
  assert.equal(recentTabInput(), false)
  a.press('keyDown')
  await advance(59_999)
  assert.ok(recentTabInput())
  b.press('rawKeyDown')
  await advance(59_999)
  assert.ok(recentTabInput())
  // The user can type in the page while the agent uses it.
  b.begin('agent')
  b.press('keyDown')
  b.finish('agent')
  a.press('mouseDown')
  a.press('keyUp')
  await advance(59_999)
  assert.ok(recentTabInput())
  await advance(1)
  assert.equal(recentTabInput(), false)
})

test('the first image takes its folder from the committed page even before the navigation notice', () => {
  const folder = new PageFolder('T'), one = address('T', 'first/page.html'), two = address('T', 'second/index.html')
  const site = 'http://localhost:8080/'
  folder.open(one)
  assert.equal(folder.forPage(site), undefined)
  assert.equal(folder.forPage(two.href), undefined)
  assert.equal(folder.forPage(one.href), 'first/')
  folder.arrived(one.href)
  folder.open(two)
  assert.equal(folder.forPage(one.href), 'first/')
  assert.equal(folder.forPage(two.href + '#picture'), 'second/')
  assert.equal(folder.forPage(address('other', 'second/index.html').href), undefined)
  folder.arrived(two.href)
  assert.equal(folder.forPage(address('T', 'second/next.html').href), 'second/')
  assert.equal(folder.forPage(site), undefined)
})

test('a request waits only for the document that is on its way', () => {
  const folder = new PageFolder('T'), one = address('T', 'first/page.html'), script = address('T', 'first/app.js').href
  const site = 'http://localhost:8080/'
  assert.equal(folder.coming(script, site), false)
  folder.open(one)
  assert.equal(folder.coming(script, site), true)
  assert.equal(folder.coming(one.href, site), false, 'the document itself')
  assert.equal(folder.coming(script, one.href + '#part'), false, 'it is there')
  folder.arrived(one.href)
  assert.equal(folder.coming(script, one.href), false)
  folder.open(address('T', 'second/index.html'))
  assert.equal(folder.coming(script, one.href), true)
  folder.open(new URL(site))
  assert.equal(folder.coming(script, one.href), false, 'a website brings no files')
})

test('only the last page use can start cleanup, including after reconnecting', () => {
  for (const [first, last] of [['old', 'new'], ['new', 'old']]) {
    const uses = new PageUses()
    assert.ok(!uses.finish('did-not-start'))
    assert.ok(uses.begin('old'))
    const since = uses.since
    assert.ok(!uses.begin('new'))
    assert.equal(uses.since, since)
    assert.ok(!uses.finish(first))
    assert.ok(!uses.finish(first))
    assert.ok(!uses.finish('did-not-start'))
    assert.ok(uses.active)
    assert.equal(uses.since, since)
    const press = performance.now()
    assert.ok(uses.finish(last))
    assert.ok(uses.since >= press)
    assert.ok(!uses.active)
    assert.ok(!uses.finish(last))
  }
  const next = new PageUses()
  assert.ok(next.begin('reconnected'))
  assert.ok(!next.finish('old'))
  assert.ok(next.active)
  assert.ok(next.finish('reconnected'))
})

test('page use markers are private and each task has the profile the engine gave it', () => {
  const folders = new Folders('data')
  const task = 'T1', project = 'P1', call = (what: unknown, id = task, profile = project) =>
    request(folders, { task: id, project: profile, what })
  const refused = (f: () => unknown) => assert.throws(f, e => e === unavailable)
  refused(() => call({ do: 'now' }))
  folders.learn({ t: 'changes', changes: [{ is: 'task', task: { id: task, project } }, { is: 'task', task: { id: 'T2', project: '' } }] } as Push)
  for (const action of ['use', 'rest', 'tame', 'errors', 'shot', 'toString']) refused(() => call({ do: action, id: 'test' }))
  for (const args of [null, {}, { do: 'open', url: 1 }, { do: 'open', path: 'a', scroll: [1, 'x'] },
    { do: 'where', sel: null, tag: '', words: '' }, { do: 'where', sel: 'input', tag: 3, words: '' },
    { do: 'where', sel: 'a', tag: '<a>' }, { do: 'find', text: 1 }, { do: 'find', text: 'rose', back: 'no' },
    { do: 'find', focus: 'yes' }, { do: 'find', text: 'rose', focus: 'restore' },
    { do: 'place', at: { x: 1, y: 2, width: Infinity, height: 3 } }, { do: 'zoom', to: NaN }, { do: 'reload', fresh: 0 }]) {
    refused(() => call(args))
  }
  assert.equal(call({ do: 'marks' }).what.do, 'marks')
  assert.equal(call({ do: 'where', sel: '#button', tag: '<button>', words: 'Order' }).what.do, 'where')
  const what = { do: 'now' }
  assert.deepEqual(call(what), { task, project, what })
  assert.equal(call(what, 'T2', 'T2').project, 'T2')
  refused(() => call(what, task, 'P2'))
  refused(() => call(what, '../', project))
  refused(() => call(what, task, '../'))
  folders.learn({ t: 'changes', changes: [{ is: 'task', task: { id: task, project: 'P2' } }] } as Push)
  for (const what of [{ do: 'place', at: null }, { do: 'aside' }, { do: 'close' }]) assert.deepEqual(call(what).what, what)
  refused(() => call({ do: 'place', at: { x: 1, y: 2, width: 3, height: 4 } }))
  refused(() => call({ do: 'open', path: 'index.html' }))
  refused(() => call({ do: 'clear' }))
  folders.learn({ t: 'changes', changes: [{ is: 'task_gone', id: task }] })
  refused(() => call(what))
  assert.equal(call({ do: 'close' }).what.do, 'close')
})

test('reconnecting keeps a page only while its task has the same folder and project', () => {
  const folders = new Folders('data')
  const task = { id: 'T', project: 'P', folder: 'shop' } as Task
  const snapshot = (...tasks: Task[]) => folders.learn({ t: 'snapshot', snapshot: { projects: [{ id: 'P', folder: 'shop' }], tasks } as World })
  for (const next of [[], [{ ...task, deleted: '2026-12-30' }], [{ ...task, folder: 'other' }], [{ ...task, project: 'Q' }]]) {
    snapshot(task)
    assert.equal(folders.profile(task.id), task.project)
    let closed = 0
    const stop = folders.watchTask(task.id, () => { closed++; stop() })
    snapshot(task)
    assert.equal(closed, 0)
    snapshot(...next)
    snapshot()
    assert.equal(closed, 1)
  }
})

test('a page keeps its original project and folder while its chat changes windows', () => {
  const main = new Folders('data'), own = new Folders('data')
  const task = { id: 'T', project: 'P', folder: 'shop' } as Task
  const snapshot = (folders: Folders, ...tasks: Task[]) =>
    folders.learn({ t: 'snapshot', snapshot: { projects: [{ id: 'P', folder: 'shop' }], tasks } as World })
  snapshot(main, task)
  const location = main.location(task.id)
  let closed = 0
  const stop = own.watchTask(task.id, () => closed++, location)
  snapshot(own, task)
  snapshot(main)
  assert.equal(closed, 0)
  stop()
  main.watchTask(task.id, () => closed++, location)
  assert.equal(closed, 1, 'the destination already knows the task has gone')
  snapshot(own, { ...task, folder: 'other' })
  snapshot(main)
  assert.equal(closed, 1, 'neither window watches a closed page')
  const fresh = new Folders('data')
  fresh.watchTask(task.id, () => closed++, location)
  snapshot(fresh, { ...task, project: 'Q' })
  assert.equal(closed, 2, 'the new window checks its first snapshot')
})

test('a prestarted agent can ask before its task reaches the same connection', async t => {
  const folders = new Folders('data'), other = new Folders('data')
  const change = (id: string): Push => ({ t: 'changes', changes: [
    { is: 'task', task: { id, project: 'P', folder: 'shop' } as Task },
  ] })
  const waiting = folders.waitForTask('T', t.signal).then(() => folders.location('T'))
  other.learn(change('T'))
  folders.learn(change('U'))
  await Promise.resolve()
  folders.learn(change('T'))
  assert.deepEqual(await waiting, { project: 'P', folder: 'shop' })
  await folders.waitForTask('T', t.signal)
  const pipe = new AbortController()
  const gone = folders.waitForTask('V', pipe.signal)
  pipe.abort()
  await assert.rejects(gone, { name: 'AbortError' })
})

test('the first folder a chat reveals belongs to the same page until it changes', () => {
  for (const next of [undefined, 'other']) {
    const folders = new Folders('data')
    const learn = (folder?: string) => folders.learn({ t: 'changes', changes: [
      { is: 'task', task: { id: 'T', project: '', folder } as Task },
    ] })
    learn()
    let closed = 0
    const stop = folders.watchTask('T', () => { closed++; stop() })
    learn('chat')
    learn('chat')
    assert.equal(closed, 0)
    assert.equal(folders.task('T'), 'chat')
    learn(next)
    assert.equal(closed, 1)
  }
})

test('Windows accepts standalone browser commands and counts a side button just once', async () => {
  const steps: string[] = []
  let visible = true, focused = true
  const win = Object.assign(new EventEmitter(), { isDestroyed: () => false })
  const page = Object.assign(new EventEmitter(), {
    isFocused: () => focused,
    navigationHistory: {
      canGoBack: () => true, canGoForward: () => true,
      goBack: () => steps.push('back'), goForward: () => steps.push('forward'),
    },
  })
  let told = 0
  historyButtons(win as unknown as BrowserWindow, page as unknown as WebContents, () => visible, () => told++, 'win32')
  const button = (type: string, button: string) => page.emit('before-mouse-event', { preventDefault() {} }, { type, button })
  const command = (direction: string) => win.emit('app-command', {}, 'browser-' + direction)
  command('backward')
  command('backward')
  assert.deepEqual(steps.splice(0), ['back', 'back'])
  assert.equal(told, 2)
  for (const [buttonName, direction] of [['back', 'backward'], ['forward', 'forward']]) {
    button('mouseDown', buttonName)
    command(direction)
    button('mouseUp', buttonName)
    command(direction)
    assert.deepEqual(steps.splice(0), [buttonName])
    await new Promise(resolve => setImmediate(resolve))
    command(direction)
    assert.deepEqual(steps.splice(0), [buttonName])
  }
  focused = false
  command('backward')
  focused = true
  visible = false
  command('forward')
  page.emit('destroyed')
  assert.equal(win.listenerCount('app-command'), 0)
  assert.deepEqual(steps, [])
})

test('only this computer is local', () => {
  for (const yes of ['http://localhost:5173/a', 'https://localhost', 'http://127.0.0.1:8000', 'http://127.1/',
    'http://2130706433/', 'http://127.0.0.9/', 'http://[::1]:3000/', 'http://shop.localhost:5173/', 'http://LOCALHOST/']) {
    assert.ok(local(new URL(yes)), yes)
  }
  for (const no of ['http://example.com/', 'http://localhost.example.com/', 'http://notlocalhost/', 'http://localhost@example.com/',
    'http://example.com#localhost', 'http://me:pw@localhost/', 'http://127.0.0.1.nip.io/', 'http://192.168.1.5/', 'http://0.0.0.0/',
    'http://[::ffff:8.8.8.8]/', 'file:///C:/Windows/win.ini', 'file://localhost/C:/a', 'file://server/share', 'javascript:alert(1)',
    'data:text/html,hi', 'edge://settings', 'tauri://localhost', 'ftp://localhost/', 'about:blank']) {
    assert.equal(local(new URL(no)), false, no)
  }
  assert.ok(mayGo('T1', new URL('about:blank')))
  for (const no of ['http://t2.files.localhost/', 'http://t1.files.localhost:80@other.test/', 'https://t1.files.localhost/',
    'http://t1.files.localhost:8888/', 'http://t1.files.localhost./', 'jetto://app/', 'file:///x']) {
    assert.equal(mayGo('T1', new URL(no)), false, no)
  }
})

test('the address of a file keeps punctuation and belongs to only this task', () => {
  const url = address('01ABC', 'a b/ü.html')
  assert.equal(url.href, 'http://01abc.files.localhost/a%20b/%C3%BC.html')
  assert.ok(local(url) && mayGo('01ABC', url) && !mayGo('01ABD', url))
  assert.equal(fileOf('01ABC', url), 'a b/ü.html')
  assert.equal(fileOf('01ABD', url), null)
  assert.equal(fileOf('01ABC', new URL('http://01abc.files.localhost/a%2Fb')), null)
  assert.ok(!address('T', '../../x').pathname.includes('..'))
  assert.equal(address('T', 'a b\\page#2.html').pathname, '/a%20b/page%232.html')
})

function fixture(t: TestContext) {
  const top = mkdtempSync(join(realpathSync.native(tmpdir()), 'jetto-tab-'))
  t.after(() => rmSync(top, { recursive: true, force: true }))
  function put(name: string, text = 'secret') {
    const path = join(top, name)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, text)
    return path
  }
  put('index.html', '<h1 id="top">Hi</h1>\n<p>One\n<p class="x">Two words')
  put('a b/index.html', 'deep')
  put('a b/app.js', '1')
  put('film.mp4', '0123456789')
  const get = (path: string, range: string | null = null, base = '') => site(top, base, path, range, false)
  return { top, put, get }
}

test('a page gets a library that an installer such as Bun hard-linked from its cache', async t => {
  const { top, put, get } = fixture(t)
  mkdirSync(join(top, 'node_modules'))
  linkSync(put('store.js', 'export const pear = 1'), join(top, 'node_modules/pear.js'))
  const { status, bytes } = await get('/node_modules/pear.js')
  assert.equal(status, 200)
  assert.equal(String(bytes), 'export const pear = 1')
})

test('a very large file only comes in parts', async t => {
  const { put, get } = fixture(t), whole = 64 << 20
  truncateSync(put('large.wasm'), whole + 1)
  truncateSync(put('fits.wasm'), whole)
  for (const range of [null, 'bytes=-5', 'bytes=99999999999-', 'lines=1-2']) assert.equal((await get('/large.wasm', range)).status, 413)
  const piece = await get('/large.wasm', 'bytes=0-')
  assert.equal(piece.status, 206)
  assert.ok(Buffer.isBuffer(piece.bytes) && piece.bytes.length === 4 << 20)
  const fits = await get('/fits.wasm')
  assert.equal(fits.status, 200)
  assert.ok(Buffer.isBuffer(fits.bytes) && fits.bytes.length === whole)
})

test('a tab serves the project and keeps its secrets private', async t => {
  const { get, put } = fixture(t)
  for (const name of ['.env', '.git/config', 'server.pem', 'notes.md', 'main.py', 'a b/.git/config']) put(name)
  put('a b/page#2.html', 'right page')
  assert.match((await get('/')).headers.get('Content-Type')!, /text\/html/)
  assert.equal((await get('/a%20b/')).bytes.toString(), 'deep')
  assert.equal((await get(address('task', 'a b/page#2.html').pathname)).bytes.toString(), 'right page')
  assert.match((await get('/a%20b/app.js')).headers.get('Content-Type')!, /javascript/)
  for (const path of ['/.env', '/%2eenv', '/.ENV', '/a%20b/..%2f.env', '/../x', '/a%20b/%2e%2e/index.html', '/.git/config',
    '/GIT~1/config', '/server.pem', '/notes.md', '/main.py', '/a%20b/.git/', '/SERVER.PEM', '/.env::$DATA', '/index.html:x',
    '/C:/Windows/win.ini', '//server/share', '/nothing', '/%ff']) assert.equal((await get(path)).status, 404, path)
})

test('the preview keeps sign-in JSON private', async t => {
  const { top, get, put } = fixture(t)
  for (const name of ['credentials.json', 'auth.json', 'a b/CrEdEnTiAlS.JsOn', 'a b/AUTH.JSON', 'data.json']) put(name, '{}')
  for (const name of ['/credentials.json', '/auth.json', '/a%20b/CrEdEnTiAlS.JsOn', '/a%20b/%41UTH.JSON']) {
    for (const range of [null, 'bytes=0-0']) assert.equal((await get(name, range)).status, 404)
  }
  assert.equal(await known(top, '/auth.json'), undefined)
  assert.equal((await get('/data.json')).bytes.toString(), '{}')
})

test('a page in a folder only gets that folder', async t => {
  const { get } = fixture(t)
  for (const yes of ['/a%20b/app.js', '/a%20b/']) assert.equal((await get(yes, null, 'a b')).status, 200)
  for (const no of ['/index.html', '/film.mp4', '/']) assert.equal((await get(no, null, 'a b')).status, 404)
  assert.equal((await get('/index.html', null, 'gone')).status, 404)
})

test('a film comes in pieces even when the end of the range is open', async t => {
  const { get, put } = fixture(t)
  const part = await get('/film.mp4', 'bytes=2-4')
  assert.equal(part.status, 206)
  assert.equal(part.bytes.toString(), '234')
  assert.equal(part.headers.get('Content-Range'), 'bytes 2-4/10')
  assert.equal((await get('/film.mp4', 'bytes=200-')).status, 200)
  truncateSync(put('long.mp4'), 100 << 20)
  assert.equal((await get('/long.mp4', 'bytes=0-')).headers.get('Content-Range'), 'bytes 0-4194303/104857600')
})

test('what a page says about its files is checked', async t => {
  const { top, put } = fixture(t)
  assert.equal(await known(top, join(top, 'a b/app.js')), 'a b/app.js')
  assert.equal(await known(top, '/a b/app.js?t=12'), 'a b/app.js')
  put('a b/page#2.html')
  assert.equal(await known(top, '/a b/page#2.html', true), 'a b/page#2.html')
  for (const name of ['/.env', '../x', 'C:/Windows/win.ini', '//server/share/a.js', 'a b', '']) assert.equal(await known(top, name), undefined)
  assert.equal(await lineOf(top, 'index.html', '<p class="x">', ''), 3)
  assert.equal(await lineOf(top, 'index.html', '<p', 'Two words'), 3)
  assert.equal(await lineOf(top, 'index.html', '<p', 'o'), undefined)
})

test('a note uses a real project file or a unique line in the HTML at this address', async t => {
  const { top, put } = fixture(t)
  const look = (said: unknown, path = '/shop') => placeOf(top, said, 'http://localhost' + path, '<unknown>', 'Two words')
  const file = 'src/Cart.tsx'
  const full = put(file, 'Two words')
  assert.deepEqual(await look({ file: full, line: 42 }), { file, line: 42 })
  for (const line of [null, 0, -1, '12', 1.5, 10_000_000]) {
    assert.deepEqual(await look({ file: '/src/Cart.tsx?t=5', line }), { file, line: null })
  }
  put('.env')
  put('auth.json')
  for (const file of ['../secret', '.env', 'auth.json', 'C:/Windows/win.ini', 'missing.tsx', 3]) {
    assert.equal(await look({ file, line: 1 }), null)
    assert.deepEqual(await look({ file, line: 1 }, '/'), { file: 'index.html', line: 3 })
  }
  put('public/order #2.htm', 'First\nTwo words')
  assert.deepEqual(await look(null, '/order%20%232.htm?a=b#title'), { file: 'public/order #2.htm', line: 2 })
  put('a b/index.html', 'Two words')
  assert.deepEqual(await look(null, '/a%20b/'), { file: 'a b/index.html', line: 1 })
  assert.deepEqual(await look(null, '/a%20b'), { file: 'a b/index.html', line: 1 })
  put('a b/index.html', 'Two words\nTwo words')
  assert.equal(await look(null, '/a%20b'), null)
  assert.equal(await look(null, '/src/Cart.tsx'), null)
  assert.equal(await look(null, '/bad%'), null)
})
