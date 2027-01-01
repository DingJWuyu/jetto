// A page in a task, reached through the same address bar as a user.
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { mkdirSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { assert, fact, hosted, str } from './lib.mjs'
import { chat } from './things.mjs'

export async function tab(t) {
  await chat(t)
  return openTab(t)
}
export async function openTab(t) {
  // A narrow window has no sidebar. Those flows make only one task.
  const list = t.list(), task = await t.task() ?? [...list.values()].find(x => x.agent)?.id, info = list.get(task)
  assert.equal(await t.run('window.jetto.can.browser'), true, 'the sandboxed tab is available')
  if (!await t.run('!!document.querySelector("[data-tab=web]")')) await t.key('p', { ctrl: true })
  await t.click('[data-tab=web]')
  await t.until('document.querySelector(".web-a input")', 'the address bar')
  return { task, project: info.project, top: info.folder || join(t.data, 'copies', task) }
}

export async function go(t, address) {
  await t.click('.web-a input')
  await t.run('document.querySelector(".web-a input").select()')
  await t.main.type(address)
  await t.key('Enter')
}

export async function visit(t, path = '/cart') {
  await go(t, t.w.at + path)
  const page = await t.w.page(x => x.url === t.w.at + path)
  await loaded(t, page, path)
  return page
}

export async function loaded(t, page, path, query = '') {
  await t.until(`document.querySelector('.web-a input')?.value === ${str(t.w.at.slice(7) + path + query)} && !document.querySelector('.web-a[aria-busy=true]')`, 'the address of ' + path)
  await page.until(`location.pathname === ${str(path)} && !!document.querySelector('h1')`, 'the page in the tab')
}

export async function item(t, label, menu = 'More') {
  await t.click('.web-h .b', menu)
  await t.click('.web-m .mi', label)
}

export async function press(page, selector, button = 'left') {
  const xy = await page.run(s => {
    const r = document.querySelector(s).getBoundingClientRect()
    return [r.x + r.width / 2, r.y + r.height / 2]
  }, selector)
  await page.mouse(...xy, 'click', button)
}

export const shop = `<!doctype html><title>Shop</title><style>body{margin:0;background:#1c6b78;color:white;height:3600px}a{color:white}</style>
  <h1>Your cart</h1><input id="box"><a href="/next">Next</a>
  <form method="post" action="/post"><input name="item" value="fern"><button>Order</button></form>`
let stream, form
export function web(url, req, res, body) {
  switch (url.pathname) {
    case '/redirect': res.writeHead(302, { location: '/shelf' }).end(); return
    case '/wait': res.writeHead(200, { 'content-type': 'text/html' }); res.write(shop); return
    case '/lib.js': res.writeHead(200, { 'content-type': 'text/javascript' }).end('window.library = 3'); return
    case '/post': form = [req.method, req.headers.origin, req.headers['sec-fetch-site'], body]; break
    case '/events': stream = res; res.writeHead(200, { 'content-type': 'text/event-stream' }); res.write('data: one\n\n'); return
    case '/favicon.ico': res.writeHead(404).end(); return
  }
  return shop
}

// Send a real WebSocket text frame. An ordinary HTTP response would leave the promise pending.
async function socket(page) {
  const server = createServer(), sockets = new Set()
  server.on('upgrade', (req, client) => {
    sockets.add(client)
    const accept = createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64')
    client.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + accept + '\r\n\r\n')
    client.write(Buffer.from([0x81, 4, ...Buffer.from('fern')]))
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  try {
    assert.equal(await page.run(port => new Promise((done, fail) => {
      const ws = new WebSocket('ws://127.0.0.1:' + port)
      ws.onmessage = e => { done(e.data); ws.close() }
      ws.onerror = () => fail(new Error('the socket failed'))
    }), server.address().port), 'fern')
  } finally {
    for (const client of sockets) client.destroy()
    server.close()
  }
}

async function tools(t) {
  const { top } = await tab(t)
  const page = await visit(t)
  await item(t, 'Developer tools')
  await t.wait(() => t.w.outside().includes('Developer tools opened.'), 'Electron opened developer tools')
  writeFileSync(join(top, 'inspect.html'), '<h1>Inspect</h1>')
  writeFileSync(join(top, 'count.json'), '37')
  await go(t, 'inspect.html')
  await page.until('document.querySelector("h1")?.textContent === "Inspect"', 'the file with developer tools attached')
  assert.equal(await page.run('fetch("count.json").then(r => r.json())'), 37)
  assert.equal(await page.run('fetch("devtools://devtools/bundled/devtools_app.html").then(() => true, () => false)'), false)
  page.close()
}

export default [
  ...(hosted ? [['Developer tools open and the project still serves its files', tools, { web, env: { JETTO_POS: undefined } }]] : []),
  ['A website and a file in the browser tab', async t => {
    const { top, task } = await tab(t)
    const page = await visit(t)
    assert.equal(await page.run('document.title'), 'Shop')
    assert.doesNotMatch(await page.run('navigator.userAgent'), /jetto|electron/i)
    assert.equal(await t.run('document.querySelector(".web-h [aria-label=Back]").ariaDisabled'), 'true', 'no blank page in the history')
    await press(page, 'a')
    await loaded(t, page, '/next')
    await t.click('.web-h .b', 'Back')
    await loaded(t, page, '/cart')
    await t.click('.web-h .b', 'Forward')
    await loaded(t, page, '/next')
    const reads = () => t.w.heard.filter(s => s === 'GET /next').length, was = reads()
    await t.click('.web-h .b', 'Load again')
    await t.wait(() => reads() > was, 'the page loaded again')
    await loaded(t, page, '/next')
    await go(t, t.w.at + '/wait')
    await page.until('location.pathname === "/wait" && document.readyState === "loading"', 'a page that has not finished loading')
    await t.click('.web-h .b', 'Stop loading')
    await loaded(t, page, '/wait')
    await go(t, t.w.at + '/cart')
    await loaded(t, page, '/cart')
    const scale = await page.run('devicePixelRatio')
    for (const [label, w, h] of [['Phone', 390, 844], ['Tablet', 820, 1180]]) {
      await item(t, label, 'Size')
      await page.until(`Math.abs(innerWidth - ${w}) < 4 && Math.abs(innerHeight - ${h}) < 4`, label)
      fact(label + ' reports ' + await page.run('innerWidth + " by " + innerHeight'))
    }
    await item(t, 'As wide', 'Size')
    await page.until(`devicePixelRatio === ${scale}`, 'the normal size')
    await item(t, 'Zoom in')
    await page.until(`Math.abs(devicePixelRatio / ${scale} - 1.1) < 0.001`, 'the page is larger')
    await item(t, 'Back to 100%')
    await page.until(`devicePixelRatio === ${scale}`, 'the old size')
    for (const scheme of ['Dark', 'Light']) {
      await item(t, scheme + ' page')
      await page.until(`matchMedia('(prefers-color-scheme: ${scheme.toLowerCase()})').matches`, scheme)
    }
    await item(t, 'Developer tools')
    await t.wait(() => t.w.outside().includes('tools\n'), 'developer tools')
    await item(t, 'Open in your own browser')
    await t.wait(() => t.w.outside().includes('url ' + t.w.at + '/cart'), 'open this address outside')
    await page.run(() => { document.cookie = 'cart=lemon'; localStorage.cart = 'lemon' })
    assert.equal(await page.run('document.cookie'), 'cart=lemon')
    const before = await page.run('performance.timeOrigin')
    await item(t, 'Clear cookies')
    await page.until(`performance.timeOrigin > ${before} && document.readyState === "complete"`, 'a fresh page')
    assert.deepEqual(await page.run('[document.cookie, localStorage.cart ?? null]'), ['', null])

    mkdirSync(join(top, 'site'))
    writeFileSync(join(top, 'site/a #2.html'), `<!doctype html><title>Made</title><link rel="stylesheet" href="look.css">
      <h1>Made here</h1><script src="app.js"></script><script src="${t.w.at}/lib.js"></script>`)
    writeFileSync(join(top, 'site/look.css'), 'h1{color:rgb(1,2,3)}')
    writeFileSync(join(top, 'site/app.js'), 'new Worker("worker.js").onmessage = e => document.title = e.data')
    writeFileSync(join(top, 'site/worker.js'), 'fetch("data.json").then(r => r.json()).then(d => postMessage(d.name))')
    writeFileSync(join(top, 'site/data.json'), '{"name":"Mint"}')
    await go(t, 'site/a #2.html')
    await t.until('document.querySelector(".web-a input").value === "site/a #2.html" && !document.querySelector(".web-a[aria-busy=true]")', 'the name of the file')
    await page.until('document.title === "Mint"', 'a worker reads its own data file')
    assert.equal(await page.run('location.href'), 'http://' + task.toLowerCase() + '.files.localhost/site/a%20%232.html')
    assert.deepEqual(await page.run('[getComputedStyle(document.querySelector("h1")).color, window.library]'), ['rgb(1, 2, 3)', 3])
    await t.click('.web-h .b', 'Back')
    await loaded(t, page, '/cart')
    await t.click('.web-h .b', 'Forward')
    await page.until('document.title === "Mint"', 'the file after going forward')
    page.close()
  }, { web }],
  ['Redirects, forms, events and a web socket in the tab', async t => {
    await tab(t)
    const page = await visit(t)
    await go(t, t.w.at + '/redirect')
    await loaded(t, page, '/shelf')
    await press(page, 'button')
    await loaded(t, page, '/post')
    assert.deepEqual(form, ['POST', t.w.at, 'same-origin', 'item=fern'])
    await page.run(() => {
      window.messages = []
      window.stream = new EventSource('/events')
      stream.onmessage = e => messages.push(e.data)
    })
    await page.until('messages.length === 1', 'the first event before sending the second')
    stream.write('data: two\n\n')
    await page.until('messages.length === 2', 'the second event')
    assert.deepEqual(await page.run('(stream.close(), messages)'), ['one', 'two'])
    await socket(page)
    page.close()
  }, { web }],
]
