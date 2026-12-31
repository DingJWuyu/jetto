// The site sees the result of each answer. Only the test archive has Chromium's pretend camera.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { assert, hosted, str } from './lib.mjs'
import { go, loaded, openTab, press, tab, visit, web } from './tab.mjs'
import { sees } from './things.mjs'
import { start } from './windows.mjs'

const question = (t, words) => sees(t, words, '.web-q')
const empty = t => t.until('!document.querySelector(".web-q")', 'no question left')
const answer = async (t, text) => {
  await t.click('.web-q .b', text)
  await empty(t)
}

async function permissions(t) {
  assert.ok(hosted, 'clipboard tests need a disposable desktop')
  await tab(t)
  await t.run("navigator.clipboard.writeText('apples and pears')")
  const page = await visit(t)
  await page.send('Emulation.setFocusEmulationEnabled', { enabled: true })
  await page.send('Emulation.setGeolocationOverride', { latitude: 35, longitude: 42, accuracy: 3 })
  const request = kind => page.run(kind => {
    window.result = []
    const ask = async () => {
      if (kind === 'camera') {
        const stream = await navigator.mediaDevices.getUserMedia({ video: true })
        const [track] = stream.getVideoTracks()
        track.stop()
        return track.kind
      }
      if (kind === 'place') return new Promise((resolve, reject) => navigator.geolocation.getCurrentPosition(
        v => resolve(v.coords.latitude), error => reject(new Error(String(error.code)))))
      return navigator.clipboard.readText()
    }
    ask().then(v => result.push(v), e => result.push(e.name === 'Error' ? e.message : e.name))
  }, kind)
  const got = async expected => {
    await page.until('window.result?.length', 'the site got an answer')
    assert.deepEqual(await page.run('result'), [expected])
  }
  const again = async () => {
    const before = await page.run('performance.timeOrigin')
    await t.click('.web-h .b', 'Load again')
    await page.until(`performance.timeOrigin > ${before} && document.readyState === 'complete'`, 'the next document')
    await loaded(t, page, '/cart')
  }
  for (const [kind, text, no, yes] of [
    ['camera', 'use your camera', 'NotAllowedError', 'video'],
    ['place', 'know where you are', '1', 35],
    ['clipboard', 'read what you copied', 'NotAllowedError', 'apples and pears'],
  ]) {
    const prompt = () => question(t, t.w.at.slice(7) + ' wants to ' + text)
    await request(kind)
    await prompt()
    assert.deepEqual(await page.run('result'), [])
    await answer(t, 'No')
    await got(no)
    await request(kind)
    await prompt()
    await answer(t, 'Allow once')
    await got(yes)
    await request(kind)
    await got(yes)
    await empty(t)
    await again()
    await request(kind)
    await prompt()
    await answer(t, 'No')
    await got(no)
  }
  await page.run(() => {
    window.answers = []
    for (let i = 0; i < 2; i++) navigator.clipboard.readText().then(() => answers.push('yes'), e => answers.push(e.name))
  })
  await question(t, 'read what you copied')
  assert.equal(await t.run('document.querySelectorAll(".web-q").length'), 1)
  await answer(t, 'No')
  await page.until('answers.length === 2', 'both requests ended')
  assert.deepEqual(await page.run('answers'), ['NotAllowedError', 'NotAllowedError'])
  await page.run(() => {
    window.both = ''
    navigator.mediaDevices.getUserMedia({ audio: true, video: true }).then(stream => {
      window.both = stream.getTracks().map(track => track.kind).sort().join()
      stream.getTracks().forEach(track => track.stop())
    }, e => { window.both = e.name })
  })
  const device = () => t.until('document.querySelector(".web-q")?.innerText.match(/use your (camera|microphone)/)?.[1]', 'the device')
  const first = await device()
  await t.click('.web-q .b', 'Allow once')
  await question(t, 'use your ' + (first === 'camera' ? 'microphone' : 'camera'))
  assert.equal(await page.run('both'), '')
  await answer(t, 'Allow once')
  assert.equal(await page.until('both', 'both media tracks'), 'audio,video')
  assert.equal(await page.run(() => navigator.mediaDevices.getDisplayMedia({ video: true }).then(() => 'allowed', e => e.name)), 'NotAllowedError')
  await empty(t)
  await again()
  await request('camera')
  await question(t, 'use your camera')
  await again()
  await empty(t)
  page.close()
}

const bill = 'apples 4\npears 6\n'
let transfer, broken
function store(url, req, res, body) {
  const path = url.pathname
  if (path === '/members') {
    if (req.headers.authorization === 'Basic ' + Buffer.from('buyer:pears').toString('base64')) return '<h1>Members only</h1>'
    res.writeHead(401, { 'www-authenticate': 'Basic realm="Shop"', 'cache-control': 'no-store' }).end('Sign in first')
    return
  }
  // Chromium may try a second request after losing the connection.
  if (path === '/broken' && broken) { res.writeHead(410).end(); return }
  if (['/bill', '/slow', '/broken'].includes(path)) {
    res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-disposition': 'attachment; filename="bill.txt"',
      'content-length': path === '/bill' ? bill.length : 1000000, 'cache-control': 'no-store' })
    if (path === '/bill') res.end(bill)
    else { res.write(bill); transfer = res }
    return
  }
  return web(url, req, res, body) + '<a id="bill" href="/bill">Bill</a><a id="slow" href="/slow">Slow</a><a id="broken" href="/broken">Broken</a>'
}

async function downloads(t) {
  broken = false
  const { task, project } = await tab(t), page = await visit(t)
  const part = join(t.data, 'browser', 'part'), chosen = join(t.top, 'chosen.txt')
  const clean = () => t.wait(() => !existsSync(part) || !readdirSync(part).length, 'the temporary file is gone')
  const download = async id => {
    await press(page, '#' + id)
    await question(t, 'wants to save bill.txt')
  }
  await clean()
  await download('bill')
  await t.click('.web-q .b', 'Save as')
  await question(t, 'wants to save bill.txt')
  await t.wait(() => readdirSync(part, { recursive: true }).some(name => {
    try { return readFileSync(join(part, name), 'utf8') === bill } catch { return false }
  }), 'the whole small download arrived before No')
  const injected = join(t.top, 'unwanted.txt')
  await assert.rejects(t.run(args => window.jetto.call('browser', args), {
    task, project, what: { do: 'answer', id: 1, yes: true, path: injected },
  }))
  await answer(t, 'No')
  await clean()
  assert.ok(!existsSync(injected) && !existsSync(chosen))
  writeFileSync(chosen, 'the old one')
  await download('bill')
  await t.click('.web-q .b', 'Save as')
  await question(t, 'Saved chosen.txt')
  assert.equal(readFileSync(chosen, 'utf8'), bill)
  await clean()
  await answer(t, 'Close')
  await download('slow')
  await answer(t, 'Save as')
  transfer.end(Buffer.alloc(1000000 - bill.length, 42))
  await question(t, 'Saved whole.txt')
  assert.deepEqual(readFileSync(join(t.top, 'whole.txt')), Buffer.concat([Buffer.from(bill), Buffer.alloc(1000000 - bill.length, 42)]))
  await answer(t, 'Close')
  await download('broken')
  await answer(t, 'Save as')
  broken = true
  transfer.destroy()
  await question(t, 'bill.txt wasn’t saved')
  await clean()
  assert.ok(!existsSync(join(t.top, 'broken.txt')))
  await answer(t, 'Close')
  await loaded(t, page, '/cart')
  await download('slow')
  await go(t, t.w.at + '/next')
  await loaded(t, page, '/next')
  await empty(t)
  await clean()
  await download('slow')
  await answer(t, 'Save as')
  await t.engine('task.delete', { task })
  await t.wait(() => transfer.destroyed, 'the download ended with the task')
  await clean()
  assert.ok(!existsSync(join(t.top, 'deleted.txt')))
  page.close()
}

async function collision(t) {
  const report = join(t.top, 'report.txt')
  async function begin(path) {
    const page = await visit(t, path)
    await press(page, '#slow')
    await question(t, 'wants to save bill.txt')
    await answer(t, 'Save as')
    page.close()
    return transfer
  }
  await tab(t)
  const first = await begin('/first')
  await start(t, 'A second chat.')
  await openTab(t)
  const second = await begin('/second')
  assert.ok(!existsSync(report))
  first.end(Buffer.alloc(1000000 - bill.length, 1))
  await t.wait(() => existsSync(report), 'the first report arrived')
  writeFileSync(join(t.top, 'report (1).txt'), 'another program')
  second.end(Buffer.alloc(1000000 - bill.length, 2))
  await question(t, 'Saved ')
  assert.equal(readFileSync(report).at(-1), 1)
  assert.equal(readFileSync(join(t.top, 'report (1).txt'), 'utf8'), 'another program')
  assert.equal(readFileSync(join(t.top, 'report (2).txt')).at(-1), 2)
  await question(t, 'Saved report (2).txt')
}

// Xvfb has a second disk in memory. The final rename must replace the older file there, too.
let other
async function across(t) {
  await tab(t)
  const page = await visit(t)
  assert.notEqual(statSync(t.data).dev, statSync(other).dev)
  const name = join(other, 'bill.txt')
  try {
    await press(page, '#bill')
    await question(t, 'wants to save bill.txt')
    await t.click('.web-q .b', 'Save as')
    await question(t, 'Saved bill.txt')
    assert.equal(readFileSync(name, 'utf8'), bill)
    assert.deepEqual(readdirSync(other), ['bill.txt'])
  } finally { page.close(); rmSync(other, { recursive: true, force: true }) }
}

async function quitting(t) {
  await tab(t)
  const page = await visit(t)
  await press(page, '#bill')
  await question(t, 'wants to save bill.txt')
  const part = join(t.data, 'browser', 'part')
  await t.wait(() => readdirSync(part, { recursive: true }).length > 1, 'the private download before Quit')
  page.close()
  await t.w.again({ close: true, before() {
    assert.ok(!existsSync(part) || !readdirSync(part).length, 'Quit cleaned the temporary folder before the next start')
  } })
}

async function login(t) {
  await tab(t)
  const page = await visit(t)
  await go(t, t.w.at + '/members')
  await question(t, t.w.at.slice(7))
  await t.shot('A name and password for a website')
  await t.click('.web-q input[aria-label="Name"]')
  await t.main.type('buyer')
  await t.click('.web-q input[type=password]')
  await t.main.type('pears')
  await t.key('Enter')
  await loaded(t, page, '/members')
  assert.equal(await page.run('document.body.innerText.trim()'), 'Members only')
  await empty(t)
  await t.click('.web-h .b', 'Load again')
  await question(t, t.w.at.slice(7))
  assert.deepEqual(await t.run('[...document.querySelectorAll(".web-q input")].map(i => i.value)'), ['', ''])
  await answer(t, 'No')
  await page.until("document.body.innerText.includes('Sign in first')", 'the site got no credentials')
  assert.doesNotMatch(t.w.outside(), /buyer|pears/)
  page.close()
}

export default [
  ['Camera, location and clipboard access last for one document', permissions, { web, env: { JETTO_TEST_MEDIA: '1' } }],
  ['A download waits for Save as and leaves no partial file', downloads, { web: store, seed({ data, top }) {
    mkdirSync(join(data, 'browser', 'part'), { recursive: true })
    writeFileSync(join(data, 'browser', 'part', 'old'), 'left by a crash')
    const save = ['chosen.txt', 'whole.txt', 'broken.txt', 'deleted.txt'].map(name => join(top, name))
    return { JETTO_TEST_DIALOGS: str({ save: [null, ...save] }) }
  } }],
  ['Two chats choose the same destination before either download ends', collision, { web: store, seed({ top }) {
    const report = join(top, 'report.txt')
    return { JETTO_TEST_DIALOGS: str({ save: [report, report] }) }
  } }],
  ...(process.platform === 'linux' && hosted ? [
    ['The chosen download can replace a file on another disk', across, { web: store, seed() {
      other = mkdtempSync('/dev/shm/jetto-download-')
      const name = join(other, 'bill.txt')
      writeFileSync(name, 'the old one')
      return { JETTO_TEST_DIALOGS: str({ save: [name] }) }
    } }],
  ] : []),
  ['A download left unanswered goes away at Quit', quitting, { web: store }],
  ['A website asks for a name and password', login, { web: store }],
]
