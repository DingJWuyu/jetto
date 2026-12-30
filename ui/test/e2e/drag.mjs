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

// Locate a genuinely free part of whatever title the page has now, with room to the right. On Windows Chromium starts a drag at
// the first move over the title, and a step of a test could already land on the button beside it.
async function point(t) {
  const [left, top] = await area(t)
  const spot = await t.run(() => {
    const title = document.querySelector('.title'), box = title.getBoundingClientRect()
    const y = Math.round(box.height / 2)
    const free = x => document.elementFromPoint(x, y)?.matches('header.title, .title-l')
    for (let x = Math.round(box.right - 180); x > box.left + 100; x -= 5) {
      if (free(x) && free(x + 20)) return [x * devicePixelRatio, y * devicePixelRatio]
    }
  })
  assert.ok(spot, 'part of the title can be dragged')
  return [left + Math.round(spot[0]), top + Math.round(spot[1])]
}

// Takes the window there and drags it by hand.
async function pull(t, x, y, what) {
  const [left, top, w, h] = await area(t)
  await hand(t, ['move', x, y], ['down', x, y], ...[8, 18, 38, 58, 78].map(d => ['drag', x + d, y + d / 2]), ['up', x + 78, y + 39])
  await t.wait(async () => {
    const [a, b] = await area(t)
    return a > left + 48 && b > top + 20
  }, 'the window follows ' + what)
  assert.deepEqual((await area(t)).slice(2), [w, h])
}

// The native buttons stay where the desktop puts them. The other three are drawn by the page.
async function button(t, name) {
  const [x, y, w] = await area(t), k = await scale(t)
  const at = mac ? { Close: 20, Minimise: 40, Maximise: 60 }[name] * k : w - { Close: 23, Maximise: 69, Minimise: 115 }[name] * k
  await click(t, x + at, y + 20 * k)
}

async function back(t) {
  await t.wait(() => t.w.outside().includes('Minimised.'), 'the window minimised')
  assert.equal(t.w.tryStart(), 0)
  await t.wait(() => t.w.outside().includes('Restored.'), 'the second start restores it')
  await t.until('document.visibilityState === "visible"', 'the page is visible')
}

export default [
  ['The title bar moves the window and double click restores it', async t => {
    await ready(t)
    const [x, y] = await point(t)
    if (windows) assert.equal(win32(t, 'hit', x, y), 2, 'HTCAPTION')
    await pull(t, x, y, 'the pointer')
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
    await t.until('!!document.querySelector(".title h1")', 'the name again')
    await pull(t, left + a * k, top + b * k, 'the name of the chat')
    assert.equal(await t.run('!!document.querySelector("input.rename")'), false)

    // The panel lies over the chat at this width. Its veil and its lists leave the title to the window.
    const free = 'getComputedStyle(document.querySelector(".title")).getPropertyValue("app-region") === "drag"'
    await t.key('p', { ctrl: true })
    await t.until('!!document.querySelector(".panel-scrim")', 'the panel over the chat')
    await pull(t, ...await point(t), 'the title beside an open panel')
    await t.key('f', { ctrl: true, shift: true })
    await t.until('!!document.querySelector(".panel [role=listbox]")', 'the search in all files')
    assert.ok(await t.run(free), 'the title can be dragged beside the search')
    await t.click('button', 'More for this task')
    await t.until('!!document.querySelector(".menu")', 'the task menu')
    assert.equal(await t.run(free), false, 'a menu gets the press')
    await t.key('Escape')
    assert.equal(await t.run('!!document.querySelector(".lights")'), mac)
  }, options],

  ['The three buttons enlarge, minimise and close the window', async t => {
    await ready(t)
    await button(t, 'Maximise')
    if (mac) {
      await t.until('!!document.querySelector(".clock") && !document.querySelector(".lights")', 'the green button fills the screen')
      await hand(t, ['move', 320, 290])
      await t.key('F11')
      await t.until('!!document.querySelector(".lights") && !document.querySelector(".clock")', 'the lights return')
    } else {
      await t.until('innerHeight > 530', 'the maximise button')
      await button(t, 'Maximise')
    }
    await t.until('innerWidth === 880 && innerHeight === 510', 'restored before minimising')
    await button(t, 'Minimise')
    await back(t)
    await button(t, 'Close')
    if (mac || windows) {
      await t.wait(() => t.w.outside().includes('Window hidden.'), 'Close hides the window')
      assert.equal(t.w.exitCode, null)
      await t.w.again({ close: true })
    } else {
      await t.wait(() => t.w.exitCode === 0, 'without a panel Close quits normally')
      await t.w.again()
    }
    await ready(t)
  }, options],

  // NSArgumentDomain supplies defaults to this process alone, leaving the runner's settings untouched.
  ...(mac ? ['Minimize', 'None', 'Maximize', 'Fill'].map(choice => [
    'A Mac double click obeys ' + choice, async t => {
      await ready(t)
      const stamp = t.w.outside().length
      await t.w.again({ close: true, args: ['-AppleActionOnDoubleClick', choice] })
      await t.wait(() => t.w.outside().slice(stamp).includes('Window shown.'), 'the new launch')
      assert.ok(t.w.outside().slice(stamp).includes('Double click ' + choice + '.'), 'AppKit read the choice')
      const original = await area(t)
      await click(t, ...await point(t), true)
      if (choice === 'Minimize') await back(t)
      else if (choice === 'None') {
        await t.run(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))))
        assert.deepEqual(await area(t), original)
        assert.ok(!t.w.outside().includes('Minimised.'))
      } else await t.until('innerHeight > 530', 'the window enlarged')
    }, options,
  ]) : []),
]
