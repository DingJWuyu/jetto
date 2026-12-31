// These are pictures of the interface. tab-place also checks the native view on the runner's desktop.
import { assert, hosted } from './lib.mjs'
import { drawn } from './things.mjs'
import { go, loaded, openTab, shop, tab, visit, web } from './tab.mjs'

const shade = [28, 107, 120]
const bounds = t => t.w.outside().split('\n').filter(line => line.startsWith('Browser bounds '))
const saved = 'document.querySelector(".web-i")?.naturalWidth > 0'

export async function cover(t, page) {
  const before = bounds(t).at(-1), start = t.w.outside().length
  await t.click('.web-h .b', 'More')
  await t.until(saved, 'a picture under the menu')
  await t.wait(() => t.w.outside().slice(start).includes('Browser aside.'), 'the native page steps aside')
  await page.run('document.body.style.background = "#7647a3"')
  await drawn(t, '.web-i', [shade], 'the page as it was when the menu opened', 0.1)
  return async () => {
    const count = bounds(t).length
    await t.key('Escape')
    await t.until('!document.querySelector(".web-i,.web-m")', 'the picture and menu are gone')
    await t.wait(() => bounds(t).length > count && bounds(t).at(-1) === before, 'the view in its old place')
  }
}

export async function reopen(t, task) {
  const selector = '.nav.task[data-key="' + task + '"]'
  await t.until('document.querySelector(".chat, .start textarea")', 'the chat or the start page')
  if (!await t.run('!!document.querySelector(".chat")')) {
    if (!await t.run('!!document.querySelector("aside.side")')) await t.key('b', { ctrl: true })
    await t.click(selector)
  }
  await t.until('document.querySelector(".chat")', 'the same task after a restart')
  await openTab(t)
}

// A wide cart fits in one row. Widening the hidden page would discard its scroll position.
const cart = shop + `<style>@media(min-width:1000px){body{height:auto;background:#7647a3}}</style>
  <script>window.firstSize = [innerWidth, innerHeight]</script>`

let signIn = 0, redirect, stopped, empty
function cancelled(url, req, res, body) {
  if (url.pathname === '/cart' && ++signIn === 2) { redirect = res; return }
  if (url.pathname === '/stop' && !stopped) { stopped = res; return }
  if (url.pathname === '/empty' && !empty) { empty = true; res.writeHead(204).end(); return }
  return web(url, req, res, body)
}

async function retry(t) {
  const { task, project } = await tab(t)
  const call = name => t.run(args => window.jetto.call('browser', args), { task, project, what: { do: name } })
  async function again(path) {
    await t.wait(async () => (await call('now'))?.loading === false, 'the request ended for ' + path)
    await t.until(`!document.querySelector('.web-i, [aria-label="Stop loading"], .web-a[aria-busy=true]')`, 'the picture and Stop are gone for ' + path)
    await t.click('.web-a input')
    assert.equal(await t.run('document.activeElement.value'), t.w.at.slice(7) + path)
    await t.click('.web-h .b', 'Load again')
    const page = await t.w.page(x => x.url === t.w.at + path)
    await loaded(t, page, path)
    page.close()
    await call('close')
    await t.wait(async () => await t.w.pages() === 1, 'a fresh tab for the next request')
  }

  const cart = await visit(t)
  cart.close()
  await t.click('[data-tab=changes]')
  await t.wait(async () => await call('now') === null, 'the cart rested')
  await openTab(t)
  await t.wait(() => redirect, 'the returning cart')
  await t.until(saved, 'the picture during the pending request')
  redirect.writeHead(302, { location: 'https://example.invalid/sign-in' }).end()
  await t.click('.web-q .b', 'Close')
  await again('/cart')
  assert.doesNotMatch(t.w.outside(), /^url /m)

  await go(t, t.w.at + '/stop')
  await t.wait(() => stopped, 'the server received the first request')
  await t.click('.web-a input')
  assert.ok(await t.run('document.activeElement.matches(".web-a[aria-busy=true] input")'))
  await t.click('.web-h .b', 'Stop loading')
  await again('/stop')
  await go(t, t.w.at + '/empty')
  await t.wait(() => empty, 'the server sent no content')
  await again('/empty')
  // Stop comes while the new page still gets ready to load anything.
  const asked = () => t.w.heard.filter(line => line === 'GET /next').length
  const before = asked()
  await t.run(() => new MutationObserver((_, all) => {
    const stop = document.querySelector('[aria-label="Stop loading"]')
    if (stop) { all.disconnect(); stop.click(); window.stopped = true }
  }).observe(document.body, { childList: true, subtree: true, attributes: true }))
  await go(t, t.w.at + '/next')
  await t.until(`window.stopped && !document.querySelector('[aria-label="Stop loading"], .web-a[aria-busy=true]')`, 'the cancelled visit')
  assert.equal(asked(), before, 'visits to /next before Load again')
  await again('/next')
}

async function dialogs(t) {
  await tab(t)
  const page = await visit(t)
  await t.click('aside[aria-label=Tasks] .nav', 'New task')
  await t.until('document.querySelector(".start textarea")', 'the new task')
  await t.wait(() => t.w.outside().includes('Browser out of sight.'), 'the old page in the hidden window')
  await page.run(() => {
    setTimeout(() => {
      alert('Your cart has changed.')
      fetch(confirm('Place the order?') ? '/yes' : '/no')
    })
  })
  await t.wait(() => t.w.heard.includes('GET /no'), 'the hidden page continues after alert and gets no for confirm', 5000)
  assert.ok(!t.w.heard.includes('GET /yes'))
  await t.say('a fresh message', { send: false })
  assert.equal(await t.run('document.querySelector(".start textarea").value'), 'a fresh message')
  page.close()
}

let hold = false, waiting, slow = false
export default [
  ...(hosted ? [['A hidden page cannot put a dialog over the next chat', dialogs, { web }]] : []),
  ['A first request can be retried after a redirect, Stop or HTTP 204', retry,
    { env: { JETTO_BROWSER_REST: '1500' }, web: cancelled }],
  ['A menu covers a picture until the same page comes back', async t => {
    await tab(t)
    const page = await visit(t)
    await page.until('innerWidth > 200 && innerHeight > 100', 'a visible page')
    const back = await cover(t, page)
    await t.shot('The page under the menu')
    await back()
    assert.equal(await page.run('getComputedStyle(document.body).backgroundColor'), 'rgb(118, 71, 163)')
    page.close()
  }, { web }],
  ['A page rests out of sight and comes back after a restart', async t => {
    const { task, project } = await tab(t)
    const call = name => t.run(args => window.jetto.call('browser', args), { task, project, what: { do: name } })
    const rest = async y => {
      await t.wait(async () => (await call('now')) === null, 'the view is given back')
      const last = await call('last')
      assert.equal(last?.url, t.w.at + '/cart')
      assert.deepEqual(last.scroll, [0, y])
      assert.match(last.picture, /^data:image\/jpeg;base64,.{1000}/)
    }
    const there = async y => {
      const page = await t.w.page(x => x.url === t.w.at + '/cart')
      await loaded(t, page, '/cart')
      await page.until('scrollY === ' + y, 'the saved scroll position')
      await t.until('!document.querySelector(".web-i")', 'the page in its place')
      assert.deepEqual(await page.run('firstSize'), await page.run('[innerWidth, innerHeight]'), 'the initial layout of the restored page')
      return page
    }
    let page = await visit(t)
    await page.until('innerWidth > 200 && innerWidth < 1000', 'the narrow cart')
    let size = await page.run('[innerWidth, innerHeight]')
    assert.deepEqual(await page.run('firstSize'), size, 'the first layout of the cart')
    const away = async (action, y) => {
      const start = t.w.outside().length
      await action()
      await t.wait(() => t.w.outside().slice(start).includes('Browser out of sight.'), 'the cart in the hidden window')
      assert.match(await call('picture'), /^data:image\/jpeg;base64,/)
      assert.deepEqual(await page.run('[innerWidth, innerHeight, scrollY]'), [...size, y])
    }
    await page.run('window.visit = 17; scrollTo(0, 510)')
    await page.until('scrollY === 510', 'the cart scrolled')
    await away(() => t.click('[data-tab=changes]'), 510)
    const count = bounds(t).length
    await openTab(t)
    await t.wait(() => bounds(t).length > count, 'the cart returned to the panel')
    await t.until('!document.querySelector(".web-i")', 'the live cart')
    assert.deepEqual(await page.run('[window.visit, scrollY]'), [17, 510])
    await t.click('[data-tab=changes]')
    page.close()
    await rest(510)
    await openTab(t)
    page = await there(510)
    assert.equal(await page.run('typeof window.visit'), 'undefined')
    await page.run('scrollTo(0, 730)')
    await page.until('scrollY === 730', 'a different scroll position')
    await t.main.send('Emulation.setFocusEmulationEnabled', { enabled: false })
    await away(() => t.run('window.jetto.call("window", { do: "close" })'), 730)
    await t.until('document.hidden', 'the hidden window')
    page.close()
    await rest(730)
    assert.equal(t.w.tryStart(), 0)
    await t.until('!document.hidden', 'the window shown again')
    page = await there(730)
    page.close()
    hold = true
    await t.w.again({ close: true })
    await reopen(t, task)
    await t.wait(() => waiting, 'the new request for this address')
    await t.until(saved, 'the last picture while the page is still loading')
    await drawn(t, '.web-i', [shade], 'the saved page after a restart', 0.7)
    await t.shot('Last picture while loading')
    waiting.writeHead(200, { 'content-type': 'text/html' }).end(cart)
    page = await there(730)
    // The window of a small screen can come back in another size.
    size = await page.run('[innerWidth, innerHeight]')
    hold = false
    slow = true
    await away(() => t.click('[data-tab=changes]'), 730)
    page.close()
    await rest(730)
    await openTab(t)
    page = await t.w.page(x => x.url === t.w.at + '/cart')
    await t.until('!document.querySelector(".web-i")', 'the page before its last picture came')
    assert.equal(await t.run('!!document.querySelector(".web-a[aria-busy=true]")'), true)
    await page.until('scrollY === 730', 'the scroll position of a page that still loads')
    await page.run('scrollTo(0, 340)')
    await page.until('scrollY === 340', 'a new place in a page that still loads')
    await t.click('[data-tab=changes]')
    page.close()
    await rest(340)
  }, { env: { JETTO_BROWSER_REST: '3000' }, web(url, req, res, body) {
    if (url.pathname === '/cart') {
      if (hold) { waiting = res; return }
      return cart + (slow ? '<img src="/slow">' : '')
    }
    if (url.pathname === '/slow') return
    return web(url, req, res, body)
  } }],
]
