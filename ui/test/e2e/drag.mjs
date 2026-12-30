import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { area, click, hand, mac, scale, win32 } from '../window/desktop.mjs'
import { assert, fact, str, windows } from './lib.mjs'

const options = {
  env: { JETTO_POS: undefined },
  seed: ({ data }) => writeFileSync(join(data, 'window.json'), str({ x: 72, y: 96, width: 880, height: 510, maximised: false })),
}
async function ready(t) {
  await t.wait(() => t.w.outside().includes('Window shown.'), 'the visible frame')
  await t.until('!!document.querySelector(".start textarea")', 'the new chat')
}

// Locate a genuinely free part of whatever title the page has now.
async function point(t) {
  const [left, top] = await area(t)
  const spot = await t.run(() => {
    const title = document.querySelector('.title'), box = title.getBoundingClientRect()
    for (let x = Math.round(box.right - 180); x > box.left + 100; x -= 5) {
      const y = Math.round(box.height / 2), el = document.elementFromPoint(x, y)
      if (el?.matches('header.title, .title-l')) return [x * devicePixelRatio, y * devicePixelRatio]
    }
  })
  assert.ok(spot, 'part of the title can be dragged')
  return [left + Math.round(spot[0]), top + Math.round(spot[1])]
}

export default [
  ['The title bar moves the window and double click restores it', async t => {
    await ready(t)
    const [left, top, w, h] = await area(t), [x, y] = await point(t)
    if (windows) assert.equal(win32(t, 'hit', x, y), 2, 'HTCAPTION')
    await hand(t, ['move', x, y], ['down', x, y], ...[8, 18, 38, 58, 78].map(d => ['drag', x + d, y + d / 2]), ['up', x + 78, y + 39])
    await t.wait(async () => {
      const [a, b] = await area(t)
      return a > left + 48 && b > top + 20
    }, 'the window follows the pointer')
    assert.deepEqual((await area(t)).slice(2), [w, h])
    await click(t, ...await point(t), true)
    await t.until('innerHeight > 530', 'the first double click enlarges the window')
    await click(t, ...await point(t), true)
    await t.until('innerWidth === 880 && innerHeight === 510', 'the second restores the window')
    const moved = await area(t)
    await t.w.again({ close: true })
    await t.wait(() => t.w.outside().split('Window shown.').length === 3, 'the moved window on reopening')
    assert.deepEqual(await area(t), moved)
    fact('A native drag moved the window. Both double clicks worked and the new corner survived closing.')
  }, options],

  ['A press on the title dismisses a menu and a double click on a task renames it', async t => {
    await ready(t)
    await t.say('say: the answer')
    await t.until('!!document.querySelector(".title h1") && !document.querySelector(".send.stop")', 'the title of a chat')
    await t.click('button', 'More for this task')
    await t.until('!!document.querySelector(".menu")', 'the task menu')
    const [x, y] = await point(t)
    await t.run(() => {
      document.addEventListener('pointerdown', e => { window.pressed = e.target.hasAttribute('data-tauri-drag-region') }, { once: true, capture: true })
    })
    try {
      await hand(t, ['move', x, y], ['down', x, y])
      await t.until('window.pressed && !document.querySelector(".menu")', 'the page closes its menu on press, before release')
    } finally { await hand(t, ['up', x, y]) }
    assert.ok(await t.run('document.activeElement.matches(\'button[aria-label="More for this task"], textarea\')'), 'focus came back')
    const [left, top] = await area(t), k = await scale(t)
    const [a, b] = await t.run(() => {
      const r = document.querySelector('.title h1').getBoundingClientRect()
      return [r.left + r.width / 2, r.top + r.height / 2]
    })
    await click(t, left + a * k, top + b * k, true)
    await t.until('document.activeElement.matches("input.rename")', 'double click edits the name')
    assert.equal(await t.run('innerHeight'), 510)
    await t.key('Escape')
    assert.equal(await t.run('!!document.querySelector(".lights")'), mac)
  }, options],
]
