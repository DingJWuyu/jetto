// With JETTO_POS the window records each handoff and starts no outside program. The last flow starts one, on a disposable desktop.
import { join } from 'node:path'
import { win32 } from '../window/desktop.mjs'
import { assert, fact, sleep, str, windows } from './lib.mjs'
import { chat, drawn, makePng, open, sees } from './things.mjs'

const actions = t => t.w.outside().split('\n').filter(s => /^(show|own|edit|url) /.test(s))
const call = (t, name, args) => t.run((name, args) => window.jetto.call(name, args), name, args)
async function at(t, selector) {
  return t.until(`(() => {
    const e = document.querySelector(${str(selector)})
    if (!e?.checkVisibility()) return
    const r = e.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2
    if (e.contains(document.elementFromPoint(x, y))) return [x, y]
  })()`, selector)
}

export default [
  ['Show a task file and open a picture, a script and a line of code', async t => {
    const colour = [28, 107, 120]
    const dir = await chat(t, { 'Sign.png': makePng(320, 200, colour), 'run.bat': '@echo off', 'page.html': '<p>Hi</p>', 'app.asar': 'An archive' })
    const task = await t.task()
    const data = t.list().get(task)
    const top = data.folder || join(t.data, 'copies', task)
    await t.key('p', { ctrl: true })
    await t.click('.ft-f input')
    await t.main.type('Sign.png')
    const menu = async label => {
      await t.main.right(...await at(t, '.tr[data-path="Sign.png"] .tr-n'))
      await t.click('.menu .mi', label)
    }
    await menu('Show in folder')
    await t.wait(() => actions(t).length, 'show the file in its folder', 5000)
    const sign = join(top, 'Sign.png')
    assert.deepEqual(actions(t), ['show ' + sign])
    await menu('Open in its own program')
    await t.wait(() => actions(t).length === 2, 'open the picture', 5000)
    await open(t, 'Sign.png')
    await t.until('document.querySelector(".fp-pic img")?.naturalWidth === 320', 'the picture in Files')
    await drawn(t, '.fp-pic img', [colour], 'the picture', 0.8)
    await call(t, 'show_in_folder', { project: data.project })
    const edit = args => call(t, 'open_in_editor', { task, with: 'windows', ...args })
    await edit({ path: 'src/cart.js', line: 12, column: 3, with: 'vscode' })
    await edit({ path: 'run.bat', own: true })
    await edit({ path: 'page.html', own: true })
    // Electron itself would call this a folder.
    await edit({ path: 'app.asar' })
    const editors = await t.run('window.jetto.call("editors")')
    for (const pair of editors) {
      assert.equal(pair.length, 2)
      assert.ok(pair.every(value => typeof value === 'string' && !/[\\/:]/.test(value)))
    }
    const no = await t.run(async task => {
      const errors = []
      for (const [name, args] of [
        ['show_in_folder', { task, project: 'p' }],
        ['show_in_folder', { task, path: '../' }],
        ['open_in_editor', { task, path: '.git/config', with: null }],
        ['open_in_editor', { task, path: 'src', with: null }],
        ['open_in_editor', { task: '../', path: 'Sign.png', with: null }],
      ]) {
        try { await window.jetto.call(name, args) } catch (error) { errors.push(error.text) }
      }
      return errors
    }, task)
    assert.deepEqual(no, ["This project or task isn't there.", ...Array(4).fill("This file isn't there anymore.")])
    assert.deepEqual(actions(t), ['show ' + sign, 'own ' + sign, 'show ' + dir,
      'edit notepad ' + join(top, 'src/cart.js') + ' at 12:3', 'edit notepad ' + join(top, 'run.bat'), 'own ' + join(top, 'page.html'),
      'edit notepad ' + join(top, 'app.asar')])
  }],

  ['A click, a modified click and a middle click each open the link once outside', async t => {
    const url = 'https://github.com/jetto/example?q=tree#leaf'
    const unknown = 'https://example.org/unknown'
    const say = `say: [Garden](${url}) and [disk](file:///no.txt) and [code](javascript:alert) and [New](${unknown}).`
    await chat(t, {}, { say, until: /Garden/ })
    const link = '[data-chat] .md a'
    await sees(t, 'Garden', link)
    assert.deepEqual(await t.run(`[...document.querySelectorAll('${link}')].map(a => a.href)`), [url, unknown])
    const start = await t.run('performance.timeOrigin')
    const expected = []
    async function click(selector, button, modifiers) {
      const [x, y] = await at(t, selector)
      for (const type of ['mousePressed', 'mouseReleased']) {
        await t.main.send('Input.dispatchMouseEvent', { type, button, x, y, modifiers, clickCount: 1 })
      }
    }
    for (const [button, modifiers] of [['left', 0], ['left', process.platform === 'darwin' ? 4 : 2], ['middle', 0]]) {
      await click(link, button, modifiers)
      expected.push('url ' + url)
      await t.wait(() => actions(t).length >= expected.length, button + ' click outside', 5000)
      assert.deepEqual(actions(t), expected)
    }
    await click(link + '[href="' + unknown + '"]', 'middle', 0)
    await sees(t, 'Open this website?', '.ask')
    await t.click('.ask button', 'Cancel')
    assert.deepEqual(actions(t), expected)
    for (const url of ['file:///no.txt', 'javascript:alert(1)', 'data:text/html,x', 'jetto://app/', 'not a URL']) await call(t, 'open_url', { url })
    await t.run(() => {
      const frame = document.createElement('iframe')
      frame.sandbox = 'allow-scripts'
      frame.srcdoc = '<p>This frame cannot open a window.</p>'
      document.body.append(frame)
    })
    await t.main.frame('about:srcdoc', 'void window.open("https://example.org/from-frame")')
    await t.run(() => document.querySelector('iframe').remove())
    for (const url of ['http://example.org/', 'mailto:garden@example.org']) {
      await call(t, 'open_url', { url })
      expected.push('url ' + url)
    }
    await t.run('location.assign("https://example.org/same")')
    await t.wait(() => actions(t).includes('url https://example.org/same'), 'an outside navigation')
    await t.run('void window.open("https://example.org/new")')
    await t.wait(() => actions(t).includes('url https://example.org/new'), 'a new window stays outside')
    expected.push('url https://example.org/same', 'url https://example.org/new')
    assert.deepEqual(actions(t), expected)
    assert.equal(await t.run('performance.timeOrigin'), start)
    assert.equal(await t.w.pages(), 1)
    await sees(t, 'Garden', link)
  }],

  ...(windows ? [['Notepad opens in sight and stays when Jetto ends', async t => {
    await chat(t, { 'run.bat': '@echo off' })
    const task = await t.task(), file = join(t.list().get(task).folder || join(t.data, 'copies', task), 'run.bat')
    // A machine of GitHub has Visual Studio too.
    await call(t, 'open_in_editor', { task, path: 'run.bat', with: 'windows' })
    let pid, found
    try {
      await t.wait(() => {
        found = win32(t, 'program', 'notepad.exe', file)
        pid = found.pid
        return found.shown
      }, 'Notepad with this file on the screen').catch(e => { throw new Error(str(found) + ' instead of ' + file, { cause: e }) })
      t.w.control('quit')
      await t.wait(() => t.w.exitCode === 0, 'Jetto ended')
      await sleep(500)
      process.kill(pid, 0)
      fact('Notepad showed run.bat and was still there after Jetto ended.')
    } finally { if (pid) process.kill(pid) }
    await t.w.again()
    await t.until('!!document.querySelector(".nav.task")', 'the chat after the next start')
    // Notepad itself falls over (0xC0000005) when the home folder is the empty one of a test.
  }, { env: { JETTO_POS: undefined, USERPROFILE: process.env.USERPROFILE } }]] : []),
]
