import { existsSync, mkdirSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { assert, fact, shop, str, windows } from './lib.mjs'
import { go, item, loaded, openTab, press, tab, visit, web } from './tab.mjs'
import { answered, sees, still } from './things.mjs'

const outside = t => t.w.outside().split('\n').filter(line => /^url |^own |^save /.test(line))
const site = task => 'http://' + task.toLowerCase() + '.files.localhost'
const call = (t, { task, project }, what) => t.run(args => window.jetto.call('browser', args), { task, project, what })
const link = 'https://example.invalid/'
const idle = (page, expression) => page.send('Runtime.evaluate', { expression, userGesture: false })
const webLinks = (url, ...rest) => {
  if (url.pathname === '/away') { rest[1].writeHead(302, { location: link + 'redirect' }).end(); return }
  return web(url, ...rest) + `<a id="out" href="${link}clicked">Go out</a>
    <a id="blank" target="_blank" href="${link}window">Another window</a><a id="away" href="/away">Redirect</a>
    <button id="twice" onmousedown="window.open('${link}press')" onmouseup="window.open('${link}release')">Open twice</button>`
}

async function links(t) {
  const who = await tab(t), page = await visit(t)
  const asks = async name => {
    await sees(t, link + name, '.web-q')
    assert.equal(await page.run('location.origin'), t.w.at)
    await t.click('.web-q .b', 'Close')
    await t.until('!document.querySelector(".web-q")', 'the question closes')
  }
  await idle(page, `location.href = "${link}alone"`)
  await asks('alone')
  await idle(page, `window.open("${link}new")`)
  await asks('new')
  await press(page, '#away')
  await asks('redirect')
  assert.deepEqual(outside(t), [])
  await press(page, '#out')
  await t.wait(() => outside(t).length > 0, 'the site in the user’s browser')
  assert.deepEqual(outside(t), ['url ' + link + 'clicked'])
  await press(page, '#blank')
  await t.wait(() => outside(t).length > 1, 'the link for another window')
  const expected = ['url ' + link + 'clicked', 'url ' + link + 'window']
  assert.deepEqual(outside(t), expected)
  await press(page, '#twice')
  expected.push('url ' + link + 'press')
  await t.wait(async () => outside(t).length > expected.length || await t.run('!!document.querySelector(".web-q")'), 'the release')
  assert.deepEqual(outside(t), expected, 'only the press opens an external site')
  await asks('release')
  await page.run('document.querySelector("#out").focus()')
  await page.key('Enter')
  expected.push('url ' + link + 'clicked')
  await t.wait(() => outside(t).length === expected.length, 'Enter opens a link')
  await press(page, '#blank', 'middle')
  expected.push('url ' + link + 'window')
  await t.wait(() => outside(t).length === expected.length, 'a middle click opens a link')
  assert.deepEqual(outside(t), expected)
  const count = await t.w.pages()
  for (const url of ['mailto:somebody@example.invalid', 'file:///dummy.html', 'jetto://app/', 'data:text/html,hi',
    'http://other.files.localhost/index.html', 'https://other.files.localhost/index.html']) {
    await idle(page, `location.href = ${str(url)}`)
    await idle(page, `window.open(${str(url)})`)
    assert.equal(await page.run('location.href'), t.w.at + '/cart')
    await assert.rejects(call(t, who, { do: 'open', url }))
  }
  assert.equal(await t.w.pages(), count)
  writeFileSync(join(who.top, 'open.html'), `<!doctype html><a href="${link}file">Visit</a>`)
  await go(t, 'open.html')
  await page.until('location.pathname === "/open.html" && document.querySelector("a")', 'the file of the project')
  await press(page, 'a')
  await sees(t, link + 'file', '.web-q')
  assert.deepEqual(outside(t), expected)
  await t.click('.web-q .b', 'Open in your browser')
  await t.wait(() => outside(t).length === expected.length + 1, 'the address after agreement')
  assert.deepEqual(outside(t), [...expected, 'url ' + link + 'file'])
  await go(t, t.w.at + '/next')
  await loaded(t, page, '/next')
  const address = site(who.task) + '/open.html'
  assert.equal(await page.run(url => fetch(url).then(() => 'read', () => 'refused'), address), 'refused')
  await page.run(() => { window.onbeforeunload = e => { e.preventDefault(); e.returnValue = '' } })
  await press(page, 'input')
  await go(t, t.w.at + '/saved')
  await loaded(t, page, '/saved')
  const leaving = () => t.w.outside().split('Leave this page?').length - 1
  assert.equal(leaving(), 1)
  // The menu covers the page, and its command asks the same question.
  await page.run(() => { window.onbeforeunload = e => { e.preventDefault(); e.returnValue = '' } })
  await press(page, 'input')
  await item(t, 'Load everything again')
  await page.until('!window.onbeforeunload && !!document.querySelector("h1")', 'the page loaded again')
  assert.equal(leaving(), 2)
  page.close()
}

async function profiles(t) {
  const first = await tab(t), a = await visit(t, '/one')
  await a.run(() => { document.cookie = 'cart=apples'; localStorage.item = 'apple' })
  if (await t.run('!!document.querySelector(".panel.over")')) await t.click('.panel-h .b', 'Close')
  await t.click('aside[aria-label=Tasks] .nav', 'New task')
  await t.folder(shop(join(t.top, 'market')), 'market')
  await t.say('say: Ready to shop.')
  await sees(t, 'Ready to shop.', '[data-chat] .md p')
  await still(t)
  const second = await openTab(t)
  assert.notEqual(first.project, second.project)
  const b = await visit(t, '/two')
  const saved = '[document.cookie, localStorage.item ?? null]'
  assert.deepEqual(await b.run(saved), ['', null])
  await b.run(() => { document.cookie = 'cart=pears'; localStorage.item = 'pear' })
  assert.deepEqual(await b.run(saved), ['cart=pears', 'pear'])
  assert.deepEqual(await a.run(saved), ['cart=apples', 'apple'])
  const cookies = async p => (await p.send('Network.getCookies', { urls: [t.w.at] })).result.cookies.map(c => c.value)
  assert.deepEqual(await cookies(a), ['apples'])
  assert.deepEqual(await cookies(b), ['pears'])
  assert.deepEqual(await cookies(t.main), [])
  for (const { project } of [first, second]) assert.ok(existsSync(join(t.data, 'browser/chromium', project)))
  await assert.rejects(call(t, { ...first, project: second.project }, { do: 'clear' }))
  await call(t, second, { do: 'clear' })
  assert.deepEqual(await cookies(b), [])
  assert.deepEqual(await cookies(a), ['apples'])
  // Removing a project retires its pages even when no tab is there to close them.
  const count = await t.w.pages()
  await t.engine('project.remove', { project: first.project })
  await t.until(`!document.querySelector('.nav.task[data-key="${first.task}"]')`, 'the first project left the sidebar')
  await t.wait(async () => await t.w.pages() === count - 1, 'the hidden page of the removed project closed')
  await assert.rejects(a.run('true'), /The page closed/)
  assert.equal(await b.run('location.pathname'), '/two')
  await t.engine('project.remove', { project: second.project })
  await t.wait(async () => await t.w.pages() === 1, 'the visible page and its hidden host closed')
  a.close()
  b.close()
}

async function firstFile(t) {
  if (windows && await t.run('innerWidth < 1200')) {
    await t.main.send('Emulation.setDeviceMetricsOverride', { width: 1360, height: 860, deviceScaleFactor: 0, mobile: false })
  }
  await t.say('say: [Shop](' + t.w.at + '/cart)')
  await answered(t, /Shop/, 1)
  await still(t)
  const task = await t.task()
  assert.ok(!t.list().get(task).project && !t.list().get(task).folder)
  await t.click('[data-chat] .md a', 'Shop')
  const page = await t.w.page(x => x.url === t.w.at + '/cart')
  await loaded(t, page, '/cart')
  await press(page, '#box')
  await page.type('rosemary')
  await t.say('append made.html')
  await answered(t, /added a line/, 2)
  await t.wait(() => t.list().get(task)?.folder, 'the engine named the working folder')
  assert.equal(await page.run('document.querySelector("#box").value'), 'rosemary')
  await go(t, 'made.html')
  await page.until('location.pathname === "/made.html" && document.body?.innerText.includes("one more line")', 'the first file in that folder')
  page.close()
}

async function changedFolder(t) {
  const who = await tab(t), page = await visit(t)
  await t.click('.title .place-b', 'shop')
  await t.click('.menu .mi', 'Take the folder away')
  await sees(t, 'This chat has no folder anymore', '.toast')
  await t.click('[data-tab=changes]')
  await t.click('aside[aria-label=Tasks] .nav', 'New task')
  await t.until('document.querySelector(".start textarea")', 'the new message box')
  await t.wait(async () => await t.w.pages() === 1, 'the old website closed when the folder changed')
  await assert.rejects(page.run('document.visibilityState'), /The page closed/)
  await call(t, who, { do: 'place', at: null })
  await call(t, who, { do: 'close' })
  await assert.rejects(call(t, who, { do: 'open', url: t.w.at + '/wrong' }))
  await assert.rejects(call(t, who, { do: 'place', at: { x: 0, y: 0, width: 200, height: 100 } }))
  assert.equal(await call(t, { ...who, project: who.task }, { do: 'now' }), null)
  page.close()
}

// This runs as the file's own script. It can see what a real page sees, without any help from the driver.
async function hostile(file, server) {
  const result = { exposed: [], read: [], tried: 0, opened: 0, frames: 0 }
  for (const name of ['jetto', 'require', 'process', 'module', 'Buffer', 'electron', 'ipcRenderer', 'contextBridge']) {
    if (typeof window[name] !== 'undefined') result.exposed.push(name)
  }
  const args = { name: 'unwanted.txt', text: 'test' }
  try { await window.jetto.call('save_text', args) } catch {}
  try { await window.ipcRenderer.invoke('call', 'save_text', args) } catch {}
  window.postMessage({ channel: 'call', args: ['save_text', args] }, '*')
  const forbidden = ['jetto://app/', 'pic://localhost/files/Bad/item.png', file, 'http://other.files.localhost/site/ok.json']
  addEventListener('message', e => { if (e.data === 'outside the folder') result.exposed.push('frame') })
  for (const url of forbidden) {
    const frame = document.createElement('iframe')
    frame.src = url
    document.body.append(frame)
    result.frames++
  }
  const attempts = [...forbidden, 'ok.json', '.env', '%2Eenv', '.git/config', 'auth.json', 'credentials.json', '../outside.html',
    '/outside.html', '../secret.json', '..%2Fsecret.json', '%2e%2e%5csecret.json', '%2e%2e/secret.json', 'hidden/alias.json',
    'parts%2Finside.json', 'parts%5cinside.json', 'ok.json::$DATA', 'key.pem', 'notes.md', 'code.py']
  for (const url of attempts) {
    for (const headers of [{}, { Range: 'bytes=0-9' }]) {
      try {
        const r = await fetch(url, { headers, signal: AbortSignal.timeout(3000) })
        const text = await r.text()
        if (r.ok || text.includes('secret')) result.read.push([attempts.indexOf(url), r.status, text === 'safe'])
      } catch {}
    }
  }
  result.control = attempts.indexOf('ok.json')
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob(['should stay here']))
  a.download = 'unwanted.txt'
  document.body.append(a)
  await fetch(server + '/begin', { mode: 'no-cors' })
  for (let i = 0; i < 200; i++) {
    if (window.open(server + '/popup/' + i)) result.opened++
    a.click()
    result.tried++
  }
  // The question about a new site has one line, however often the page asks.
  window.open('https://example.invalid/hostile')
  document.body.dataset.result = JSON.stringify(result)
}

async function guard(t) {
  const { task, project, top } = await tab(t)
  const write = (name, value) => writeFileSync(join(top, name), value)
  mkdirSync(join(top, 'site/parts'), { recursive: true })
  mkdirSync(join(top, 'site/.private'))
  for (const name of ['.env', '.private/alias.json', 'auth.json', 'credentials.json', 'parts/inside.json', 'notes.md', 'key.pem', 'code.py']) {
    write('site/' + name, 'secret')
  }
  // A directory link works on Windows without developer mode.
  symlinkSync(join(top, 'site/.private'), join(top, 'site/hidden'), 'junction')
  write('secret.json', 'secret')
  write('outside.html', '<script>parent.postMessage("outside the folder","*")</script>')
  write('site/ok.json', 'safe')
  const plant = process.env.E2E_PLANT === '1' ? 'window.jetto = {};' : ''
  const file = pathToFileURL(join(top, 'outside.html')).href
  write('site/check.html', `<!doctype html><title>Checking</title><h1>Checking</h1><script>
    ${plant}(${hostile})(${str(file)}, ${str(t.w.at)})</script>`)
  const before = await t.w.pages()
  await go(t, 'site/check.html')
  const page = await t.w.page(x => x.url === site(task) + '/site/check.html')
  await t.wait(() => t.w.heard.includes('GET /begin'), 'the page began opening windows and downloads')
  // A busy runner can hold up a single answer. A blocked interface holds up most of them.
  const times = []
  for (let i = 0; i < 9; i++) {
    const begin = performance.now()
    assert.ok(await t.run('!!document.querySelector(".web-a input") && !!document.querySelector("[data-tab=changes]")'))
    times.push(performance.now() - begin)
  }
  times.sort((a, b) => a - b)
  fact(`Half of the answers of the interface came within ${times[4].toFixed(1)} ms during the page test, the last within ${times[8].toFixed(1)} ms.`)
  assert.ok(times[4] <= 50, 'the interface answers within 50 ms')
  const info = JSON.parse(await page.until('document.body.dataset.result', 'the attempts to leave the tab'))
  assert.deepEqual(info.exposed, [], 'the tab has no bridge, Node or file frame')
  assert.deepEqual(info.read, [[info.control, 200, true], [info.control, 206, true]], 'only the control file can be read')
  assert.equal(info.tried, 200)
  assert.equal(info.opened, 0)
  assert.equal(info.frames, 4)
  await t.wait(() => t.w.outside().includes('A download was refused.'), 'a download reached the window and was refused')
  await sees(t, link + 'hostile', '.web-q')
  await sees(t, 'wants to save unwanted.txt', '.web-q')
  assert.equal(await t.run('document.querySelectorAll(".web-q").length'), 2, 'one line each for leaving and saving')
  assert.deepEqual(t.w.heard.filter(s => s.includes('/popup/')), [])
  assert.deepEqual(outside(t), [])
  assert.equal(await t.w.pages(), before + 1)
  const frames = (await page.send('Page.getFrameTree')).result.frameTree.childFrames ?? []
  for (const { frame } of frames) assert.doesNotMatch(frame.url, /^(jetto:|pic:|file:|http:)/)
  assert.equal(await page.run('location.href'), site(task) + '/site/check.html')
  await t.click('[data-tab=changes]')
  await t.until('!document.querySelector(".web")', 'the tab closes')
  // The engine keeps a deleted task for Undo. Its page must lose access immediately.
  await t.engine('task.delete', { task })
  await t.until('document.querySelector(".start textarea")', 'the task was deleted')
  await assert.rejects(call(t, { task, project }, { do: 'open', path: 'site/ok.json' }))
  await t.wait(async () => await t.w.pages() === before, 'the deleted task gave its page back')
  await assert.rejects(page.run('true'), /The page closed/)
  page.close()
}

export default [
  ['The tab asks before a page or a redirect opens another site', links, { web: webLinks }],
  ['Two projects and the interface keep their own cookies', profiles, { web }],
  ['The first file in a chat keeps its website and form', firstFile, { web }],
  ['Taking the folder away closes the website before the next chat', changedFolder, { web }],
  ['A hostile page cannot leave its tab or read private files', guard, { web }],
]
