// Measure and save the real title bar, including the parts the page cannot draw.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { area, click, desktop, hand, mac, scale, win32 } from '../window/desktop.mjs'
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
      assert.ok(Math.abs(top - Math.round(h / k) / 2) <= .5, 'the vertical centre in points: ' + top + ' of ' + h / k)
    }
    const free = await t.run((points, zoom) => points.every(([x, y]) => {
      const el = document.elementFromPoint(x / zoom, y / zoom)
      return el && !el.closest('button, a, input, h1, svg')
    }), pixels, zoom)
    assert.ok(free, name + ' has no page control under the lights')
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
  ...(mac ? [1100, 620].map(width => [
    'The Mac buttons keep their corner at ' + width + ' points', async t => {
      await ready(t)
      const look = (state, zoom) => picture(t, width + ' ' + state, zoom)
      await look('start')
      const side = '!!document.querySelector("aside.side")', was = await t.run(side)
      await t.key('b', { ctrl: true })
      await t.until(`${side} !== ${was}`, 'the sidebar changed')
      await look('sidebar')
      await t.key('b', { ctrl: true })
      await t.until(`${side} === ${was}`, 'the sidebar as it was')
      for (let i = 0; i < 2; i++) await t.key('=', { ctrl: true })
      await t.until('Number(localStorage.getItem("zoom")) === 1.2', '120%')
      await look('zoom', 1.2)
      await t.key('0', { ctrl: true })
      await t.until('Number(localStorage.getItem("zoom")) === 1', 'back at 100%')
      await t.say('say: the answer')
      await t.until('!!document.querySelector(".title h1")', 'the title changed')
      await look('chat')
      await t.key('F11')
      await t.until('!!document.querySelector(".clock") && !document.querySelector(".lights, .lit")', 'the full screen bar')
      await t.key('F11')
      await t.until(`!!document.querySelector(".lights") && innerWidth === ${width}`, 'the free corner after full screen')
      await look('after full screen')
    }, { env: options.env, seed: ({ data }) => writeFileSync(join(data, 'window.json'), str({ x: 20, y: 60, width, height: 640, maximised: false })) },
  ]) : []),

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

  ...(windows ? [[
    'The button of a right sidebar stays beside the system buttons', async t => {
      await ready(t)
      await t.key(',', { ctrl: true })
      await t.click('[role=tab]', 'Text and layout')
      await t.click('button', 'Right')
      await t.key('Escape')
      await t.until('!!document.querySelector("[data-side=right] .start textarea")', 'sidebar on the right')
      for (let i = 0; i < 4; i++) await t.key('-', { ctrl: true })
      await t.until('Number(localStorage.getItem("zoom")) === 0.6 && !!document.querySelector(".side-t button")', 'the smallest zoom')
      await paint(t)
      const [x, y] = await area(t), [a, b] = await t.run(() => {
        const r = document.querySelector('.side-t button').getBoundingClientRect()
        return [(r.left + r.width / 2) * devicePixelRatio, (r.top + r.height / 2) * devicePixelRatio]
      })
      assert.equal(win32(t, 'hit', Math.round(x + a), Math.round(y + b)), 1, 'HTCLIENT: the page gets this press')
      const under = await t.run(() => {
        const free = innerWidth - document.querySelector('.side-t .wins').getBoundingClientRect().width
        return [...document.querySelectorAll('.side-t > :not(.wins)')].map(e => e.getBoundingClientRect())
          .filter(r => r.width && r.right > free + 0.5).length
      })
      assert.equal(under, 0, 'nothing of the sidebar lies under them')
      await picture(t, 'Right at 60', 0.6)
    }, { env: options.env, seed: ({ data }) => writeFileSync(join(data, 'window.json'), str({ x: 32, y: 86, width: 500, height: 475, maximised: false })) },
  ]] : []),

  ['The buttons of a dialog in a low window get their own presses', async t => {
    await ready(t)
    const middle = async (label) => {
      await paint(t)
      const [x, y] = await area(t), [a, b] = await t.run(`(() => {
        const r = ${t.find('.dialog button', label)}.getBoundingClientRect()
        return [(r.left + r.width / 2) * devicePixelRatio, (r.top + r.height / 2) * devicePixelRatio]
      })()`)
      return [Math.round(x + a), Math.round(y + b)]
    }
    for (const zoom of [1, 1.3]) {
      if (zoom > 1) {
        for (let i = 0; i < 3; i++) await t.key('=', { ctrl: true })
        await t.until('Number(localStorage.getItem("zoom")) === 1.3', '130%')
      }
      for (const [keys, dialog, label] of [['p', '.find', 'Clear'], ['/', '.shortcuts', 'Close, Esc']]) {
        await t.key(keys, { ctrl: true })
        await t.until(`!!document.querySelector(".scrim ${dialog} input")`, dialog)
        await t.run(`document.querySelector("${dialog} input").focus()`)
        await t.main.type('word')
        await t.until(`!!${t.find('.dialog button', label)}`, label)
        const at = await middle(label)
        if (windows) assert.equal(win32(t, 'hit', ...at), 1, 'HTCLIENT: the page gets the press on ' + label)
        await click(t, ...at)
        await t.until(`!document.querySelector("${dialog} input")?.value`, label + ' was pressed')
        assert.ok(!t.w.outside().includes('Minimised.'), 'the window stays')
        await t.key('Escape')
        await t.until('!document.querySelector(".scrim")', 'the dialog closes')
      }
    }
  }, { env: options.env, seed: ({ data }) => writeFileSync(join(data, 'window.json'), str({ x: 32, y: 86, width: 800, height: 500, maximised: false })) }],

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
    await choose(t, 'Dark')
    const normal = await picture(t, 'Normal contrast')
    await t.key(',', { ctrl: true })
    await t.click('[role=tab]', 'Text and layout')
    await t.click('[aria-label="Contrast"] button', 'High')
    await t.until('document.documentElement.dataset.contrast === "high"', 'high contrast in Settings')
    await t.key('Escape')
    await t.until('!!document.querySelector(".start textarea")', 'back to the chat')
    const high = await picture(t, 'High contrast')
    if (!mac) assert.notDeepEqual(high, normal, 'the symbols follow the contrast chosen in Settings')
    await t.say('say: the answer')
    await t.until('!!document.querySelector(".title h1") && !document.querySelector(".send.stop")', 'the title in a chat')
    const chat = await picture(t, 'Chat')
    await t.key('p', { ctrl: true })
    await t.until('!!document.querySelector(".panel-scrim")', 'a panel below the bar')
    const panel = await picture(t, 'Chat with panel')
    // The panel casts a shadow on the background. The light strokes on the dark bar stay as bright.
    if (!mac) assert.deepEqual(panel.map(p => p[1]), chat.map(p => p[1]), 'a panel leaves the symbols uncovered')
  }, options],
]
