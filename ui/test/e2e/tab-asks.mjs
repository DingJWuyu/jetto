// The site sees the result of each answer. Only the test archive has Chromium's pretend camera.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { assert, hosted, sleep, str } from './lib.mjs'
import { go, item, loaded, openTab, press, tab, visit, web } from './tab.mjs'
import { chord } from './tab-keys.mjs'
import { reopen } from './tab-rest.mjs'
import { sees } from './things.mjs'
import { start } from './windows.mjs'

const question = (t, words) => sees(t, words, '.web-q')
const empty = t => t.until('!document.querySelector(".web-q")', 'no question left')
const answer = async (t, text) => {
  await t.click('.web-q .b', text)
  await empty(t)
}

async function copyButton(t) {
  assert.ok(hosted, 'clipboard tests need a disposable desktop')
  await tab(t)
  const page = await visit(t)
  await page.send('Emulation.setFocusEmulationEnabled', { enabled: true })
  await page.run(() => {
    window.copy = (text, frame = window) => frame.navigator.clipboard.writeText(text).then(() => 'copied', e => e.name)
    const box = document.createElement('iframe')
    box.src = '/inside'
    document.body.append(box)
    document.querySelector('button').onclick = e => {
      e.preventDefault()
      copy('Four pears').then(v => { window.clicked = v })
      copy('From the frame', box.contentWindow).then(v => { window.nested = v })
    }
    addEventListener('keydown', e => {
      if (e.key === 'k') copy('Three apples').then(v => { window.typed = v })
    })
  })
  await page.until('frames[0]?.location.pathname === "/inside"', 'a frame from the same site')
  assert.equal(await page.run("copy('At page load')"), 'NotAllowedError')
  await press(page, 'button')
  assert.equal(await page.until('window.clicked', 'Copy from a click'), 'copied')
  assert.equal(await page.until('window.nested', 'the frame got its answer'), 'NotAllowedError')
  assert.equal(await t.run('navigator.clipboard.readText()'), 'Four pears')
  await chord(t, page, 'k')
  assert.equal(await page.until('window.typed', 'Copy from a key'), 'copied')
  assert.equal(await t.run('navigator.clipboard.readText()'), 'Three apples')
  assert.equal(await page.run(async () => {
    await new Promise(resolve => setTimeout(resolve, 1100))
    return copy('Later')
  }), 'NotAllowedError')
  await empty(t)
  await page.run(() => { navigator.clipboard.readText().catch(() => {}) })
  await question(t, 'read what you copied')
  await answer(t, 'No')
  page.close()
}

async function pointer(t) {
  assert.ok(hosted, 'pointer lock needs a disposable desktop')
  await tab(t)
  const page = await visit(t)
  await page.until('document.hasFocus()', 'the visible page has focus for pointer lock')
  await page.run(() => {
    window.lock = () => document.body.requestPointerLock().then(() => 'locked', e => e.name)
    document.querySelector('button').onclick = e => {
      e.preventDefault()
      lock().then(v => { window.result = v })
    }
  })
  assert.equal(await page.run('lock()'), 'SecurityError')
  await press(page, 'button')
  assert.equal(await page.until('window.result', 'the click got an answer for pointer lock'), 'locked')
  assert.ok(await page.run('document.pointerLockElement === document.body'))
  await empty(t)
  await chord(t, page, 'Escape')
  await page.until('!document.pointerLockElement', 'Escape gave the pointer back')
  page.close()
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
// Requests that wait until a test lets them go.
const held = new Map()
async function release(t, path) {
  await t.wait(() => held.has(path), 'the server heard of ' + path)
  const go = held.get(path)
  held.delete(path)
  go()
}
export function store(url, req, res, body) {
  const path = url.pathname
  if (url.searchParams.has('hold') && !req.headers.authorization) {
    url.searchParams.delete('hold')
    held.set(path, () => {
      const answer = store(url, req, res, body)
      if (answer !== undefined) res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }).end(answer)
    })
    return
  }
  if (path.startsWith('/members')) {
    const realm = path === '/members/other' ? 'Other' : 'Shop'
    if (req.headers.authorization !== 'Basic ' + Buffer.from('buyer:pears').toString('base64')) {
      res.writeHead(401, { 'www-authenticate': 'Basic realm="' + realm + '"', 'cache-control': 'no-store' }).end('Sign in first')
    } else if (path === '/members') {
      return '<link rel="stylesheet" href="/members/site.css"><h1>Members only</h1><script>window.ran=[]</script>' +
        [1, 2, 3].map(i => '<script src="/members/' + i + '"></script>').join('')
    } else if (path.endsWith('.css')) {
      res.writeHead(200, { 'content-type': 'text/css', 'cache-control': 'no-store' }).end('h1 { --loaded: yes }')
    } else {
      res.writeHead(200, { 'content-type': 'text/javascript', 'cache-control': 'no-store' }).end('ran.push(' + Number(path.at(-1)) + ')')
    }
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
  const places = url.searchParams.has('places') ? '<script>onmousedown = () => { history.pushState(1, "", "/next?second"); navigator.sendBeacon("/placed") }</script>' : ''
  return places + web(url, req, res, body) + '<a id="bill" href="/bill">Bill</a><a id="slow" href="/slow">Slow</a><a id="broken" href="/broken">Broken</a>'
}

const words = path => readFileSync(path, 'utf8')

// The site keeps what it gets in its own storage, as an editor does with its recent files.
function fileSite() {
  const store = work => new Promise((resolve, reject) => {
    const open = indexedDB.open('recent')
    open.onupgradeneeded = () => open.result.createObjectStore('files')
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const ask = work(open.result.transaction('files', 'readwrite').objectStore('files'))
      ask.onsuccess = () => { open.result.close(); resolve(ask.result) }
      ask.onerror = () => reject(ask.error)
    }
  })
  window.handles = store(all => all.get('last'))
  addEventListener('dragover', e => e.preventDefault())
  addEventListener('drop', e => {
    e.preventDefault()
    window.handles = Promise.all([...e.dataTransfer.items].map(item => item.getAsFileSystemHandle())).then(async all => {
      const files = Object.fromEntries(all.map(one => [one.name, one]))
      await store(at => at.put(files, 'last'))
      return files
    })
    window.dropped = true
  })
  const tell = work => handles.then(work).then(v => v ?? 'done', e => e.name)
  window.read = name => tell(async all => (await all[name].getFile()).text())
  window.write = (name, text) => tell(async all => {
    const out = await all[name].createWritable()
    await out.write(text)
    await out.close()
  })
  window.names = name => tell(async all => (await Array.fromAsync(all[name].keys())).join())
}

// A file dropped on the site gives it the same handle as the dialog for opening one.
async function drop(page, files) {
  await page.run(fileSite)
  const data = { items: [], files, dragOperationsMask: 1 }
  for (const type of ['dragEnter', 'dragOver', 'drop']) await page.send('Input.dispatchDragEvent', { type, x: 40, y: 40, data })
  await page.until('window.dropped', 'the site has the files')
}

async function chosenFiles(t) {
  await tab(t)
  const page = await visit(t)
  const at = name => join(t.top, name)
  for (const name of ['bill.txt', 'list.txt']) writeFileSync(at(name), 'the old ' + name)
  writeFileSync(at('empty.txt'), '')
  mkdirSync(at('pears'))
  writeFileSync(at('pears/green.txt'), 'four')
  assert.deepEqual(await page.run(() =>
    ['showOpenFilePicker', 'showSaveFilePicker', 'showDirectoryPicker'].filter(key => key in window).length), 3)
  await drop(page, ['bill.txt', 'list.txt', 'empty.txt', 'pears'].map(at))
  const wants = text => question(t, t.w.at.slice(7) + ' wants to ' + text)

  assert.equal(await page.run("read('bill.txt')"), 'the old bill.txt')
  await empty(t)
  assert.equal(await page.run("write('bill.txt', 'a new bill')"), 'NotAllowedError')
  await wants('change bill.txt. Allow it, then save there again.')
  assert.equal(words(at('bill.txt')), 'the old bill.txt')
  await answer(t, 'No')
  assert.equal(await page.run("write('bill.txt', 'a new bill')"), 'NotAllowedError')
  await empty(t)
  assert.equal(words(at('bill.txt')), 'the old bill.txt')

  assert.equal(await page.run("write('list.txt', 'a new list')"), 'NotAllowedError')
  await wants('change list.txt.')
  await answer(t, 'Allow once')
  assert.equal(await page.run("write('list.txt', 'a new list')"), 'done')
  assert.equal(words(at('list.txt')), 'a new list')

  // The dialog for saving leaves an empty file, also where a file stood before.
  for (const text of ['first', 'second']) {
    assert.equal(await page.run(text => write('empty.txt', text), text), 'done')
    assert.equal(words(at('empty.txt')), text)
  }
  await empty(t)

  assert.equal(await page.run("names('pears')"), 'NotAllowedError')
  await wants('read the files in pears')
  await answer(t, 'Allow once')
  assert.equal(await page.run("names('pears')"), 'green.txt')
  page.close()
}

async function keptFiles(t) {
  await tab(t)
  const page = await visit(t), bill = join(t.top, 'bill.txt'), none = join(t.top, 'none.txt')
  writeFileSync(bill, 'the old bill')
  writeFileSync(none, '')
  await drop(page, [bill, none])
  assert.equal(await page.run("read('bill.txt')"), 'the old bill')
  const before = await page.run('performance.timeOrigin')
  await page.run('setTimeout(() => location.reload())')
  await page.until(`performance.timeOrigin > ${before} && document.readyState === 'complete'`, 'the site loaded again')
  writeFileSync(bill, 'a private bill')
  await page.run(fileSite)
  assert.equal(await page.run("read('bill.txt')"), 'NotAllowedError')
  assert.equal(await page.run("write('none.txt', 'on its own')"), 'NotAllowedError')
  assert.equal(words(none), '')
  await question(t, 'wants to change none.txt')
  await answer(t, 'No')
  await press(page, 'h1')
  assert.equal(await page.run("read('bill.txt')"), 'a private bill')
  page.close()
}

async function sameSite(t) {
  await tab(t)
  const first = await visit(t), bill = join(t.top, 'bill.txt')
  writeFileSync(bill, 'the old bill')
  first.close()
  await start(t, 'A second chat.')
  await openTab(t)
  const second = await visit(t, '/second')
  await t.click('.box textarea')
  await drop(second, [bill])
  assert.equal(await second.run("write('bill.txt', 'a new bill')"), 'NotAllowedError')
  await question(t, 'wants to change bill.txt')
  await answer(t, 'Allow once')
  assert.equal(await second.run("write('bill.txt', 'a new bill')"), 'done')
  assert.equal(words(bill), 'a new bill')
  second.close()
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
  // Another page in the tab ends neither the question nor the transfer, and a second file arrives beside the first.
  await download('slow')
  const report = transfer
  await go(t, t.w.at + '/next')
  await loaded(t, page, '/next')
  await question(t, 'wants to save bill.txt')
  await answer(t, 'Save as')
  await go(t, t.w.at + '/cart')
  await loaded(t, page, '/cart')
  await download('bill')
  await t.click('.web-q .b', 'Save as')
  await question(t, 'Saved beside.txt')
  assert.equal(readFileSync(join(t.top, 'beside.txt'), 'utf8'), bill)
  await answer(t, 'Close')
  assert.ok(!report.destroyed && !existsSync(join(t.top, 'kept.txt')))
  report.end(Buffer.alloc(1000000 - bill.length, 7))
  await question(t, 'Saved kept.txt')
  assert.deepEqual(readFileSync(join(t.top, 'kept.txt')), Buffer.concat([Buffer.from(bill), Buffer.alloc(1000000 - bill.length, 7)]))
  await answer(t, 'Close')
  await clean()
  await download('slow')
  await answer(t, 'Save as')
  await t.engine('task.delete', { task })
  await t.wait(() => transfer.destroyed, 'the download ended with the task')
  await clean()
  assert.ok(!existsSync(join(t.top, 'deleted.txt')))
  page.close()
}

async function slow(t, path) {
  const page = await visit(t, path)
  await press(page, '#slow')
  await question(t, 'wants to save bill.txt')
  page.close()
  return transfer
}

async function resting(t) {
  const now = ({ task, project }) => t.run(args => window.jetto.call('browser', args), { task, project, what: { do: 'now' } })
  const first = await tab(t)
  const accepted = await slow(t, '/accepted')
  await answer(t, 'Save as')
  await start(t, 'Just looking.')
  const second = await openTab(t)
  const unanswered = await slow(t, '/unanswered')
  await t.click('[data-tab=changes]')
  await t.wait(async () => (await now(second)) === null && unanswered.destroyed, 'the second page rested and cancelled its question')
  assert.ok(await now(first), 'the first page stayed awake for the download')
  assert.ok(!accepted.destroyed)
  const path = join(t.top, 'accepted.txt')
  accepted.end(Buffer.alloc(1000000 - bill.length, 9))
  await t.wait(() => existsSync(path), 'the hidden download arrived')
  assert.equal(readFileSync(path).at(-1), 9)
  await t.wait(async () => (await now(first)) === null, 'the first page rested after its download')
}

async function collision(t) {
  const report = join(t.top, 'report.txt')
  await tab(t)
  const first = await slow(t, '/first')
  await answer(t, 'Save as')
  await start(t, 'A second chat.')
  await openTab(t)
  const second = await slow(t, '/second')
  await answer(t, 'Save as')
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

async function replaced(t) {
  const report = join(t.top, 'report.txt'), end = (transfer, byte) => transfer.end(Buffer.alloc(1000000 - bill.length, byte))
  await tab(t)
  const first = await slow(t, '/first')
  await answer(t, 'Save as')
  const second = await slow(t, '/second')
  await answer(t, 'Save as')
  assert.equal(readFileSync(report, 'utf8'), 'the old one')
  end(second, 2)
  await question(t, 'Saved report.txt')
  assert.equal(readFileSync(report).at(-1), 2)
  await answer(t, 'Close')
  writeFileSync(report, 'changed by the user')
  end(first, 1)
  await question(t, 'Saved report (1).txt')
  assert.equal(readFileSync(report, 'utf8'), 'changed by the user')
  assert.equal(readFileSync(join(t.top, 'report (1).txt')).at(-1), 1)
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

export async function signIn(t, password) {
  await t.click('.web-q input[aria-label="Name"]')
  await t.main.type('buyer')
  await t.click('.web-q input[type=password]')
  await t.main.type(password)
  await t.key('Enter')
}

async function login(t) {
  await tab(t)
  const page = await visit(t)
  await go(t, t.w.at + '/members')
  await question(t, t.w.at.slice(7))
  assert.doesNotMatch(await t.run('document.querySelector(".web-q").innerText'), /Shop/)
  await t.click('.web-login input[aria-label="Name"]')
  await t.main.type('buyer')
  await t.click('.web-h .b', 'Stop loading')
  await loaded(t, page, '/cart')
  await empty(t)
  await go(t, t.w.at + '/members')
  await question(t, 'Sign in to')
  assert.equal(await t.run('document.querySelector(".web-login input").value'), '')
  await t.shot('A name and password for a website')
  await signIn(t, 'wrong')
  await t.until('document.querySelector(".web-login input")?.value === ""', 'a fresh sign-in after a wrong password')
  await signIn(t, 'pears')
  const members = async () => {
    await loaded(t, page, '/members')
    assert.equal(await page.run('document.body.innerText.trim()'), 'Members only')
    assert.equal(await page.run('getComputedStyle(document.querySelector("h1")).getPropertyValue("--loaded").trim()'), 'yes')
    assert.deepEqual(await page.run('window.ran'), [1, 2, 3])
    await empty(t)
  }
  await members()
  const before = await page.run('performance.timeOrigin')
  await t.click('.web-h .b', 'Load again')
  await page.until(`performance.timeOrigin > ${before} && document.readyState === 'complete'`, 'sign-in lasted through a reload')
  await members()
  await item(t, 'Clear cookies')
  await question(t, t.w.at.slice(7))
  assert.deepEqual(await t.run('[...document.querySelectorAll(".web-q input")].map(i => i.value)'), ['', ''])
  await answer(t, 'No')
  await page.until("document.body.innerText.includes('Sign in first')", 'the site got no credentials')
  assert.doesNotMatch(t.w.outside(), /buyer|pears/)
  page.close()
}

// The page on screen can't make way for the next one while it waits for its own answer.
const busy = page => page.run(() => {
  setTimeout(() => {
    const ask = new XMLHttpRequest()
    ask.open('GET', '/busy?hold', false)
    ask.send()
  }, 50)
})
const now = (t, { task, project }) => t.run(args => window.jetto.call('browser', args), { task, project, what: { do: 'now' } })

async function late(t, picture) {
  const where = await tab(t), page = await visit(t)
  if (picture) await page.run(() => { new Image().src = '/members/1?hold' })
  await busy(page)
  await t.wait(() => held.has('/busy'), 'the page on screen is busy')
  await go(t, t.w.at + '/next?places')
  await t.wait(() => t.w.heard.includes('GET /next?places'), 'the server heard of the next page')
  await go(t, t.w.at + '/members?hold')
  await t.wait(() => held.has('/members'), 'the server heard of the address after it')
  if (picture) {
    await release(t, '/members/1')
    await question(t, 'Sign in to')
  }
  await release(t, '/members')
  // The second request for one sign-in shows nothing new.
  if (picture) await sleep(500)
  await question(t, 'Sign in to')
  assert.equal((await now(t, where)).back, false, 'the next page is still on its way')
  if (!picture) page.close()
  await release(t, '/busy')
  await t.wait(async () => (await now(t, where)).back, 'the next page came after all')
  await sleep(300)
  await question(t, 'Sign in to')
  if (picture) {
    // The page with the picture is gone. Once Back ends the visit too, nobody waits for the sign-in.
    void page.mouse(200, 300, 'click').catch(() => {})
    await t.wait(() => t.w.heard.includes('POST /placed'), 'a second place in the next page')
    await t.click('.web-h .b', 'Back')
    await t.wait(async () => !(await now(t, where)).loading, 'Back ended the visit')
    await empty(t)
    page.close()
    return
  }
  await signIn(t, 'pears')
  const members = await t.w.page(x => x.url === t.w.at + '/members?hold')
  await loaded(t, members, '/members', '?hold')
  await empty(t)
  members.close()
}

async function gone(t) {
  const where = await tab(t), page = await visit(t)
  const frame = () => page.run(() => {
    const box = document.createElement('iframe')
    box.src = '/members/other?hold'
    document.body.append(box)
  })
  await frame()
  await go(t, t.w.at + '/next?hold')
  await release(t, '/members/other')
  await question(t, 'Sign in to')
  await release(t, '/next')
  await loaded(t, page, '/next', '?hold')
  await empty(t)
  await frame()
  await go(t, t.w.at + '/members?hold')
  await release(t, '/members/other')
  await question(t, 'Sign in to')
  await release(t, '/members')
  await sleep(500)
  await question(t, 'Sign in to')
  await signIn(t, 'pears')
  await loaded(t, page, '/members', '?hold')
  await empty(t)
  await item(t, 'Clear cookies')
  await visit(t)
  await page.run(() => history.pushState(1, '', '/cart?2'))
  await go(t, t.w.at + '/members')
  await question(t, 'Sign in to')
  await t.click('.web-h .b', 'Back')
  const ended = () => t.wait(async () => !(await now(t, where)).loading, 'Back ended the visit')
  await ended()
  await empty(t)
  // The page that stays still needs the sign-in for a request of its own.
  await page.run(() => {
    history.pushState(1, '', '/cart?3')
    fetch('/members/2?hold').then(r => { window.code = r.status })
  })
  await go(t, t.w.at + '/members')
  await question(t, 'Sign in to')
  await release(t, '/members/2')
  await sleep(500)
  await t.click('.web-h .b', 'Back')
  await ended()
  await question(t, 'Sign in to')
  await signIn(t, 'pears')
  await page.until('window.code === 200', 'the page got its own answer')
  await empty(t)
  page.close()
}

async function together(t) {
  const { task } = await tab(t)
  const page = await visit(t)
  for (const yes of [false, true]) {
    const before = t.w.heard.length
    await page.run(() => {
      window.codes = []
      for (const i of [1, 2, 3]) fetch('/members/' + i).then(r => codes.push(r.status))
    })
    await question(t, 'Sign in to')
    await t.wait(() => t.w.heard.slice(before).filter(s => s.startsWith('GET /members/')).length >= 3, 'three requests for one sign-in')
    assert.equal(await page.run("fetch('/members/other').then(r => r.status)"), 401, 'a different realm has no answer')
    assert.deepEqual(await page.run('codes'), [])
    if (yes) {
      await signIn(t, 'wrong')
      await t.wait(() => t.w.heard.slice(before).filter(s => /^GET \/members\/[123]$/.test(s)).length >= 6, 'all three tried the first answer')
      await t.until('document.querySelector(".web-login input")?.value === ""', 'one more try')
      await signIn(t, 'pears')
    } else await answer(t, 'No')
    await page.until('codes.length === 3', 'all three got an answer')
    assert.deepEqual(await page.run('codes'), Array(3).fill(yes ? 200 : 401))
    await empty(t)
  }
  page.close()
  await t.w.again({ close: true })
  await reopen(t, task)
  await go(t, t.w.at + '/members')
  await question(t, 'Sign in to')
  const next = await visit(t, '/next')
  await empty(t)
  next.close()
}

export default [
  ['A website can copy after a click or key, only in the main frame', copyButton, { web }],
  ['A website can lock the pointer after a click and Escape releases it', pointer, { web, env: { JETTO_POS: undefined } }],
  ['Camera, location and clipboard access last for one document', permissions, { web, env: { JETTO_TEST_MEDIA: '1' } }],
  ['A website changes a chosen file only after Yes and keeps it whole until then', chosenFiles, { web }],
  ['A website gets no file back from its storage before the user has used the page', keptFiles, { web }],
  ['With one site in two chats, the chat in front asks about its file', sameSite, { web }],
  ['A download waits for Save as and leaves no partial file', downloads, { web: store, seed({ data, top }) {
    mkdirSync(join(data, 'browser', 'part'), { recursive: true })
    writeFileSync(join(data, 'browser', 'part', 'old'), 'left by a crash')
    const save = ['chosen.txt', 'whole.txt', 'broken.txt', 'kept.txt', 'beside.txt', 'deleted.txt'].map(name => join(top, name))
    return { JETTO_TEST_DIALOGS: str({ save: [null, ...save] }) }
  } }],
  ['Only an accepted download keeps a hidden page awake', resting, { web: store, seed({ top }) {
    return { JETTO_BROWSER_REST: '1000', JETTO_TEST_DIALOGS: str({ save: [join(top, 'accepted.txt')] }) }
  } }],
  ['Two chats choose the same destination before either download ends', collision, { web: store, seed({ top }) {
    const report = join(top, 'report.txt')
    return { JETTO_TEST_DIALOGS: str({ save: [report, report] }) }
  } }],
  ['A download replaces only the file that was there when it was agreed to', replaced, { web: store, seed({ top }) {
    const report = join(top, 'report.txt')
    writeFileSync(report, 'the old one')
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
  ['A page that comes late leaves the sign-in of the next address alone', t => late(t), { web: store }],
  ['A page that comes late leaves that sign-in alone when a picture asked for it first', t => late(t, true), { web: store }],
  ['A sign-in goes away with the page that asked for it and lets the next one ask', gone, { web: store }],
  ['Concurrent requests for one sign-in share both Yes and No', together, { web: store }],
]
