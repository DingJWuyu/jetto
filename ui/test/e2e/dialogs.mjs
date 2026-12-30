// Only on a disposable desktop. The active file chooser must belong to this launch.
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { chord, desktop, mac, win32 } from '../window/desktop.mjs'
import { assert, fact, sleep, str, windows } from './lib.mjs'
import { answered, drawn, makePng, readPng, sees } from './things.mjs'

const visible = { env: { JETTO_POS: undefined } }

async function ready(t) {
  await t.wait(() => t.w.outside().includes('Window shown.'), 'the window on screen')
  await t.until('document.activeElement === document.querySelector(".start textarea")', 'the first composer')
  await t.main.send('Emulation.setFocusEmulationEnabled', { enabled: false })
  await t.until('document.hasFocus()', 'the window has focus')
}

const active = () => Number(desktop('xdotool', 'getactivewindow'))

function dialog(t, parent, from) {
  if (mac) return t.w.outside().slice(from).includes('Sheet on this window.')
  if (windows) return win32(t, 'dialog')
  try {
    const id = active()
    if (!id || id === parent) return false
    const transient = desktop('xprop', '-id', id, 'WM_TRANSIENT_FOR')
    return Number(transient.match(/0x[0-9a-f]+/i)?.[0]) === parent
  } catch { return false } // Openbox can briefly have no active window.
}

function escape(t) {
  if (windows) return win32(t, 'menu', 'Escape')
  if (!mac) return desktop('xdotool', 'key', 'Escape')
  desktop('/usr/bin/osascript', '-l', 'JavaScript', '-e', `ObjC.import('CoreGraphics')
    for (const down of [true, false]) {
      $.CGEventPost(0, $.CGEventCreateKeyboardEvent($(), 53, down))
      delay(0.04)
    }`)
}

export default [
  ['The system asks this window for a folder, files and a place to save', async t => {
    await ready(t)
    const parent = windows || mac ? null : active()
    for (const [name, args, expected] of [['pick_folder', null, null], ['pick_files', null, []], ['save_as', { name: 'Garden.md' }, null]]) {
      const from = t.w.outside().length
      await t.run((name, args) => {
        window.chosen = 'waiting'
        const result = args ? window.jetto.call(name, args) : window.jetto.call(name)
        result.then(v => { window.chosen = v }, () => { window.chosen = 'failed' })
      }, name, args)
      await t.wait(() => dialog(t, parent, from), 'the system dialog on this window for ' + name)
      // The Mac reports the sheet at the start of its animation. On Windows the shell can still
      // be moving focus into the file list after showing Cancel. An early Escape can be lost.
      if (mac || windows) await sleep(450)
      if (windows) assert.ok(win32(t, 'dialog'), 'the dialog still owns the keyboard')
      escape(t)
      await t.until('window.chosen !== "waiting"', 'Escape closes ' + name)
      assert.deepEqual(await t.run('window.chosen'), expected)
      await t.until('document.hasFocus()', 'the window has focus again')
      fact(name + ' opened on this window. Escape returned ' + str(expected) + '.')
    }
  }, visible],

  ['Paste a picture from the system clipboard and send it', async t => {
    await ready(t)
    const colour = [40, 125, 170]
    await t.run(async data => {
      const bytes = Uint8Array.from(atob(data), c => c.charCodeAt(0))
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': new Blob([bytes], { type: 'image/png' }) })])
    }, makePng(130, 90, colour).toString('base64'))
    chord(t, 'v')
    await t.until('document.querySelector(".box .chip img")?.naturalWidth === 130', 'the pasted picture in the draft')
    await t.say('say: The blue lake.')
    await answered(t, /The blue lake/, 1)
    await sees(t, 'The blue lake.', '[data-chat] .md p')
    await drawn(t, '[data-chat] .chip img', [colour], 'the pasted picture in the message', 0.5)
    const { task, data: { files } } = t.events().find(e => e.type === 'message.user')
    assert.equal(files.length, 1)
    assert.equal(dirname(dirname(files[0])), join(t.data, 'files'))
    assert.ok(readFileSync(dirname(files[0]) + '.task', 'utf8').split(/\r?\n/).includes(task))
    const { w, h, at } = readPng(readFileSync(files[0]))
    assert.deepEqual([w, h, ...at(65, 45)], [130, 90, ...colour])
  }, visible],
]
