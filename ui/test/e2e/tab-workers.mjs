// A page of project files with every kind of worker, one of which answers for the page, and a website with its own.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { assert } from './lib.mjs'
import { reopen } from './tab-rest.mjs'
import { go, loaded, tab, visit, web } from './tab.mjs'

const read = `const read = () => Promise.all(['count.json', '../outside.json', 'credentials.json', 'http://other.files.localhost/count.json'].map(async name => {
  try { const r = await fetch(name); return r.ok ? await r.text() : r.status } catch { return 'failed' }
}));`
const expected = ['37', 404, 404, 'failed']

async function answers(page) {
  await page.until('document.querySelector("h1")?.innerText === "Garden"', 'the project page')
  await page.run(() => {
    window.heard = {}
    const shared = window.shared = new SharedWorker('shared.js')
    shared.port.onmessage = e => { heard.shared = e.data }
    shared.onerror = () => { heard.shared = 'failed to load' }
    new Worker('plain.js').onmessage = e => { heard.plain = e.data }
    navigator.serviceWorker.onmessage = e => { heard.service = e.data }
    navigator.serviceWorker.register('service.js').then(() => navigator.serviceWorker.ready)
      .then(r => r.active.postMessage('read'), e => { heard.service = String(e) })
  })
  await page.until('heard.shared && heard.service && heard.plain', 'an answer from each worker')
  assert.deepEqual(await page.run('heard'), { shared: expected, service: expected, plain: expected })
}

async function through(page) {
  await page.until('document.querySelector("h1")?.innerText === "Garden" && !!navigator.serviceWorker.controller && !window.heard', 'the page by way of its service worker')
  assert.equal(await page.run('fetch("count.json").then(r => r.text())'), '37')
}

async function workers(t) {
  const { top, task } = await tab(t)
  const put = (name, text) => writeFileSync(join(top, name), text)
  mkdirSync(join(top, 'garden'))
  put('garden/page.html', '<h1>Garden</h1>')
  put('garden/count.json', '37')
  put('outside.json', '19')
  put('garden/credentials.json', '1234')
  put('garden/shared.js', read + 'onconnect = e => read().then(data => e.ports[0].postMessage(data))')
  put('garden/plain.js', read + 'read().then(postMessage)')
  put('garden/service.js', read + `onfetch = e => e.respondWith(fetch(e.request))
    onmessage = e => e.waitUntil(read().then(data => e.source.postMessage(data)))`)
  let page = await visit(t)
  await go(t, 'garden/page.html')
  await answers(page)
  await t.click('.web-h .b', 'Load again')
  await through(page)
  await visit(t)
  await go(t, 'garden/page.html')
  await through(page)
  page.close()
  await t.w.again({ close: true })
  await reopen(t, task)
  page = await t.w.page(x => x.url.endsWith('/garden/page.html'))
  await answers(page)
  page.close()
}

async function website(t) {
  const { task } = await tab(t)
  let page = await visit(t)
  const word = () => page.run('fetch("/from-worker").then(r => r.text(), String)')
  await page.run('navigator.serviceWorker.register("/sw.js").then(() => navigator.serviceWorker.ready).then(() => 1)')
  await page.until('!!navigator.serviceWorker.controller', 'the worker of the website')
  assert.equal(await word(), 'fern')
  await visit(t, '/next')
  assert.equal(await word(), 'fern')
  page.close()
  await t.w.again({ close: true })
  await reopen(t, task)
  page = await t.w.page(x => x.url === t.w.at + '/next')
  await loaded(t, page, '/next')
  assert.equal(await page.run('!!navigator.serviceWorker.controller'), true, 'the worker of before the restart')
  assert.equal(await word(), 'fern')
  page.close()
}

const site = `addEventListener('install', () => skipWaiting())
  addEventListener('activate', e => e.waitUntil(clients.claim()))
  addEventListener('fetch', e => e.respondWith(new URL(e.request.url).pathname === '/from-worker' ? new Response('fern') : fetch(e.request)))`

export default [
  ['Plain, shared and service workers read only the files of their page', workers, { web }],
  ['A website keeps its own service worker', website, { web(url, req, res, body) {
    if (url.pathname !== '/sw.js') return web(url, req, res, body)
    res.writeHead(200, { 'content-type': 'text/javascript' }).end(site)
  } }],
]
