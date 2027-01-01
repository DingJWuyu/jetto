import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { desktop } from '../window/desktop.mjs'
import { crash } from './crash.mjs'
import { assert, fact, hosted, sleep, str } from './lib.mjs'
import { go, loaded, openTab, press, shop, tab, visit, web } from './tab.mjs'
import { signIn, store } from './tab-asks.mjs'
import { chord } from './tab-keys.mjs'
import { sees } from './things.mjs'
import { choice, detach, row, windows } from './windows.mjs'

const ids = t => [...t.w.outside().matchAll(/^Tab loaded in (\d+)\.$/gm)].map(m => Number(m[1]))
const call = (t, { task, project }, what) => t.run(args => window.jetto.call('browser', args), { task, project, what })
const live = pid => { try { process.kill(pid, 0); return true } catch { return false } }
const pageAt = t => t.w.page(x => x.url === t.w.at + '/cart')
const noErrors = t => assert.ok(!existsSync(join(t.data, 'webview/window.log')), 'no error in the window')

async function dismissWarning(t) {
  await t.click('.web-q .b', 'Close')
  await t.until('!document.querySelector(".web-q")', 'the warning closed')
}

async function stillStuck(t) {
  const warning = () => sees(t, 'The page doesn’t react.', '.web-q')
  await dismissWarning(t)
  // The renderer cannot answer a question about its address before the key.
  t.w.control('key ' + str({ url: t.w.at + '/cart', keyCode: 'X', modifiers: [] }))
  await warning()
  await dismissWarning(t)
  const start = t.w.outside().length
  await t.click('[data-tab=changes]')
  await t.wait(() => t.w.outside().slice(start).includes('Browser out of sight.'), 'the stuck page went out of sight')
  await openTab(t)
  await warning()
  await dismissWarning(t)
  await t.click('.web-h .b', 'Load again')
  await warning()
  await dismissWarning(t)
  await go(t, t.w.at + '/next')
  await warning()
}

async function trouble(t, loop) {
  await tab(t)
  const page = await visit(t)
  const pid = await t.wait(() => ids(t)[0], 'the process of the tab')
  const main = Number(t.w.outside().match(/Interface loaded in (\d+)\./)[1])
  assert.ok(pid > 1 && ![t.w.pid, ...t.w.engines(), main].includes(pid))
  await t.say('This draft stays here', { send: false })
  const start = performance.now()
  if (loop) {
    // A made-up event from the site must not hide the loop.
    await page.run(() => document.querySelector('#loop').addEventListener('click', () => {
      dispatchEvent(new Event('beforeprint'))
    }, true))
    // The mouse release that begins the loop cannot answer DevTools.
    void press(page, '#loop').catch(() => {})
    await t.wait(() => t.w.heard.includes('POST /began'), 'the infinite loop began', 6000)
  } else process.kill(pid, 'SIGKILL')
  let slowest = 0, count = 0
  const message = loop ? 'The page doesn’t react.' : 'This page stopped'
  await t.wait(async () => {
    const then = performance.now()
    const result = await t.run('document.querySelector(".web-q,.web-n")?.innerText || ""')
    slowest = Math.max(slowest, performance.now() - then)
    count++
    return result.includes(message)
  }, message, 6000)
  const elapsed = performance.now() - start
  fact(`The ${loop ? 'loop' : 'crash'} showed after ${Math.round(elapsed)} ms. The slowest of ${count} interface replies took ${slowest.toFixed(1)} ms.`)
  assert.ok(slowest <= 50, 'the interface answers within 50 ms')
  assert.ok(elapsed <= 6000, 'the tab explains the problem within six seconds')
  assert.equal(await t.run('document.querySelector(".box textarea").value'), 'This draft stays here')
  await t.shot(loop ? 'A page that does not answer' : 'A page that crashed')
  if (loop) await stillStuck(t)
  await t.click(loop ? '.web-q .b' : '.web-n .b', loop ? 'Start it again' : 'Try again')
  await t.wait(() => !live(pid), 'the old renderer stopped')
  await t.wait(() => ids(t).length === 2, 'the page started again')
  assert.notEqual(ids(t)[1], pid)
  const next = await pageAt(t)
  await loaded(t, next, '/cart')
  await press(next, '#box')
  await next.type('it works')
  assert.equal(await next.run('document.querySelector("#box").value'), 'it works')
  assert.equal(await t.run('document.querySelector(".web-q,.web-n")'), null)
  noErrors(t)
  page.close()
  next.close()
}

async function move(t) {
  const who = await tab(t), { task } = who, page = await visit(t)
  const key = await page.run('window.mark = crypto.randomUUID()')
  await press(page, '#box')
  await page.type('Four pears')
  const same = async where => {
    await openTab(where)
    await loaded(where, page, '/cart')
    await where.until('!!document.querySelector(".web-v") && !document.querySelector(".web-i,.web-n")', 'the live page')
    assert.equal((await call(where, who, { do: 'now' })).url, t.w.at + '/cart')
    assert.deepEqual(await page.run('[window.mark, document.querySelector("#box").value]'), [key, 'Four pears'])
    assert.equal(t.w.heard.filter(s => s === 'GET /cart').length, 1)
    assert.equal(ids(t).length, 1)
    noErrors(t)
  }
  await page.run('void navigator.geolocation.getCurrentPosition(() => {}, () => { window.refused = true })')
  await sees(t, 'know where you are', '.web-q')
  const own = await detach(t, task)
  await assert.rejects(call(t, who, { do: 'now' }))
  await same(own)
  await sees(own, 'know where you are', '.web-q')
  await own.click('.web-q .b', 'No')
  await page.until('window.refused', 'the answer from the new window')
  await press(page, '#box')
  await chord(own, page, 'f', { ctrl: true })
  await own.until('document.activeElement.matches(".web .finder input")', 'Find in the new window')
  await own.key('Escape')
  await own.until('!document.querySelector(".web .finder")', 'the search closed')
  await own.click('.web-h .b', 'More')
  await own.until('document.querySelector(".web-i")?.naturalWidth > 0', 'the same page under the menu')
  await own.key('Escape')
  await own.until('!document.querySelector(".web-m,.web-i")', 'the menu closed')
  await choice(own, 'Back to the main window').catch(e => { if (e.message !== 'The page closed') throw e })
  await t.wait(async () => !(await windows(t, { do: 'list' })).length, 'the chat went back')
  await t.until(`document.querySelector('.nav.task.on')?.dataset.key === ${str(task)}`, 'the main window has the same chat')
  await same(t)
  assert.deepEqual(await own.main.wrong(), [])
  own.main.close()
  await crash(t, 1)
  await t.until('!!document.querySelector(".box textarea,.start textarea")', 'the interface came back')
  if (await t.task() !== task) await t.click(row(task))
  await same(t)
  const before = await t.run('performance.timeOrigin')
  await t.main.send('Page.reload')
  await t.until(`performance.timeOrigin > ${before}`, 'the interface reloaded')
  await t.until('!!document.querySelector(".box textarea,.start textarea")', 'the interface after reload')
  if (await t.task() !== task) await t.click(row(task))
  await same(t)
  page.close()
}

let waiting
async function firstVisit(t, login) {
  const { task } = await tab(t), path = login ? '/members' : '/first'
  await go(t, t.w.at + path)
  if (login) await sees(t, 'Sign in to', '.web-q')
  else await t.wait(() => waiting, 'the server received the first visit')
  const own = await detach(t, task)
  await openTab(own)
  await own.until(`document.querySelector('.web-a[aria-busy=true] input')?.value === ${str(t.w.at.slice(7) + path)}`, 'the pending address in the new window')
  if (login) {
    await sees(own, 'Sign in to', '.web-q')
    await signIn(own, 'pears')
  } else waiting.writeHead(200, { 'content-type': 'text/html' }).end(shop)
  const page = await t.w.page(x => x.url === t.w.at + path)
  await loaded(own, page, path)
  await t.wait(() => t.w.outside().slice(t.w.outside().lastIndexOf('Browser out of sight.')).includes('Browser bounds '), 'the view in the new window')
  assert.equal(t.w.heard.filter(s => s === 'GET ' + path).length, login ? 2 : 1)
  assert.equal(await page.run('document.querySelector("h1").innerText'), login ? 'Members only' : 'Your cart')
  await own.until('!document.querySelector(".web-q,.web-i,.web-n")', 'the first page came into view')
  noErrors(t)
  page.close()
  own.main.close()
}

function site(url, req, res, body) {
  if (url.pathname === '/compile') return
  if (url.pathname === '/members') return store(url, req, res, body)
  if (url.pathname === '/began' || url.pathname === '/tick') { res.writeHead(204).end(); return }
  return web(url, req, res, body) + '<a id="compile" href="/compile">Build</a><button id="loop" onclick="navigator.sendBeacon(\'/began\'); for (;;) {}">Keep going</button>'
}

async function slowVisit(t, login) {
  await tab(t)
  const page = await visit(t)
  await press(page, '#box')
  await page.type('Four pears')
  await page.run(() => {
    window.ticks = 0
    setInterval(() => { window.ticks++; navigator.sendBeacon('/tick') }, 1000)
  })
  if (login) {
    await go(t, t.w.at + '/members')
    await sees(t, 'Sign in to', '.web-q')
    await t.click('.web-login input[aria-label="Name"]')
    await t.main.type('buyer')
  } else {
    await press(page, '#compile')
    await t.wait(() => t.w.heard.includes('GET /compile'), 'the server received the click')
  }
  await t.until('document.querySelector(".web-a[aria-busy=true]")', 'the next document is pending')
  // Count in the old document, past the five seconds allowed for an answer from the renderer.
  const ticks = () => t.w.heard.filter(s => s === 'POST /tick').length
  const before = ticks()
  await t.wait(() => ticks() >= before + 7, 'the old document kept running during the visit')
  assert.ok(await t.run('!!document.querySelector(".web-a[aria-busy=true]")'))
  assert.doesNotMatch(await t.run('document.querySelector(".web-qs").innerText'), /doesn’t react/)
  if (login) assert.equal(await t.run('document.querySelector(".web-login input").value'), 'buyer')
  await t.click('.web-h .b', 'Stop loading')
  await loaded(t, page, '/cart')
  assert.ok(await page.run('window.ticks') >= before + 7)
  assert.equal(await page.run('document.querySelector("#box").value'), 'Four pears')
  page.close()
}

async function loopDuringVisit(t) {
  await tab(t)
  const page = await visit(t)
  // DevTools can hold back the script that finds the button while navigation is pending.
  const at = await page.run(() => {
    const r = document.querySelector('#loop').getBoundingClientRect()
    return [r.x + r.width / 2, r.y + r.height / 2]
  })
  await press(page, '#compile')
  await t.wait(() => t.w.heard.includes('GET /compile'), 'the next visit began')
  void page.mouse(...at).catch(() => {})
  await t.wait(() => t.w.heard.includes('POST /began'), 'the old document began to loop')
  await sees(t, 'The page doesn’t react.', '.web-q')
  assert.ok(await t.run('!!document.querySelector(".web-a[aria-busy=true]")'))
  await t.click('.web-q .b', 'Start it again')
  await t.wait(() => ids(t).length === 2, 'the old address opened again')
  page.close()
}

async function printing(t, key, from = 'window') {
  await tab(t)
  const page = await visit(t)
  await press(page, '#box')
  await page.type('Four pears')
  await page.run(`for (const event of ['beforeprint', 'afterprint']) {
    ${from}.addEventListener(event, e => { if (e.isTrusted) navigator.sendBeacon('/' + event) })
  }`)
  // GTK can put the dialog in a desktop portal with its own process.
  const dialog = () => {
    try { return desktop('xdotool', 'search', '--onlyvisible', '--name', 'Print').split('\n')[0] }
    catch { return null }
  }
  if (key) await chord(t, page, 'p', { ctrl: true })
  else void press(page, '#print').catch(() => {})
  const id = await t.wait(dialog, 'the system print dialog')
  try {
    await t.wait(() => t.w.heard.includes('POST /beforeprint'), 'the site heard beforeprint')
    await sleep(6000) // Keep the dialog open past the five seconds allowed for a page to answer.
    assert.equal(dialog(), id)
    assert.doesNotMatch(await t.run('document.querySelector(".web-qs").innerText'), /doesn’t react/)
  } finally {
    desktop('xdotool', 'windowfocus', id)
    desktop('xdotool', 'key', 'Escape')
  }
  await t.wait(() => t.w.heard.includes('POST /afterprint'), 'the site heard afterprint on cancellation')
  assert.equal(await page.run('document.querySelector("#box").value'), 'Four pears')
  page.close()
}

export default [
  ...(hosted && process.platform === 'linux' && process.env.DISPLAY ? [
    ['The print dialog from Ctrl P leaves the page alone', t => printing(t, true), { web, env: { JETTO_POS: undefined } }],
    ['The print dialog from a website leaves the page alone', t => printing(t, false), {
      web: () => shop + '<button id="print" onclick="window.print()">Print</button>', env: { JETTO_POS: undefined },
    }],
    ['The print dialog from a frame in a website leaves the page alone', t => printing(t, false, 'frames[0]'), {
      web: () => shop + '<iframe srcdoc="A bill"></iframe><button id="print" onclick="frames[0].print()">Print</button>', env: { JETTO_POS: undefined },
    }],
  ] : []),
  ['The old page keeps working while a clicked link waits for the server', t => slowVisit(t, false), { web: site }],
  ['The old page keeps working while the user signs in', t => slowVisit(t, true), { web: site }],
  ['The old page can still get stuck while the next visit waits', loopDuringVisit, { web: site }],
  ['A crashed tab leaves the interface and the draft alone', t => trouble(t, false), { web: site }],
  ['A looping tab can be started again from the working interface', t => trouble(t, true), { web: site }],
  ['A first visit goes to another window while the server waits', t => firstVisit(t, false), { web(url, req, res, body) {
    if (url.pathname === '/first') { waiting = res; return }
    return web(url, req, res, body)
  } }],
  ['A first visit goes to another window while the site asks for a name', t => firstVisit(t, true), { web: store }],
  ['A live page goes with its chat and survives a crash of the interface', move, { web }],
]
