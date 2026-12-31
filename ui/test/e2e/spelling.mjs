// The proxy sees even requests made by Chromium before the page loaded.
import { lstatSync, readdirSync, realpathSync } from 'node:fs'
import { join } from 'node:path'
import { chord, mac } from '../window/desktop.mjs'
import { assert, fact, str } from './lib.mjs'
import { chat, listener, open, readPng, still } from './things.mjs'

const box = '.start textarea'
let proxy
async function seed() {
  if (mac) return
  proxy = await listener()
  return { JETTO_TEST_LANGUAGES: 'en-US,de-DE', JETTO_TEST_PROXY_PORT: String(proxy.port) }
}

async function fix(t, wrong, right) {
  await t.click(box)
  await t.run(`document.querySelector('${box}').select()`)
  await t.main.type(wrong + ' ')
  const better = await correct(t, box, wrong, right)
  const has = word => t.until(`document.querySelector('${box}').value === ${str(word + ' ')}`, 'the word ' + word)
  await has(better)
  chord(t, 'z')
  await has(wrong)
  await t.run(`document.querySelector('${box}').select(); document.execCommand('delete')`)
}

async function underlined(t, box, wrong, before = '') {
  const [x, y, width, height] = await t.run((box, word, before) => {
    const input = document.querySelector(box), r = input.getBoundingClientRect(), style = getComputedStyle(input)
    const pen = document.createElement('canvas').getContext('2d')
    pen.font = style.font
    return [r.x + parseFloat(style.paddingLeft) + pen.measureText(before).width, r.y + parseFloat(style.paddingTop), pen.measureText(word).width, parseFloat(style.lineHeight) || r.height]
  }, box, wrong, before)
  const clip = { x, y, width, height: height + 3, scale: 1 }
  await t.wait(async () => {
    const shot = await t.main.send('Page.captureScreenshot', { format: 'png', clip })
    const png = readPng(Buffer.from(shot.result.data, 'base64'))
    let red = 0
    for (let i = 0; i < png.w; i++) for (let j = Math.floor(png.h / 2); j < png.h; j++) {
      const [r, g, b] = png.at(i, j)
      if (r > g + 40 && r > b + 40) red++
    }
    return red > 4
  }, 'the spelling line under ' + wrong)
  await t.shot('The line under ' + wrong + (before ? ' after another misspelling' : box === '.start textarea' ? '' : ' in the title'))
  return [x + width / 2, y + height / 2]
}

export async function correct(t, box, wrong, right, point) {
  await t.main.right(...(point ?? await underlined(t, box, wrong)))
  await t.until('document.querySelectorAll(".menu").length === 1', 'one menu')
  const items = await t.run(`[...document.querySelectorAll('.menu .mi')].map(e => e.innerText.split('\\n')[0].trim())`)
  const better = items.findIndex(s => s.toLowerCase() === right.toLowerCase()), usual = items.findIndex(s => ['Cut', 'Copy', 'Paste', 'Select all'].includes(s))
  assert.ok(better >= 0 && better < usual && usual <= 5, str(items))
  await t.shot('Better words for ' + wrong + (point ? ' after the second click' : box === '.start textarea' ? '' : ' in the title'))
  await t.click('.menu .mi', items[better])
  return items[better]
}

export default [
  ['Two right clicks in the same box offer words only for the last click', async t => {
    await t.main.send('Emulation.setFocusEmulationEnabled', { enabled: false })
    await t.until(`document.hasFocus() && document.activeElement.matches('${box}')`, 'the composer has focus')
    await still(t)
    const first = 'wrold', second = 'helllo'
    const before = first + ' “', after = '.” '
    await t.main.type(before + second + after)
    const one = await underlined(t, box, first), two = await underlined(t, box, second, before)
    // Deliver the second click just before the page hears the reply to the first.
    await t.run((box, [x, y], from) => {
      let start
      addEventListener('contextmenu', () => { start = performance.now() }, { capture: true, once: true })
      const stop = window.jetto.on('jetto-spelling', answer => {
        stop()
        const after = Math.round(performance.now() - start)
        const el = document.querySelector(box)
        // Chromium reports just the misspelt word, even when the selection includes punctuation.
        el.setSelectionRange(from, el.value.length)
        el.dispatchEvent(new MouseEvent('contextmenu', { clientX: x, clientY: y, bubbles: true, cancelable: true }))
        // Read the screen here, well before the second click gives up waiting for words.
        setTimeout(() => { window.firstReply = { word: answer.word, menu: document.querySelector('.menu')?.innerText ?? '', after } }, 200)
      })
    }, box, two, first.length + 1)
    await t.main.right(...one)
    await t.until('!!window.firstReply', 'the first spelling reply')
    const { after: ms, ...reply } = await t.run('window.firstReply')
    fact(`The words for the first right click came after ${ms} ms.`)
    assert.deepEqual(reply, { word: first, menu: '' })
    // The window hears nothing of the second click, because the test made it. Its menu then opens without words.
    await t.until('document.querySelectorAll(".menu").length === 1', 'the menu of the second click')
    await t.main.key('Escape')
    await t.until('!document.querySelector(".menu")', 'no menu')
    const better = await correct(t, box, second, 'hello', two)
    await t.until(`document.querySelector('${box}').value === ${str(before + better + after)}`, 'only the second word changed')
  }, { env: { JETTO_POS: undefined, JETTO_TEST_LANGUAGES: 'en-US' } }],

  ['Spelling suggests better words offline, replaces one and takes it back', async t => {
    try {
      if (proxy) {
        const dictionaries = join(t.data, 'webview/chromium/Dictionaries')
        assert.ok(lstatSync(dictionaries).isSymbolicLink())
        assert.equal(realpathSync(dictionaries), realpathSync(join(t.w.bin, 'resources/dictionaries')))
        const files = readdirSync(dictionaries)
        for (const name of ['COPYING', 'LICENSE', 'en-US-10-2.bdic', 'de-DE-3-0.bdic', 'uk-UA-4-0.bdic', 'uk-UA-5-0.bdic']) assert.ok(files.includes(name), name)
      }
      await t.until(`!!${t.find(box)}`, 'the composer')
      await t.main.send('Emulation.setFocusEmulationEnabled', { enabled: false })
      await t.until('document.hasFocus()', 'real focus')
      await still(t)
      await fix(t, 'helllo', 'hello')
      if (!proxy) return
      await fix(t, 'Fahrraad', 'Fahrrad')
      assert.doesNotMatch(t.w.outside(), /Dictionary missing:/)
      assert.equal(proxy.count(), 0, str(proxy.asked()))
      // Prove that a connection would be heard. Only this file gets permission for one.
      await chat(t, { 'control.html': '<!doctype html><img src="https://jetto.invalid/check">' })
      await open(t, 'control.html')
      await t.click('.see-l .b', 'Allow internet')
      await t.wait(() => proxy.asked().some(line => line.startsWith('CONNECT jetto.invalid:443 ')), 'the control request through the proxy')
      assert.ok(proxy.asked().every(line => line.startsWith('CONNECT jetto.invalid:443 ')), str(proxy.asked()))
      fact('The proxy saw only the control connection, after spelling in English and German.')
    } finally { proxy?.close() }
  }, { seed, env: { JETTO_POS: undefined } }],
]
