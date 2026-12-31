// The disposable desktop has a clipboard of its own.
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chord, mac } from '../window/desktop.mjs'
import { correct } from './spelling.mjs'
import { assert, str } from './lib.mjs'
import { drawn, makePng, sees, still } from './things.mjs'

const visible = { env: { JETTO_POS: undefined } }
const box = 'document.querySelector(".start textarea")'
const has = (t, text) => t.until(`${box}?.value === ${str(text)}`, 'the draft ' + str(text))

async function ready(t) {
  await t.until(`document.activeElement === ${box}`, 'the first composer')
  await t.main.send('Emulation.setFocusEmulationEnabled', { enabled: false })
  await t.until('document.hasFocus()', 'the window has focus')
  await still(t)
}

async function menu(t, what, selector = '.start textarea') {
  const at = await t.run(selector => {
    const el = document.querySelector(selector), r = el.getBoundingClientRect()
    return [r.left + parseFloat(getComputedStyle(el).paddingLeft) + 8, r.top + r.height / 2]
  }, selector)
  await t.main.right(...at)
  await t.until('document.querySelectorAll(".menu").length === 1', 'one menu')
  if (what) {
    await t.click('.menu .mi', what)
    await t.until('!document.querySelector(".menu")', 'the menu closed after ' + what)
  }
}

export default [
  ['One text menu copies, cuts, selects all and pastes text and a picture', async t => {
    await ready(t)
    await t.main.type('Blue lake')
    await has(t, 'Blue lake')
    await t.run(`${box}.setSelectionRange(0, 4)`)
    await menu(t)
    const keys = await t.run(`[...document.querySelectorAll('.menu .mi-r')].map(e => e.textContent)`)
    for (const key of ['C', 'X', 'V', 'A']) assert.ok(keys.includes((mac ? 'Cmd ' : 'Ctrl ') + key), str(keys))
    await t.shot('One text menu')
    await t.click('.menu .mi', 'Copy')
    const copied = text => t.wait(async () => await t.run('navigator.clipboard.readText()') === text, 'the clipboard has ' + text)
    await copied('Blue')
    await has(t, 'Blue lake')
    await menu(t, 'Select all')
    await t.until(`${box}.selectionStart === 0 && ${box}.selectionEnd === 9`, 'both words selected')
    await menu(t, 'Cut')
    await copied('Blue lake')
    await has(t, '')
    await menu(t, 'Paste')
    await has(t, 'Blue lake')

    const colour = [45, 110, 168]
    await t.run(async data => {
      const bytes = Uint8Array.from(atob(data), c => c.charCodeAt(0))
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': new Blob([bytes], { type: 'image/png' }) })])
    }, makePng(130, 90, colour).toString('base64'))
    await menu(t, 'Paste')
    await t.until('document.querySelector(".box .chip img")?.naturalWidth === 130', 'the pasted picture')
    await drawn(t, '.box .chip img', [colour], 'the blue picture', 0.5)
    await has(t, 'Blue lake')
    await still(t)
    await menu(t)
    const elsewhere = await t.run(() => {
      const r = document.querySelector('.start h1').getBoundingClientRect()
      return [r.left + r.width / 2, r.top + r.height / 2]
    })
    await t.main.right(...elsewhere)
    await t.until('!document.querySelector(".menu")', 'the second right click closed the menu')
    await t.shot('The draft after the second right click')

    // Force the second right click to arrive before Chromium's spelling answer.
    const again = await t.run(() => {
      const stop = window.jetto.on('jetto-spelling', () => { stop(); window.answered = true })
      window.addEventListener('contextmenu', () => {
        const h = document.querySelector('.start h1'), r = h.getBoundingClientRect()
        h.dispatchEvent(new MouseEvent('contextmenu', { clientX: r.x + 5, clientY: r.y + 5, bubbles: true, cancelable: true }))
      }, { once: true })
      const r = document.querySelector('.start textarea').getBoundingClientRect()
      return [r.x + 8, r.y + r.height / 2]
    })
    await t.main.right(...again)
    await t.until('window.answered', 'the late spelling answer')
    await t.run(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)))))
    assert.equal(await t.run('document.querySelectorAll(".menu").length'), 0, 'a late spelling answer cannot reopen a menu')
    assert.equal(t.events().length, 0)
    assert.doesNotMatch(t.w.outside(), /Dictionary (ready|missing):/, 'no matching spelling language')
  }, { env: { ...visible.env, JETTO_TEST_LANGUAGES: 'zz-ZZ' } }],

  ...process.platform !== 'linux' || process.env.WAYLAND_DISPLAY ? [] : [['On X11 a file on the clipboard needs Ctrl V and the menu keeps the draft', async t => {
    await ready(t)
    const file = join(t.top, 'Blue lake.txt'), contents = 'Here is the lake.', draft = 'Keep these words'
    writeFileSync(file, contents)
    await t.main.type(draft)
    await t.run(`${box}.select()`)
    const type = ['-selection', 'clipboard', '-target', 'text/uri-list'], uri = pathToFileURL(file).href
    // Stay in the foreground so that this test alone owns the selection and can release it.
    const owner = spawn('xclip', [...type, '-quiet', '-i'], { stdio: ['pipe', 'ignore', 'ignore'], windowsHide: true })
    await once(owner, 'spawn')
    try {
      owner.stdin.end(uri + '\r\n')
      await t.wait(() => spawnSync('xclip', [...type, '-o'], { encoding: 'utf8', windowsHide: true }).stdout?.trim() === uri, 'the file on the clipboard')
      await menu(t, 'Paste')
      await t.until(`!!document.querySelector('.toast') || ${box}.value !== ${str(draft)}`, 'the result of Paste')
      assert.equal(await t.run(`${box}.value`), draft)
      assert.deepEqual(await t.run(`[${box}.selectionStart, ${box}.selectionEnd]`), [0, draft.length])
      assert.equal(await t.run('document.querySelectorAll(".box .chip").length'), 0)
      await sees(t, 'Press Ctrl V to paste files', '.toast')
      await t.shot('The menu keeps the selection and gives the key for files')
      chord(t, 'v')
      await sees(t, 'Blue lake.txt', '.box .chip')
      await has(t, draft)
      await t.key('Enter')
      await t.wait(() => t.events().some(e => e.type === 'message.user'), 'the message with the file')
      const { text, files } = t.events().find(e => e.type === 'message.user').data
      assert.equal(text, draft)
      assert.equal(files.length, 1)
      assert.equal(readFileSync(files[0], 'utf8'), contents)
    } finally { owner.kill() }
  }, visible]],

  ['Editing the title leaves the selected draft alone', async t => {
    await ready(t)
    await t.say('say: Blue lake.')
    await t.wait(() => t.events().some(e => e.type === 'turn.done'), 'the answer')
    await t.until('!!document.querySelector(".title h1")', 'the chat')
    const draft = 'Keep this draft', title = '.title input.rename'
    await t.say(draft, { send: false })
    await still(t)
    const [x, y, name] = await t.run(() => {
      document.querySelector('.box textarea').select()
      const h = document.querySelector('.title h1'), r = h.getBoundingClientRect()
      return [r.x + r.width / 2, r.y + r.height / 2, h.innerText]
    })
    for (const clickCount of [1, 2]) for (const type of ['mousePressed', 'mouseReleased']) {
      await t.main.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount })
    }
    await t.until(`document.activeElement.matches('${title}')`, 'the title selected')
    const kept = async () => assert.equal(await t.run('document.querySelector(".box textarea").value'), draft)
    await menu(t, 'Cut', title)
    await t.wait(async () => await t.run('navigator.clipboard.readText()') === name, 'the title on the clipboard')
    await kept()
    await t.until(`document.activeElement.matches('${title}') && !document.activeElement.value`, 'the title cut')
    await t.run("navigator.clipboard.writeText('helllo ')")
    await menu(t, 'Paste', title)
    await t.until(`document.activeElement.matches('${title}') && document.activeElement.value === 'helllo '`, 'pasted into the title')
    await kept()
    const better = await correct(t, title, 'helllo', 'hello')
    await kept()
    await t.key('Enter')
    await t.until(`document.querySelector('.title h1')?.innerText === ${str(better)}`, 'the corrected title saved')
    await kept()

    // The same editor opens from the sidebar. Leave it while the clipboard is answering.
    await menu(t, 'Rename', '.nav.task.on')
    await t.until(`document.activeElement.matches('${title}')`, 'the name from the sidebar')
    await t.run(() => {
      navigator.clipboard.read = () => new Promise(resolve => {
        window.answer = () => resolve([{ types: ['text/plain'], getType: () => ({ text: () => 'Late text' }) }])
      })
    })
    const waiting = async field => {
      await t.run('window.answer = null')
      await menu(t, 'Paste', field)
      await t.until('!!window.answer', 'waiting for the clipboard')
    }
    await waiting(title)
    await t.run('document.querySelector(".box textarea").select()')
    await t.until(`!document.querySelector('${title}')`, 'leaving the title saved it')
    await t.run('window.answer()')
    await kept()

    // A hidden window can still list the same box as its active element.
    await waiting('.box textarea')
    t.w.control('hide')
    await t.until('document.hidden && !document.hasFocus()', 'the window lost focus')
    await t.run('window.answer()')
    t.w.control('show')
    await t.until('!document.hidden', 'the window came back')
    await kept()
  }, { env: { ...visible.env, JETTO_TEST_LANGUAGES: 'en-US' } }],

  ['Enter while composing Chinese, Japanese or Korean keeps the word in the draft once', async t => {
    await ready(t)
    await t.run(() => {
      window.composition = []
      const el = document.querySelector('.start textarea')
      el.addEventListener('compositionstart', () => window.composition.push('start'))
      el.addEventListener('keydown', e => { if (e.key === 'Enter') window.composition.push(e.isComposing) })
      el.addEventListener('compositionend', e => window.composition.push(e.data))
    })
    for (const [typing, word] of [['nihao', '你好'], ['にほんご', '日本語'], ['한구', '한국어']]) {
      await t.main.send('Input.imeSetComposition', { text: typing, selectionStart: typing.length, selectionEnd: typing.length })
      await has(t, typing)
      // An input method uses the key to pick a word. It supplies the text itself.
      const enter = { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 }
      for (const type of ['rawKeyDown', 'keyUp']) await t.main.send('Input.dispatchKeyEvent', { type, ...enter })
      await t.main.type(word)
      assert.deepEqual(await t.run('window.composition.splice(0)'), ['start', true, word])
      await has(t, word)
      await t.shot('Composing ' + word)
      assert.equal(t.events().length, 0)
      chord(t, 'z')
      await has(t, '')
    }
    // The same key without an input method sends one message.
    await t.main.type('你好 日本語 한국어')
    await t.key('Enter')
    await t.wait(() => t.events().some(e => e.type === 'turn.done'), 'the answer')
    assert.deepEqual(t.events().filter(e => e.type === 'message.user').map(e => e.data.text), ['你好 日本語 한국어'])
  }, visible],
]
