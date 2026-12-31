// A page of project files with every kind of worker, one of which answers for the page, and a website with its own.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { assert, str } from './lib.mjs'
import { reopen } from './tab-rest.mjs'
import { go, loaded, openTab, tab, visit, web } from './tab.mjs'
import { sees, still } from './things.mjs'

const read = `const read = () => Promise.all(['count.json', '../outside.json', 'credentials.json', 'http://other.files.localhost/count.json'].map(async name => {
  try { const r = await fetch(name); return r.ok ? await r.text() : r.status } catch { return 'failed' }
}));`
const expected = ['37', 404, 404, 'failed']

const title = (page, text) => page.until(`document.querySelector('h1')?.innerText === '${text}' && !window.heard`, 'the project page ' + text)

async function answers(page) {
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

async function workers(t) {
  const { top, task, project } = await tab(t)
  const put = (name, text) => writeFileSync(join(top, name), text)
  mkdirSync(join(top, 'garden'))
  put('garden/page.html', '<h1>Garden</h1>')
  put('garden/count.json', '37')
  put('outside.json', '19')
  put('garden/credentials.json', '1234')
  put('garden/shared.js', read + 'onconnect = e => read().then(data => e.ports[0].postMessage(data))')
  put('garden/plain.js', read + 'read().then(postMessage)')
  put('garden/service.js', read + `onfetch = e => e.respondWith(caches.open('garden').then(async all => {
      const old = await all.match(e.request)
      if (old) return old
      const answer = await fetch(e.request)
      if (answer.ok) await all.put(e.request, answer.clone())
      return answer
    }))
    onmessage = e => e.waitUntil(read().then(data => e.source.postMessage(data)))`)
  let page = await visit(t)
  await go(t, 'garden/page.html')
  await title(page, 'Garden')
  await answers(page)
  // The page keeps its service worker until the user loads it again.
  await page.run('setTimeout(() => location.reload())')
  await title(page, 'Garden')
  assert.equal(await page.run('!!navigator.serviceWorker.controller'), true)
  assert.equal(await page.run('fetch("count.json").then(r => r.text())'), '37')
  const ways = {
    'Load again': () => t.click('.web-h .b', 'Load again'),
    'the address': async () => {
      // The same text put in at once would be no change.
      await t.click('.web-a input')
      await t.run('document.querySelector(".web-a input").select()')
      for (const part of ['garden/', 'page.html']) await t.main.type(part)
      await t.key('Enter')
    },
    'a website in between': async () => { await visit(t); await t.click('.web-h .b', 'Back') },
    // The page has the keys from here on.
    F5: async () => t.w.control('key ' + str({ url: await page.run('location.href'), keyCode: 'F5', modifiers: [] })),
  }
  for (const [name, load] of Object.entries(ways)) {
    put('garden/page.html', `<h1>${name}</h1>`)
    await load()
    await title(page, name)
    await answers(page)
  }
  page.close()
  await t.w.again({ close: true })
  await reopen(t, task)
  page = await t.w.page(x => x.url.endsWith('/garden/page.html'))
  await title(page, 'F5')
  await answers(page)
  page.close()
  // The first visit has to forget its worker before it can load. The second one still counts.
  const call = what => t.run(args => window.jetto.call('browser', args), { task, project, what })
  await Promise.all([call({ do: 'open', path: 'garden/page.html' }), call({ do: 'open', url: t.w.at + '/next' })])
  await t.wait(async () => (await call({ do: 'now' })).loading === false, 'the end of both visits')
  assert.equal((await call({ do: 'now' })).url, t.w.at + '/next')
}

async function website(t) {
  const { task, project } = await tab(t)
  let page = await visit(t)
  const word = (p = page) => p.run('Promise.race([fetch("/from-worker").then(r => r.text(), String), new Promise(done => setTimeout(done, 5000, "no answer"))])')
  await page.run('navigator.serviceWorker.register("/sw.js").then(() => navigator.serviceWorker.ready).then(() => 1)')
  await page.until('!!navigator.serviceWorker.controller', 'the worker of the website')
  assert.equal(await word(), 'fern')
  await visit(t, '/next')
  assert.equal(await word(), 'fern')
  // The worker of a website also belongs to the tabs of other chats, and starts again when one of them needs it.
  await t.click('aside[aria-label=Tasks] .nav', 'New task')
  await t.say('say: Ready.')
  await sees(t, 'Ready.', '[data-chat] .md p')
  await still(t)
  assert.equal((await openTab(t)).project, project)
  const other = await visit(t, '/shelf')
  assert.equal(await word(other), 'fern')
  await other.send('ServiceWorker.enable')
  await other.send('ServiceWorker.stopAllWorkers')
  assert.deepEqual([await word(other), await word()], ['fern', 'fern'], 'the answers after the worker stopped')
  other.close()
  await t.click(`.nav.task[data-key="${task}"]`)
  await t.until(`document.querySelector('.web-a input')?.value.endsWith('/next')`, 'the first chat')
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
