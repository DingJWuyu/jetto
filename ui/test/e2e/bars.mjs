// Measure and save the real title bar, including the parts the page cannot draw.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { area, desktop, hand, mac, scale, win32 } from '../window/desktop.mjs'
import { assert, fact, str, windows } from './lib.mjs'

const out = process.env.E2E_OUT ?? join(import.meta.dirname, 'out')
const title = t => t.run('document.querySelector(".title").getBoundingClientRect().height')
const options = {
  env: { JETTO_POS: undefined },
  seed: ({ data }) => writeFileSync(join(data, 'window.json'), str({ x: 32, y: 86, width: 940, height: 580, maximised: false })),
}

async function paint(t) {
  await t.run(async () => {
    await Promise.allSettled(document.getAnimations().filter(a => a.effect.getComputedTiming().iterations < Infinity).map(a => a.finished))
    await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done())))
  })
}

async function picture(t, name, zoom = 1) {
  mkdirSync(out, { recursive: true })
  await paint(t)
  const k = await scale(t), [x, y, w] = await area(t), h = Math.round(await title(t) * k * zoom)
  assert.ok(await t.run((x, width) => x >= 0 && x + width <= screen.width * (devicePixelRatio / (Number(localStorage.getItem('zoom')) || 1)) + 1,
    x, w), 'the whole bar fits on the runner desktop')
  const [width, height, visible] = await t.run(() => {
    const box = document.querySelector('.lights, .wins').getBoundingClientRect()
    return [box.width * devicePixelRatio, box.height * devicePixelRatio,
      [...document.querySelectorAll('.win')].filter(b => b.checkVisibility()).length]
  })
  assert.equal(visible, windows || mac ? 0 : 3)
  assert.ok(Math.abs(height - h) < 1, 'the reserved space matches the bar')
  if (mac) assert.ok(Math.abs(width / k - 78) < 1, 'the three buttons keep their width')
  if (windows) {
    assert.ok(Math.abs(width / k - 138) < 4, 'the reserved width in screen units: ' + width / k)
    for (const [i, code] of [8, 9, 20].entries()) {
      const at = Math.round(x + w - (2.5 - i) * 46 * k)
      const hit = dy => win32(t, 'hit', at, y + Math.round(dy))
      assert.equal(hit(h / 2), code, 'the centre of a native button')
      assert.equal(hit(h - 3), code, 'the button reaches the bottom of the bar')
      assert.notEqual(hit(h + 2), code, 'the button stops at the bottom of the bar')
    }
  }
  const path = join(out, 'Bar ' + name + '.png')
  const pixels = JSON.parse(desktop('python', '-I', join(import.meta.dirname, '../window/strip.py'),
    path, x, y, w, h, k, windows ? 46 * k : width / 3))
  assert.ok(readFileSync(path).length > 150, 'the desktop picture')
  assert.equal(pixels.length, 3, name + ' has all three buttons: ' + str(pixels))
  if (mac) {
    for (const [i, [left, top]] of pixels.entries()) {
      assert.ok(Math.abs(left - (20 + 20 * i)) <= 3, 'the horizontal centre in points: ' + left)
      assert.ok(Math.abs(top - h / k / 2) <= 1, 'the vertical centre in points: ' + top + ' of ' + h / k)
    }
    fact(name + ' has button centres ' + str(pixels) + ' in a ' + Math.round(h / k) + ' point bar.')
  } else {
    // Glass on Linux blurs the whole bar behind a dialog, including its symbols.
    if (windows || !name.includes('dialog')) {
      for (const [lo, hi] of pixels) assert.ok(hi - lo > 24, name + ' has visible ink: ' + str(pixels))
    }
    fact(name + ' has three controls in a ' + Math.round(h / k) + ' pixel bar.')
  }
  return pixels
}

async function choose(t, label) {
  await t.key(',', { ctrl: true })
  await t.click('.skin', label)
  await t.until(`document.documentElement.dataset.theme === "${label.toLowerCase()}"`, 'the new theme')
  await t.key('Escape')
  await t.until('!!document.querySelector(".start textarea")', 'back to the chat')
}

async function ready(t) {
  await t.wait(() => t.w.outside().includes('Window shown.'), 'a visible window')
  await t.until('!!document.querySelector(".start textarea")', 'a new chat')
  const [x, y] = await area(t)
  await hand(t, ['move', x + 300, y + 230])
}

export default [
  ['The system buttons follow the theme, text and zoom', async t => {
    await ready(t)
    const base = await scale(t)
    for (const zoom of [1, 1.3]) {
      if (zoom > 1) {
        for (let i = 0; i < 3; i++) await t.key('=', { ctrl: true })
        await t.until(`Math.abs(devicePixelRatio - ${base * zoom}) < .001`, 'the larger window zoom')
      }
      for (const theme of ['Dark', 'Light']) {
        await choose(t, theme)
        const buttons = await picture(t, theme + ' ' + zoom * 100, zoom)
        await t.key('p', { ctrl: true })
        await t.until('!!document.querySelector(".scrim .find")', 'the search dialog')
        const dim = await picture(t, theme + ' dialog ' + zoom * 100, zoom)
        if (!mac) assert.notDeepEqual(dim, buttons, 'the glass over a dialog shades the buttons')
        await t.key('Escape')
        await t.until('!document.querySelector(".scrim")', 'the dialog closes')
      }
    }
    await t.key(',', { ctrl: true })
    await t.click('[role=tab]', 'Text and layout')
    await t.click('button', 'Text size,')
    await t.click('.menu button', '16')
    await t.click('button', 'Right')
    await t.key('Escape')
    await t.until('!!document.querySelector("[data-side=right] .start textarea")', 'sidebar on the right')
    assert.ok(await title(t) > 48)
    await picture(t, 'Right with larger text 130', 1.3)
  }, options],

  ['System colours and high contrast reach the bar', async t => {
    await ready(t)
    for (const theme of ['dark', 'light']) {
      const system = forced => t.main.send('Emulation.setEmulatedMedia', { features: [
        { name: 'prefers-color-scheme', value: theme }, { name: 'forced-colors', value: forced },
      ] })
      await system('none')
      await t.until(`document.documentElement.dataset.theme === '${theme}'`, 'new system colours')
      const plain = await picture(t, 'System ' + theme)
      await system('active')
      await t.until('matchMedia("(forced-colors: active)").matches', 'forced colours')
      const forced = await picture(t, 'Contrast ' + theme)
      if (!mac) assert.notDeepEqual(forced, plain, 'the buttons use the system palette')
    }
    await t.main.send('Emulation.setEmulatedMedia', { features: [] })
  }, options],
]
