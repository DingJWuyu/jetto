import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { desktop, mac, win32 } from '../window/desktop.mjs'
import { crash } from './crash.mjs'
import { keys, panel, touch, withPanel } from './tray.mjs'
import { assert, fact, sleep, str, windows } from './lib.mjs'
import { detach, row, start } from './windows.mjs'

// Menus of the system take a single ampersand for a keyboard shortcut and leave it out.
const first = 'Apples & pears', second = 'Bananas'
const spoken = title => title.replace('&', 'and')
async function ask(t, title) {
  await t.until('!!document.querySelector(".start textarea")', 'the next message box')
  await t.mode('Ask me')
  await t.say(`first: echo ${spoken(title)}\nsay: Finished with ${spoken(title)}.`)
  await t.until(`!!${t.find('section.card h2', 'Run this command?')}`, 'the question about ' + title)
  const task = await t.task()
  assert.ok(task)
  await t.engine('task.set', { task, title, setting: null, model: null, effort: null })
  await t.until(`document.querySelector('.title h1')?.innerText === ${str(title)}`, 'the task name')
  return task
}

async function answer(t, task, title) {
  await t.until(`document.querySelector('.nav.task.on')?.dataset.key === ${str(task)} && !!${t.find('section.card h2', 'Run this command?')}`, 'the question in ' + title)
  await sleep(700) // A question ignores clicks in its first 600 ms.
  await t.click('section.card .acts button', 'Allow once')
  await t.until(`[...document.querySelectorAll('[data-chat] .md p')].some(p => p.checkVisibility() && p.innerText.includes(${str('Finished with ' + spoken(title) + '.')}))`, 'the answer in ' + title)
  await t.until(`!${t.find('section.card h2', 'Run this command?')}`, 'the answered question left the screen')
}

async function offscreen(t) {
  const a = await ask(t, first)
  await t.key('n', { ctrl: true })
  const b = await ask(t, second)
  assert.notEqual(a, b)
  const both = () => t.w.outside().match(/^waiting 2$/gm)?.length ?? 0
  await t.wait(both, 'both tasks need an answer')
  // The same questions come back in the first list of a new window.
  const before = both()
  await t.w.again({ end: true })
  await t.wait(() => both() > before, 'both questions after a restart')
  await t.click(`.nav.task[data-key="${a}"]`)
  await answer(t, a, first)
  await t.click(`.nav.task[data-key="${b}"]`)
  await answer(t, b, second)
  const lines = readFileSync(join(t.data, 'outside.txt'), 'utf8').match(/^waiting \d+$/gm)
  assert.deepEqual(lines.slice(-3), ['waiting 2', 'waiting 1', 'waiting 0'])
}

const out = process.env.E2E_OUT ?? join(import.meta.dirname, 'out')
const linux = process.platform === 'linux'
const inspect = (address, action = '--details') => JSON.parse(desktop('/usr/bin/python3', '-I', panel, ...address, action))

// The test build saves the NativeImages it gives the shell. On Linux check the image the panel got as well.
function picture(t, name, n, details) {
  mkdirSync(out, { recursive: true })
  const file = join(out, 'Tray ' + name + '.png'), extra = []
  copyFileSync(join(t.top, 'tray.png'), file)
  const pixels = readFileSync(file)
  if (mac) {
    assert.match(t.w.outside(), /^Tray template true\.$/m)
    return pixels
  }
  if (windows) {
    const overlay = join(t.top, 'overlay.png')
    if (n) {
      extra.push(join(out, 'Overlay ' + name + '.png'))
      copyFileSync(overlay, extra[0])
    } else if (existsSync(overlay)) assert.equal(readFileSync(overlay).length, 0)
  } else {
    const size = pixels.readUInt32BE(16)
    const image = details.images.find(([w, h]) => w === size && h === size)
    assert.ok(image, 'the panel got the ' + size + ' pixel tray icon')
    extra.push(join(t.top, 'panel.argb'))
    writeFileSync(extra[0], Buffer.from(image[2], 'base64'))
  }
  const light = [...t.w.outside().matchAll(/^Icon for (light|dark) taskbar\.$/gm)].at(-1)?.[1] === 'light'
  desktop('python', '-I', join(import.meta.dirname, '../window/badge.py'), file, n, join(t.data, 'appicon.bin'), light, ...extra)
  return pixels
}

async function colours(t, address) {
  const file = join(t.data, 'appicon.bin')
  const old = await t.wait(() => existsSync(file) && readFileSync(file), 'the first icon')
  const violet = picture(t, 'Violet', 0, address && inspect(address))
  await t.key(',', { ctrl: true })
  await t.click('.orb', 'Ocean')
  await t.wait(() => !readFileSync(file).equals(old), 'the chosen colour')
  const ocean = picture(t, 'Ocean', 0, address && inspect(address))
  if (mac) assert.deepEqual(ocean, violet, 'the menu bar keeps its template shape')
  else assert.notDeepEqual(ocean, violet, 'the tray took the new colour')
  await t.key('Escape')
  return ocean
}

async function exercise(t, address, counts) {
  const plain = await colours(t, address)
  const a = await ask(t, first)
  await t.key('n', { ctrl: true })
  const b = await ask(t, second)
  await t.main.send('Emulation.setFocusEmulationEnabled', { enabled: false })
  await t.run('window.jetto.call("window", { do: "close" })')
  await t.until('document.hidden', 'the window is in the tray')
  for (const names of [[second, first], [second], []]) {
    const n = names.length, text = n === 2 ? 'Jetto: 2 tasks need you' : n ? 'Jetto: 1 task needs you' : 'Jetto'
    const labels = ['Open Jetto', 'New task', ...n ? ['', 'Needs you', ...names] : [], '', 'Quit Jetto']
    const last = what => t.w.outside().split('\n').filter(line => line.startsWith(what + ' ')).at(-1)
    await t.wait(() => last('Tray tip') === 'Tray tip ' + text + '.', text)
    if (mac) {
      assert.equal(last('Tray title'), 'Tray title ' + (n || '') + '.')
      assert.equal(last('Dock badge'), 'Dock badge ' + (n || '') + '.')
    }
    let details
    if (linux) {
      if (n === 2) {
        await t.wait(() => counts().includes(2), 'the dock heard both questions')
        await sleep(2000)
        assert.equal(counts().at(-1), 2, 'the dock still shows both questions after two seconds')
      } else await t.wait(() => counts().at(-1) === n, 'the desktop heard ' + n)
      details = inspect(address)
      assert.deepEqual(details.labels, labels)
      assert.ok(details.tip.includes(text) || details.title === text, JSON.stringify([details.tip, details.title]))
    }
    const image = picture(t, 'waiting ' + n, n, details)
    if (!n || mac) assert.deepEqual(image, plain)
    else assert.notDeepEqual(image, plain)
    if (linux) {
      if (n) assert.deepEqual(inspect(address, names.at(-1)), labels)
    } else {
      const at = t.w.outside().length
      await touch(t, 'menu', ' waiting ' + n)
      const given = labels.map(label => label.replace('&', '&&'))
      await t.wait(() => t.w.outside().slice(at).includes('Tray menu ' + str(given) + '.'), 'the names in the native tray menu')
      // Choose the last waiting task, just above Quit, or dismiss the empty menu.
      if (windows) win32(t, 'menu', ...n ? ['End', 'Up', 'Enter'] : ['Escape'])
      else keys(...n ? [n === 2 ? 0 : 11, 36] : [53])
    }
    if (n) {
      await t.until('!document.hidden && document.hasFocus()', 'the selected question came forward')
      await answer(t, n === 2 ? a : b, names.at(-1))
    }
  }
  if (linux) assert.deepEqual(counts(), [1, 2, 1, 0])
  if (windows) assert.equal(readFileSync(join(t.top, 'overlay.png')).length, 0)
  fact('The tray showed both names, then one, then neither. Each menu choice opened the right question.')
}

async function system(t) {
  if (!linux) return exercise(t)
  await withPanel(t, async (registered, counts) => {
    await t.w.again({ end: true })
    await exercise(t, await registered(), counts)
  })
}

// The interface gave up after its fourth crash, but the agent goes on and then needs an answer.
async function behind(t) {
  const gate = join(t.data, 'wait-for-desk')
  await t.until('!!document.querySelector(".start textarea")', 'the first message box')
  writeFileSync(gate, '')
  await t.mode('Ask me')
  await t.say('first: echo apple\nsay: The apple is red.')
  await t.wait(() => t.events().some(e => e.type === 'turn.started'), 'the agent at work')
  for (let n = 1; n <= 4; n++) await crash(t, n)
  assert.doesNotMatch(t.w.outside(), /^waiting 1$/m)
  rmSync(gate)
  await t.wait(() => /^waiting 1$/m.test(t.w.outside()), 'the tray counts the question behind the plain page')
  const alerts = () => t.w.outside().split('\n').filter(line => line.startsWith('tell '))
  const before = alerts()
  assert.equal(before.length, 1)
  assert.match(before[0], /<text>echo apple<\/text>.*arguments="allow\|/)
  await t.w.again()
  await t.click('.nav.task')
  await t.until(`!!${t.find('section.card h2', 'Run this command?')}`, 'the question in the new window')
  assert.deepEqual(alerts(), before)
}

// Each window has its own button in the taskbar. The main window can be in the tray while a chat keeps the only one.
async function everywhere(t) {
  const a = await start(t, 'Apple.'), b = await start(t, 'A pear.')
  await detach(t, b)
  await t.click('aside[aria-label=Tasks] .nav', 'New task')
  await t.until('!!document.querySelector(".start textarea")', 'the next message box')
  const gate = join(t.data, 'wait-for-desk'), turns = () => t.events().filter(e => e.type === 'turn.started').length, before = turns()
  writeFileSync(gate, '')
  await t.mode('Ask me')
  await t.say('first: echo plum\nsay: The plum is blue.')
  await t.wait(() => turns() > before, 'the agent at work')
  const c = await t.wait(() => t.task(), 'its task')
  let at = 0
  const from = () => { at = t.w.outside().length }
  const numbers = async (...given) => {
    const seen = () => [...t.w.outside().slice(at).matchAll(/^Number (\d+ on \d+)\.$/gm)].map(m => m[1])
    await t.wait(() => seen().length >= given.length, 'the number on each window')
    assert.deepEqual(seen(), given)
  }
  from()
  await t.run('window.jetto.call("window", { do: "close" })')
  await t.wait(() => t.w.outside().slice(at).includes('Window hidden.'), 'the main window in the tray')
  rmSync(gate)
  await numbers('1 on 1', '1 on 2')
  from()
  assert.equal(t.w.tryStart(), 0)
  await numbers('1 on 1')
  await t.click(row(a))
  await t.until(`document.querySelector('.nav.task.on')?.dataset.key === ${str(a)}`, 'the first chat')
  from()
  await detach(t, a)
  await numbers('1 on 3')
  await t.click(row(c))
  from()
  await t.until(`!!${t.find('section.card h2', 'Run this command?')}`, 'the question')
  await sleep(700) // A question ignores clicks in its first 600 ms.
  await t.click('section.card .acts button', 'Allow once')
  await numbers('0 on 1', '0 on 2', '0 on 3')
}

export default [
  ['Two waiting tasks survive a window restart and clear as each question is answered', offscreen],
  ['A question behind the plain page still counts in the tray', behind, { env: { JETTO_FAKE_COMMAND_GATE: '1' } }],
  ['The tray follows the chosen colour and opens both waiting tasks by name', system, { env: { JETTO_POS: undefined } }],
  ...(windows ? [['Every window has the number of waiting tasks in the taskbar', everywhere, { env: { JETTO_POS: undefined, JETTO_FAKE_COMMAND_GATE: '1' } }]] : []),
]
