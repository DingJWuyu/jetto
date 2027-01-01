import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { area, click, desktop, mac } from '../window/desktop.mjs'
import { hosted } from '../window/kit.mjs'
import { assert, str } from './lib.mjs'
import { makePng, sees } from './things.mjs'
import { go, item, loaded, press, shop, tab, visit } from './tab.mjs'

const ctrl = { ctrl: true }, shift = { ...ctrl, shift: true }
const photo = makePng(40, 40, [28, 107, 120])
const html = shop + `<p>green leaf, blue leaf, red leaf</p><img src="photo.png">
  <a id="empty" href="/next" style="display:block;height:20px"></a><div id="plain" style="height:20px"></div>`
function web(url, _req, res) {
  if (url.pathname === '/photo.png') { res.writeHead(200, { 'content-type': 'image/png' }).end(photo); return }
  return html
}
// The driver puts a physical key through Electron, ahead of the page and the Edit menu.
export async function chord(t, page, key, m = {}) {
  const modifiers = [m.ctrl && (mac ? 'meta' : 'control'), m.alt && 'alt', m.shift && 'shift'].filter(Boolean)
  const keyCode = key === 'ArrowLeft' ? 'Left' : key === 'ArrowRight' ? 'Right' : key.length === 1 ? key.toUpperCase() : key
  t.w.control('key ' + str({ url: await page.run('location.href'), keyCode, modifiers }))
}
async function focus(page) {
  await press(page, '#box')
  await page.until('document.activeElement.id === "box"', 'the text box in the page')
}
async function find(t) {
  await tab(t)
  const page = await visit(t)
  const open = () => t.until('document.activeElement.matches(".web .finder input")', 'Find in the page')
  const count = text => t.until(`document.querySelector('.web .finder small')?.innerText === ${str(text)}`, text)
  await focus(page)
  await chord(t, page, 'f', ctrl)
  await open()
  await t.main.type('leaf')
  await count('1 of 3')
  await t.key('Enter')
  await count('2 of 3')
  await t.shot('The second of three matches')
  await t.key('Enter', { shift: true })
  await count('1 of 3')
  await t.click('.web .finder .b', 'Previous')
  await count('3 of 3')
  await t.click('.web .finder .b', 'Next')
  await count('1 of 3')
  await t.click('.web .finder input')
  await t.main.type('s')
  await count('Nothing found')
  await t.key('Escape')
  await t.until('!document.querySelector(".finder")', 'Find has closed')
  await item(t, 'Find in the page')
  await open()
  await t.main.type('green')
  await count('1 of 1')
  await t.click('.web .finder .b', 'Close')
  await t.until('!document.querySelector(".finder")', 'Find closed with its button')
  page.close()
}

async function keys(t) {
  await tab(t)
  const page = await visit(t)
  // Record the destination and the modifiers without actually going full screen or closing a task.
  await t.run(() => {
    window.keys = []
    addEventListener('keydown', e => {
      if (e.isTrusted) return
      keys.push([e.key, e.ctrlKey, e.altKey, e.shiftKey])
      if (e.key !== 'k') { e.preventDefault(); e.stopImmediatePropagation() }
    }, true)
  })
  await page.run(() => { window.keys = []; addEventListener('keydown', e => keys.push(e.key)) })
  for (const [key, m] of [
    ...['b', 'j', 'l', 'n', 'w', 'Tab'].map(key => [key, ctrl]),
    ['Tab', shift], ['b', { ...ctrl, alt: true }], ['b', { ...shift, alt: true }],
    ['F6', {}], ['F6', { shift: true }], ['F11', {}], ['k', ctrl],
  ]) {
    await focus(page)
    await chord(t, page, key, m)
    await t.until('window.keys.length', 'Jetto receives ' + key)
    assert.deepEqual(await t.run('keys.splice(0)'), [[key, !!m.ctrl, !!m.alt, !!m.shift]])
  }
  await t.until('document.activeElement.matches(\'input[aria-label="Search"]\')', 'Jetto search from the page')
  await t.key('Escape')
  assert.deepEqual(await page.run('keys'), [])
  await focus(page)
  await chord(t, page, 'x')
  await page.until('keys.length', 'a normal key in the page')
  assert.deepEqual(await page.run('keys'), ['x'])
  page.close()
}

async function browserKeys(t) {
  await tab(t)
  const page = await visit(t)
  const hits = () => t.w.heard.filter(line => line === 'GET /cart').length
  for (const [key, m] of [['F5'], ['r', ctrl], ['r', shift]]) {
    const start = hits()
    await focus(page)
    await chord(t, page, key, m)
    await t.wait(() => hits() === start + 1, 'one reload for ' + key)
    await loaded(t, page, '/cart')
  }
  await press(page, 'a')
  await loaded(t, page, '/next')
  await chord(t, page, 'ArrowLeft', { alt: true })
  await loaded(t, page, '/cart')
  await chord(t, page, 'ArrowRight', { alt: true })
  await loaded(t, page, '/next')
  if (mac) {
    await chord(t, page, '[', ctrl)
    await loaded(t, page, '/cart')
    await chord(t, page, ']', ctrl)
    await loaded(t, page, '/next')
  }
  for (const button of ['back', 'forward']) {
    for (const type of ['mousePressed', 'mouseReleased']) await page.send('Input.dispatchMouseEvent', { type, x: 35, y: 60, clickCount: 1, button })
    await loaded(t, page, button === 'back' ? '/cart' : '/next')
  }
  const start = await page.run('devicePixelRatio')
  const zoom = z => page.until(`Math.abs(devicePixelRatio - ${start * z}) < 0.01`, 'page zoom ' + z)
  for (const [key, z] of [['=', 1.1], ['-', 1], ['-', .9], ['0', 1]]) {
    await chord(t, page, key, ctrl)
    await zoom(z)
  }
  assert.equal(await page.run('typeof window.jettoInput'), 'undefined')
  assert.equal(await page.run("dispatchEvent(new WheelEvent('wheel', {ctrlKey:true, deltaY:-120, cancelable:true}))"), true)
  for (const modifier of mac ? ['control', 'meta'] : ['control']) for (const [keyCode, z] of [['WheelUp', 1.1], ['WheelDown', 1]]) {
    t.w.control('key ' + str({ url: await page.run('location.href'), keyCode, modifiers: [modifier] }))
    await zoom(z)
  }
  for (const [key, m, line] of [['F12', {}, 'tools'], ['i', shift, 'tools'], ['p', ctrl, 'print']]) {
    const times = () => t.w.outside().split('\n').filter(x => x === line).length
    const before = times()
    await chord(t, page, key, m)
    await t.wait(() => times() === before + 1, 'one ' + line + ' from ' + key)
  }
  assert.equal(await t.run('localStorage.getItem("zoom")'), null)
  page.close()
}

// The system's own pointer and keyboard on X11. `box` puts the pointer in the text box of the page.
async function real(t) {
  await tab(t)
  const page = await visit(t)
  await t.until('!document.querySelector(".web-i,.toast")', 'the page in front')
  await page.until('innerWidth > 200 && innerHeight > 100', 'the live page')
  const [x, y] = await area(t)
  const [left, top] = await t.run(() => {
    const r = document.querySelector('.web-v').getBoundingClientRect()
    return [r.left * devicePixelRatio, r.top * devicePixelRatio]
  })
  const centre = e => {
    const r = e.getBoundingClientRect()
    return [(r.left + r.width / 2) * devicePixelRatio, (r.top + r.height / 2) * devicePixelRatio]
  }
  const [dx, dy] = await page.run(`(${centre})(document.querySelector("#box"))`)
  const box = () => click(t, x + left + dx, y + top + dy)
  const clickButton = async (selector, label) => {
    const [cx, cy] = await t.run(`(${centre})(${t.find(selector, label)})`)
    await click(t, x + cx, y + cy)
  }
  const [win] = desktop('xdotool', 'search', '--onlyvisible', '--pid', t.w.pid).split('\n')
  desktop('xdotool', 'windowfocus', win)
  await box()
  await page.until('document.hasFocus() && document.activeElement.id === "box"', 'the real pointer in the page')
  return { page, box, clickButton }
}

// On X11 the window sees a command at the press and the page sees the button at release.
async function native(t) {
  const { page, box, clickButton } = await real(t)
  await page.run(() => {
    window.visits = []
    addEventListener('popstate', e => visits.push(e.state))
    for (let i = 1; i <= 5; i++) history.pushState(i, '', '/step' + i)
  })
  const expected = []
  for (const [button, step] of [[8, 4], [8, 3], [9, 4], [9, 5]]) {
    desktop('xdotool', 'click', button)
    expected.push(step)
    await page.until('visits.length >= ' + expected.length, 'mouse button ' + button)
    assert.deepEqual(await page.run('visits'), expected)
  }

  const key = name => desktop('xdotool', 'key', name)
  const type = text => desktop('xdotool', 'type', text)
  const site = () => page.run('document.querySelector("#box").value')
  const chat = () => t.run('document.querySelector(".box textarea").value')
  const open = async (menu = false) => {
    if (menu) {
      await clickButton('.web-h .b', 'More')
      await t.until('document.querySelector(".web-m")', 'the page menu')
      await clickButton('.web-m .mi', 'Find in the page')
    } else key('ctrl+f')
    await t.until('document.activeElement.matches(".web .finder input")', 'the keyboard in Find')
    type('leaf')
    await t.until('document.querySelector(".web .finder small")?.innerText === "1 of 3"', 'the first leaf')
  }
  await box()
  type('fern')
  await page.until('document.querySelector("#box").value === "fern"', 'typing in the site')
  for (const [how, word] of [['Escape', 'seed'], ['button', 'tree']]) {
    const before = await site()
    if (how === 'button') key('Left')
    const after = how === 'button' ? before.slice(0, -1) + word + before.at(-1) : before + word
    await open(how === 'button')
    if (how === 'Escape') key(how)
    else await clickButton('.web .finder .b', 'Close')
    await t.until('!document.querySelector(".web .finder")', 'Find closed with ' + how)
    type(word)
    await t.wait(async () => (await site()).length >= after.length || await chat(), 'typing after closing Find with ' + how)
    assert.equal(await chat(), '', 'nothing goes into the chat after ' + how)
    assert.equal(await site(), after)
  }
  key('F5')
  await t.wait(() => t.w.heard.includes('GET /step5'), 'F5 reloads the site after Find')
  await page.until('!window.visits && document.querySelector("#box")', 'a new document after F5')
  await loaded(t, page, '/step5')
  await box()
  await open()
  await clickButton('aside[aria-label=Tasks] .nav', 'New task')
  await t.until('document.querySelector(".start textarea")', 'the new task takes the keyboard')
  type('newtask')
  await t.until('document.querySelector(".start textarea").value === "newtask"', 'the old page left the keyboard alone')
  page.close()
}

async function context(t) {
  const { top } = await tab(t)
  const page = await visit(t)
  async function menu(selector, left) {
    const menus = () => [...t.w.outside().matchAll(/^Browser menu (.+)$/gm)]
    const before = menus().length
    const [x, y, width] = await page.run(s => {
      const r = document.querySelector(s).getBoundingClientRect()
      return [r.x, r.y + r.height / 2, r.width]
    }, selector)
    await page.right(x + (left ?? width / 2), y)
    return JSON.parse(await t.wait(() => menus()[before]?.[1], 'the menu of ' + selector))
  }
  const common = ['Back', 'Forward', 'Reload', 'Print', 'Inspect']
  await focus(page)
  // The languages of the interface hold for a site too. The first answer of the dictionary can take a moment.
  await page.type('wateer ')
  await t.wait(async () => (await menu('#box', 15)).slice(0, 5).includes('water'), 'a suggestion for a word in the site')
  await page.run('document.querySelector("#box").select()')
  await page.type('water')
  await page.run('document.querySelector("#box").select()')
  const edit = await menu('#box')
  assert.deepEqual(edit.slice(-9), ['Cut', 'Copy', 'Paste', 'Select all', ...common])
  // A Mac selects the word under a right click. Give each system the same selection first.
  await page.run(() => { document.querySelector('#box').blur(); getSelection().selectAllChildren(document.querySelector('a')) })
  assert.deepEqual(await menu('a'), ['Copy', 'Open link', 'Copy link', ...common])
  await page.run('getSelection().removeAllRanges()')
  assert.deepEqual(await menu('#empty'), ['Open link', 'Copy link', ...common])
  assert.deepEqual(await menu('#plain'), common)
  const saved = join(t.data, 'test-picture')
  const downloads = () => t.w.outside().match(/^Picture download .+$/gm) ?? []
  const picture = async (expected, width) => {
    await page.until('document.readyState === "complete"', 'the document and its picture')
    const loaded = await page.run(() => {
      const image = document.querySelector('img')
      return [performance.getEntriesByType('navigation')[0].responseStatus,
        performance.getEntriesByType('resource').find(e => e.name === image?.src)?.responseStatus, image?.naturalWidth]
    })
    assert.deepEqual(loaded, [200, 200, width], 'the document, its picture and the decoded width')
    const before = downloads().length
    assert.deepEqual(await menu('img'), ['Copy picture', 'Save picture as…', ...common])
    // On Windows the file can have all its bytes before Chromium finishes with it.
    assert.equal(await t.wait(() => downloads()[before], 'Save As finished'), 'Picture download completed.')
    assert.deepEqual(readFileSync(saved), expected)
    unlinkSync(saved)
    await t.wait(() => !existsSync(saved), 'the saved file was removed')
  }
  await picture(photo, 40)
  // Saving this picture once gives no permission to the site to save it again.
  await page.run(() => {
    const link = document.createElement('a')
    link.href = document.querySelector('img').src
    link.download = 'again.png'
    link.click()
  })
  await sees(t, 'wants to save again.png', '.web-q')
  await t.click('.web-q .b', 'No')
  await t.until('!document.querySelector(".web-q")', 'the site did not save the picture')
  assert.ok(!existsSync(saved))
  assert.deepEqual(downloads(), ['Picture download completed.'])
  // The same name on another origin must save that origin's bytes.
  const local = makePng(45, 40, [118, 71, 163])
  writeFileSync(join(top, 'photo.png'), local)
  writeFileSync(join(top, 'photo.html'), html)
  await go(t, 'photo.html')
  await page.until('location.pathname === "/photo.html"', 'the file in the project')
  await picture(local, 45)
  assert.deepEqual(downloads(), ['Picture download completed.', 'Picture download completed.'])
  page.close()
}

// A real keyboard layout, pressed by its keycodes: a Russian one says `л` for the key of Ctrl K.
async function russian(t) {
  const { page, box } = await real(t)
  await page.run(() => { window.keys = []; addEventListener('keydown', e => { if (!['Control', 'Shift'].includes(e.key)) keys.push(e.key) }) })
  const [k, r] = ['45', '27']
  try {
    for (const layout of ['us', 'ru', 'us']) {
      desktop('setxkbmap', layout)
      await box()
      desktop('xdotool', 'key', k)
      await page.until('keys.length', 'a letter in the page, ' + layout)
      assert.deepEqual(await page.run('keys.splice(0)'), [layout === 'ru' ? 'л' : 'k'])
      desktop('xdotool', 'key', 'ctrl+' + k)
      await t.until('document.activeElement.matches(\'input[aria-label="Search"]\')', 'Jetto search from the page, ' + layout)
      await t.key('Escape')
      await t.until('!document.querySelector(\'input[aria-label="Search"]\')', 'search closed')
      assert.deepEqual(await page.run('keys'), [], 'the page did not get the shortcut')
    }
    desktop('setxkbmap', 'ru')
    await box()
    const before = t.w.heard.filter(line => line === 'GET /cart').length
    desktop('xdotool', 'key', 'ctrl+' + r)
    await t.wait(() => t.w.heard.filter(line => line === 'GET /cart').length === before + 1, 'Ctrl R reloads the page')
  } finally { desktop('setxkbmap', 'us') }
  page.close()
}

export default [
  ['Find in a page from the keyboard and the menu', find, { web }],
  ['Jetto shortcuts in a text box of the page', keys, { web }],
  ['Reload, history, mouse buttons, zoom, tools and print in the page', browserKeys, { web }],
  ...(hosted && process.platform === 'linux' && process.env.DISPLAY ? [
    ['Side buttons and typing after Find in the browser tab on X11', native, { web }],
    ['Shortcuts from the page on a Russian keyboard', russian, { web }],
  ] : []),
  ['Right clicking on text, a link and a picture in the tab', context, { web, env: { JETTO_TEST_TAB_SAVE: '1', JETTO_TEST_LANGUAGES: 'en-US' } }],
]
