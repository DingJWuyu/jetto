// Use real system shortcuts for editing. CDP's synthetic Cmd+C misses the role of the Mac menu.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { chord, scale, sideButton } from '../window/desktop.mjs'
import { assert, str } from './lib.mjs'

const box = '.start textarea'
const options = {
  env: { JETTO_POS: undefined },
  seed: ({ data }) => writeFileSync(join(data, 'window.json'), str({ x: 40, y: 90, width: 950, height: 542, maximised: false })),
}

async function ready(t) {
  await t.wait(() => t.w.outside().includes('Window shown.'), 'the frame on screen')
  await t.until('document.activeElement === document.querySelector(".start textarea")', 'the first composer')
  await t.main.send('Emulation.setFocusEmulationEnabled', { enabled: false })
  await t.until('document.hasFocus()', 'real focus')
}

export default [
  ['The system edits text and Jetto keeps its own shortcuts', async t => {
    await ready(t)
    await t.main.type('violets')
    const has = word => t.until(`document.querySelector('${box}').value === ${str(word)}`, 'the box contains ' + str(word))
    const select = async () => {
      chord(t, 'a')
      await t.until('document.activeElement.selectionStart === 0 && document.activeElement.selectionEnd === 7', 'select all')
    }
    await has('violets')
    await select()
    chord(t, 'c')
    await t.main.type('blue')
    await has('blue')
    chord(t, 'v')
    await has('blueviolets')
    chord(t, 'z')
    await has('blue')
    chord(t, 'a')
    await t.until('document.activeElement.selectionEnd === 4 && document.activeElement.selectionStart === 0', 'the whole word')
    chord(t, 'v')
    await has('violets')
    await select()
    chord(t, 'x')
    await has('')
    chord(t, 'v')
    await has('violets')
    for (const key of ['f', 'p']) {
      chord(t, key)
      await t.until('document.activeElement.matches(\'input[aria-label="Search"]\')', 'Jetto search from ' + key)
      await t.key('Escape')
      await t.until('!document.querySelector(\'input[aria-label="Search"]\')', 'the search closes')
    }
    chord(t, 'b')
    await t.until('!document.querySelector("aside.side")', 'hide the sidebar')
    chord(t, 'b')
    await t.until('!!document.querySelector("aside.side")', 'show the sidebar')
    await has('violets')
  }, options],

  ['The browser keeps out of the keyboard and the history', async t => {
    await ready(t)
    await t.run(() => {
      history.pushState({ here: true }, '', '#here')
      window.prints = 0
      window.pops = 0
      addEventListener('beforeprint', () => { prints++ })
      addEventListener('popstate', () => { pops++ })
      window.original = performance.timeOrigin
    })
    chord(t, 'r')
    chord(t, 'r', true)
    for (const key of ['F5', 'F7', 'F12']) await t.key(key)
    for (const key of ['i', 'j', 'c']) await t.key(key, { ctrl: true, shift: true })
    for (const button of ['forward', 'back']) for (const type of ['mousePressed', 'mouseReleased']) {
      await t.main.send('Input.dispatchMouseEvent', { type, button, x: 470, y: 80, clickCount: 1 })
    }
    await t.key(',', { ctrl: true })
    await t.until('!!document.querySelector(".skin")', 'Settings')
    for (const forward of [false, true, false]) {
      await sideButton(t, forward)
      if (forward) await t.until('!!document.querySelector(".skin")', 'Forward in Jetto')
      else await t.until('!!document.querySelector(".start textarea")', 'Back in Jetto')
    }
    await t.main.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 460, y: 85, deltaX: 1200, deltaY: 0 })
    await t.main.send('Input.synthesizePinchGesture', { x: 470, y: 280, scaleFactor: 1.25, gestureSourceType: 'touch' })
    assert.equal(await t.run('visualViewport.scale'), 1)
    assert.equal(await t.run('window.original === performance.timeOrigin && history.state?.here && pops === 0 && prints === 0'), true)
    assert.equal(await t.w.pages(), 1)
    assert.equal(await t.run('localStorage.getItem("zoom")'), null)
    await t.say('say: still here')
    await t.until('[...document.querySelectorAll(".md p")].some(p => p.innerText === "still here")', 'the answer after browser keys')
  }, options],

  ['Zoom and text size follow the keys and Settings before and after a restart', async t => {
    await ready(t)
    const normal = await scale(t)
    const at = n => t.until(`Math.abs(devicePixelRatio - ${normal * n}) < .001 && Number(localStorage.getItem('zoom')) === ${n}`, `${n * 100}% zoom`)
    chord(t, '=')
    await at(1.1)
    await t.key('+', { ctrl: true })
    await at(1.2)
    await t.key('-', { ctrl: true })
    await at(1.1)
    await t.main.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 430, y: 285, deltaX: 0, deltaY: -110, modifiers: 2 })
    await at(1.2)
    await t.key(',', { ctrl: true })
    await t.click('[role=tab]', 'Text and layout')
    await t.click('button', 'Text size,')
    await t.click('.menu button', '16')
    await t.until('parseFloat(getComputedStyle(document.documentElement).fontSize) > 1.2', 'larger text')
    await t.key('Escape')
    await t.until('!!document.querySelector(".start textarea")', 'back in the composer')
    const bar = await t.run('document.querySelector(".title").getBoundingClientRect().height')
    assert.ok(bar > 48 && bar < 50)
    const before = t.w.outside()
    await t.w.again({ close: true })
    await t.wait(() => t.w.outside().slice(before.length).includes('Window shown.'), 'reopened at the chosen scale')
    await at(1.2)
    assert.equal(await t.run('document.querySelector(".title").getBoundingClientRect().height'), bar)
    const shown = t.w.outside().slice(before.length).split('Window shown.')[0]
    assert.match(shown, /Bar 59 /)
    assert.doesNotMatch(shown, /Bar (?!59 )/)
    await t.key('0', { ctrl: true })
    await at(1)
    assert.equal(await t.run('document.querySelector(".title").getBoundingClientRect().height'), bar)
  }, options],
]
