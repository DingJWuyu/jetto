// These are pictures of the interface. tab-place also checks the native view on the runner's desktop.
import { assert } from './lib.mjs'
import { drawn } from './things.mjs'
import { loaded, openTab, shop, tab, visit, web } from './tab.mjs'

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

let hold = false, waiting
export default [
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
      return page
    }
    let page = await visit(t)
    await page.run('window.visit = 17; scrollTo(0, 510)')
    await page.until('scrollY === 510', 'the cart scrolled')
    await t.click('[data-tab=changes]')
    await page.until('innerWidth === 1280 && innerHeight === 800', 'the page keeps drawing at its own size')
    assert.match(await call('picture'), /^data:image\/jpeg;base64,/)
    await openTab(t)
    await page.until('innerWidth !== 1280', 'the page is back in its panel')
    assert.equal(await page.run('window.visit'), 17)
    await t.click('[data-tab=changes]')
    page.close()
    await rest(510)
    await openTab(t)
    page = await there(510)
    assert.equal(await page.run('typeof window.visit'), 'undefined')
    await page.run('scrollTo(0, 730)')
    await page.until('scrollY === 730', 'a different scroll position')
    await t.main.send('Emulation.setFocusEmulationEnabled', { enabled: false })
    await t.run('window.jetto.call("window", { do: "close" })')
    await t.until('document.hidden', 'the hidden window')
    await page.until('innerWidth === 1280 && innerHeight === 800', 'the page in the never shown window')
    assert.match(await call('picture'), /^data:image\/jpeg;base64,/)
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
    waiting.writeHead(200, { 'content-type': 'text/html' }).end(shop)
    page = await there(730)
    await t.until('!document.querySelector(".web-i")', 'the live page replaces the picture')
    page.close()
  }, { env: { JETTO_BROWSER_REST: '3000' }, web(url, req, res, body) {
    if (hold && url.pathname === '/cart') { waiting = res; return }
    return web(url, req, res, body)
  } }],
]
