// These flows move the pointer and use the system tray. They need a disposable desktop.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { area, desktop, hand, mac, scale, win32 } from '../window/desktop.mjs'
import { assert, fact, str, windows } from './lib.mjs'
import { sees } from './things.mjs'
import { keys, panel, touch, withPanel } from './tray.mjs'
import { box, choice, close, closed, detach, kept, own, row, start, windows as ask } from './windows.mjs'

const linux = process.platform === 'linux'
const wayland = linux && !process.env.DISPLAY && !!process.env.WAYLAND_DISPLAY
const options = {
  env: { JETTO_POS: undefined },
  seed: t => writeFileSync(join(t.data, 'window.json'), str({ x: 72, y: 96, width: 880, height: 510, maximised: false })),
}

// The corner in windows.json is in screen pixels. The size is the page size, in unscaled units.
const bounds = t => t.run(() => [Math.round(screenX * devicePixelRatio), Math.round(screenY * devicePixelRatio), innerWidth, innerHeight])
async function at(t, expected) {
  const found = await t.wait(async () => {
    const actual = await bounds(t)
    if (actual.every((n, i) => Math.abs(n - expected[i]) <= (i < 2 ? 1 : 0))) return actual
  }, 'the chat at ' + str(expected))
  fact('The chat opened at ' + str(found) + '.')
}

// A failure can be in the box itself, the shared profile, or the handover on Quit.
async function draft(main, chat, id, text, when) {
  try {
    await chat.until(box + ' === ' + str(text), when)
    assert.equal(await chat.run('localStorage.getItem("first-start")'), 'yes')
  }
  catch (error) {
    const state = t => t.run((id, text) => ({
      saved: localStorage.getItem('draft:' + id) === JSON.stringify(text),
      drafts: Object.keys(localStorage).filter(k => k.startsWith('draft:')).length,
      marked: localStorage.getItem('first-start') === 'yes',
      entries: localStorage.length,
      boxes: [...document.querySelectorAll('.box textarea')].map(e => e.value.length),
    }), id, text)
    fact(when + ' in the main window ' + str(await state(main)) + ' and the chat ' + str(await state(chat)))
    await chat.shot(when)
    throw error
  }
}

async function place(t) {
  const first = await start(t, 'One.'), second = await start(t, 'Two.')
  const b = await detach(t, second)
  await t.click(row(first))
  await t.until(`!!document.querySelector('${row(first)}.on')`, 'the first chat')
  const a = await detach(t, first)
  await t.run('localStorage.setItem("first-start", "yes")')
  await a.say('A draft on the left', { send: false })
  await b.say('A draft on the right', { send: false })
  // Give the two chats distinct places that fit even on the smallest runner.
  const left = { x: 40, y: 90, width: 640, height: 460, maximised: false }
  const right = { x: 210, y: 150, width: 710, height: 510, maximised: false }
  const put = list => writeFileSync(join(t.data, 'windows.json'), str(list))
  await t.w.again({ close: true, before() {
    const list = kept(t)
    assert.deepEqual(list.map(w => w.task), [second, first])
    for (const w of list) w.kept = w.task === first ? left : right
    put(list)
  } })
  const again = await own(t, first), other = await own(t, second)
  await at(again, [40, 90, 640, 460])
  await at(other, [210, 150, 710, 510])
  await draft(t, again, first, 'A draft on the left', 'The left draft after Quit')
  await draft(t, other, second, 'A draft on the right', 'The right draft after Quit')
  await choice(again, 'Make narrow')
  await again.until('innerWidth === 480', 'the narrow chat')
  await choice(again, 'Stay on top')
  await t.wait(() => kept(t).some(w => w.task === first && w.top && w.wide === 640), 'the pin and the old width')
  const narrow = await bounds(again)
  await t.w.again({ close: true })
  const third = await own(t, first), fourth = await own(t, second)
  await at(third, narrow)
  await at(fourth, [210, 150, 710, 510])
  await draft(t, third, first, 'A draft on the left', 'The left draft after narrowing')
  await draft(t, fourth, second, 'A draft on the right', 'The right draft after narrowing')
  assert.deepEqual((await ask(t, { do: 'list' })).find(w => w.task === first), { task: first, narrow: true, top: true })
  await choice(third, 'Make wide')
  await third.until('innerWidth === 640', 'the old width after restart')
  await t.w.again({ close: true, before() {
    const list = kept(t)
    Object.assign(list.find(w => w.task === second).kept, { x: -32000, y: -32000 })
    put(list)
  } })
  const rescued = await own(t, second)
  await rescued.until('innerWidth === 710 && innerHeight === 510 && screenX >= 0 && screenY >= 0 && screenX + 160 <= screen.width && screenY + 40 <= screen.height', 'a reachable title bar on the remaining screen')
  await draft(t, rescued, second, 'A draft on the right', 'The draft after the screen went away')
  await draft(t, await own(t, first), first, 'A draft on the left', 'The other draft after the screen went away')
  const reachable = await bounds(rescued)
  fact('After the screen went away the second chat opened at ' + str(reachable) + '.')
  await t.w.again({ close: true })
  const back = await own(t, second)
  await at(back, reachable)
  await draft(t, back, second, 'A draft on the right', 'The draft after reopening on the remaining screen')
  await draft(t, await own(t, first), first, 'A draft on the left', 'The other draft on the remaining screen')
}

async function drag(t) {
  const id = await start(t, 'Dragged out.')
  await t.until('document.documentElement.hasAttribute("data-parts")', 'the sidebar is ready for a drag')
  const [left, top] = await area(t), k = await scale(t)
  const [cx, cy] = await t.run(selector => {
    const r = document.querySelector(selector).getBoundingClientRect()
    return [r.x + r.width / 2, r.y + r.height / 2]
  }, row(id))
  const x = left + Math.round(cx * k), y = top + Math.round(cy * k)
  const to = [Math.round(175 * k), Math.round(55 * k)]
  assert.ok(to[1] < top)
  try {
    await hand(t, ['move', x, y], ['down', x, y], ['drag', x + 15, y], ['drag', x + 28, y])
    await t.until('!!document.querySelector(".dc-held")', 'the pointer holds the chat')
    await hand(t, ['drag', ...to])
    await sees(t, 'in its own window', '.dc-held')
  } finally { await hand(t, ['up', ...to]) }
  const chat = await own(t, id)
  const [a, b] = await bounds(chat)
  fact('The pointer let go at ' + str(to) + ' and the chat opened at ' + str([a, b]) + '.')
  assert.ok(Math.abs(to[0] - a - 120 * k) <= 1 && Math.abs(to[1] - b - 20 * k) <= 1)
  await t.until(`!!document.querySelector('${row(id)} [aria-label="In its own window"]')`, 'the sidebar agrees')
}

async function menu(t, address) {
  const id = await start(t, 'At the tray.'), chat = await detach(t, id)
  await chat.say('Keep the draft', { send: false })
  for (const page of [t, chat]) await page.main.send('Emulation.setFocusEmulationEnabled', { enabled: false })
  await chat.run('window.jetto.call("window", { do: "minimise" })')
  await chat.until('document.hidden', 'the chat is minimised')
  await chat.run(() => {
    window.framesWhileHidden = 0
    const count = () => {
      if (!document.hidden) return
      window.framesWhileHidden++
      requestAnimationFrame(count)
    }
    requestAnimationFrame(count)
  })
  await t.until('!document.hidden', 'the main page is visible behind the minimised chat')
  await t.run(() => new Promise(resolve => {
    let frames = 0
    const count = () => ++frames === 12 ? resolve(true) : requestAnimationFrame(count)
    requestAnimationFrame(count)
  }))
  assert.ok(await chat.run('window.framesWhileHidden <= 2'), 'the minimised chat stopped drawing while the main page drew twelve frames')
  await close(t)
  await t.until('document.hidden', 'the main window is in the tray')
  const names = ['Open Jetto', 'New task', 'All windows to the front', 'Put all chats back', '', 'Quit Jetto']
  for (const i of [2, 3]) {
    if (linux) {
      const labels = JSON.parse(desktop('/usr/bin/python3', '-I', panel, ...address, names[i]))
      assert.deepEqual(labels, names)
    } else {
      const at = t.w.outside().length
      await touch(t, 'menu', ' with chats ' + i)
      await t.wait(() => t.w.outside().slice(at).includes('Tray menu ' + str(names) + '.'), 'both chat entries in the native menu')
      if (windows) win32(t, 'menu', 'Home', ...Array(i).fill('Down'), 'Enter')
      else keys(i === 2 ? 0 : 35, 36) // A or P, then Return.
    }
    if (i === 2) {
      await t.until('!document.hidden', 'the main window came back')
      await chat.until('!document.hidden', 'the minimised window came back')
    }
  }
  await closed(t, chat, id)
  await t.click(row(id))
  await t.until(box + ' === "Keep the draft"', 'the draft after Put all chats back')
}

async function tray(t) {
  if (!linux) return menu(t)
  await withPanel(t, async registered => {
    await t.w.again({ end: true })
    await menu(t, await registered())
  })
}

async function weston(t) {
  const id = await start(t, 'Under Wayland.'), chat = await detach(t, id)
  await chat.say('On this desktop', { send: false })
  await choice(chat, 'Stay on top')
  await sees(chat, 'This desktop doesn’t let a window stay on top by itself.', '.toast')
  assert.deepEqual(await ask(t, { do: 'list' }), [{ task: id, top: false, narrow: false }])
  await t.w.again({ close: true, before() {
    // A place and a pin saved in an earlier X11 session stay there for the next one.
    const list = kept(t)
    list[0].top = true
    Object.assign(list[0].kept, { x: 75, y: 100 })
    writeFileSync(join(t.data, 'windows.json'), str(list))
  } })
  const again = await own(t, id)
  await again.until(box + ' === "On this desktop"', 'the draft came back under Wayland')
  assert.deepEqual(await ask(t, { do: 'list' }), [{ task: id, top: false, narrow: false }])
  const [saved] = kept(t)
  assert.deepEqual([saved.top, saved.kept.x, saved.kept.y], [true, 75, 100])
  await close(again)
  await closed(t, again, id)
  await t.click(row(id))
  await t.until(box + ' === "On this desktop"', 'the draft after Close')
}

export default wayland ? [
  ['Wayland places a chat and restores its draft on restart', weston, options],
] : [
  ['Two chat windows come back at their place and size even after a screen goes away', place, options],
  ...mac ? [] : [['Dragging a sidebar chat outside puts its title under the pointer', drag, options]],
  ['The tray brings both windows forward and puts the chat back with its draft', tray, options],
]
