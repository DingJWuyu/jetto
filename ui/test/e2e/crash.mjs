// A real renderer stops. The engine and this WebContents stay alive.
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { assert, shop, str } from './lib.mjs'

const draft = 'Red apples, 青りんご and a pear 🍐!'
const restored = t => t.until(`${t.find('textarea')}?.value === ${str(draft)}`, 'every letter of the draft')
const loaded = (t, n) => t.wait(() => {
  const pages = [...t.w.outside().matchAll(/^Interface loaded in (\d+)\.$/gm)]
  return pages.length === n && Number(pages[n - 1][1])
}, 'the next interface')
export async function crash(t, n) {
  // Only the renderer of this test, by its id. Page.crash can keep the process alive for a long core dump.
  const pid = await loaded(t, n)
  assert.ok(pid > 1 && pid !== t.w.pid && !t.w.engines().includes(pid))
  process.kill(pid, 'SIGKILL')
  if (n === 4) await t.wait(() => t.w.outside().includes('Plain page loaded.'), 'the plain page')
  else await loaded(t, n + 1)
}

// Every layout of the interface asks for the width while it is drawn. The listener asks for it too, before it has the interface
// drawn again, and that comes after this script. So the width breaks in between.
const broken = `dispatchEvent(new Event('resize')); void Object.defineProperty(window, 'innerWidth', { configurable: true, get() { throw new Error('Test') } })`

export default [
  ['The page comes back with its draft and says so once', async t => {
    const log = join(t.data, 'webview/window.log')
    await t.wait(() => existsSync(log) && readFileSync(log, 'utf8').includes('Unexpected error in the window.'), 'an uncaught error after showing the window')
    assert.doesNotMatch(readFileSync(log, 'utf8'), /Test after show/)
    const [engine] = t.w.engines()
    await t.folder(shop(join(t.top, 'shop')), 'shop')
    await t.main.send('Page.enable')
    await t.main.send('Page.addScriptToEvaluateOnNewDocument', { source: `
      document.addEventListener('readystatechange', () => {
        if (document.readyState !== 'interactive') return
        const off = window.jetto.on('engine', raw => { window.first = JSON.parse(raw); off() })
      })
    ` })
    await t.say(draft, { send: false })
    await crash(t, 1)
    await restored(t)
    await t.until(`[...document.querySelectorAll('.toast')].filter(e => e.checkVisibility() && e.innerText.includes('The window had stopped. It’s back, with everything as it was')).length === 1`, 'one notice of the return')
    assert.equal(await t.run('window.jetto.call("came_back")'), null)
    assert.equal(await t.run('window.first?.t'), 'snapshot')
    assert.equal(await t.run('window.first.snapshot.projects[0].name'), 'shop')
    assert.deepEqual(t.w.engines(), [engine])
    assert.equal(t.events().length, 0)
  }, { env: { JETTO_TEST_ERROR: '1' } }],

  ['Four page crashes lead to the plain page and its way back', async t => {
    await t.say(draft, { send: false })
    for (let n = 1; n <= 3; n++) {
      await crash(t, n)
      await restored(t)
    }
    await crash(t, 4)
    assert.deepEqual(t.w.outside().match(/^Page stopped\..*$/gm), [
      'Page stopped. Trying again after 0 ms.', 'Page stopped. Trying again after 1000 ms.',
      'Page stopped. Trying again after 4000 ms.', 'Page stopped.',
    ])
    assert.equal(await t.run('location.href'), 'jetto://app/stopped.html')
    assert.ok(await t.run(`!window.jetto && !window.require && !document.querySelector('script, #root')`))
    assert.match(await t.text(), /The window keeps stopping/)
    const system = { darwin: 'this Mac', win32: 'Windows', linux: 'this computer' }[process.platform]
    assert.ok((await t.text()).includes('Starting ' + system + ' again'))
    assert.equal(await t.run('!!document.querySelector("header .x")'), process.platform === 'linux')
    assert.ok(await t.run(`!!${t.find('nav a[href="/quit"]', 'Quit Jetto')}`))
    await t.shot('The plain page')
    await t.click('nav a', 'Load the window again')
    await loaded(t, 5)
    await restored(t)
    assert.equal(await t.run('location.href'), 'jetto://app/')
    assert.equal(t.w.started().length, 1)
  }],

  ...[['start', 'as soon as the first page begins'], ['1', 'before the first page is there'], ['paint', 'while the first page is drawn']].map(([when, words]) => [`A crash ${words} leads to the page all the same`, async t => {
    // Under Wayland the window takes no picture before it shows, so nothing stops there.
    if (when === 'paint' && t.w.outside().includes('Page ready for Wayland.')) return
    await t.until('!!document.querySelector(".start textarea")', 'the new chat')
    // The word about the first load can come a second after the next page is there.
    await t.wait(() => /Page stopped\.[^]*Interface loaded in/.test(t.w.outside()), 'the end of the next load')
    assert.deepEqual(t.w.outside().match(/^Page stopped\..*$/gm), ['Page stopped. Trying again after 0 ms.'])
    assert.equal(t.w.outside().split('Window shown.').length, 2)
    assert.equal(t.w.started().length, 1)
    assert.equal(t.w.exitCode, null)
  }, { env: { JETTO_TEST_CRASH: when } }]),

  ['An interface that cannot be drawn is loaded again by its own button', async t => {
    await t.say(draft, { send: false })
    await t.run(broken)
    await t.until(`!!${t.find('[role=alert] button', 'Load the window again')}`, 'the button')
    await t.shot('The window cannot be shown')
    // The interface reports the error that this test made. Any other one still counts.
    const wrong = await t.main.wrong()
    assert.ok(wrong.length && wrong.every(e => e.includes('Error: Test')), wrong.join('\n'))
    t.main.errors.length = 0
    await t.click('[role=alert] button', 'Load the window again')
    await restored(t)
    assert.doesNotMatch(await t.text(), /can’t be shown/)
    // The address of our own page is the only one that opens.
    await t.run(`location.href = 'https://example.com/'`).catch(() => {})
    await t.run(`location.href = '/stopped.html'`).catch(() => {})
    await restored(t)
    assert.equal(await t.run('location.pathname'), '/')
    assert.equal(t.w.started().length, 1)
  }],

  ['An engine that never answers still leaves a window that can be closed', async t => {
    await t.wait(() => t.w.outside().includes('Window shown.'), 'the first window')
    const [engine] = t.w.engines()
    t.w.pause(engine, 'suspend')
    try {
      // Without the kept list, as on the first start with the data of the Tauri version.
      await t.w.again({ before: () => rmSync(join(t.data, 'webview/chromium'), { recursive: true, force: true }) })
      await t.wait(() => t.w.outside().split('Window shown.').length === 3, 'the window beside the message', 30_000)
      assert.match(t.w.outside(), /Jetto's engine doesn't answer\./)
      await t.shot('An engine that never answers')
    } finally { t.w.pause(engine, 'resume') }
    await t.until('!!document.querySelector(".start textarea")', 'the interface once it answers')
    assert.deepEqual(t.w.engines(), [engine])
  }],

  ['A draft survives quitting as soon as the last letter is typed', async t => {
    await t.say(draft, { send: false })
    await t.w.again({ close: true })
    await restored(t)
    assert.equal(await t.run('window.jetto.call("came_back")'), null)
    assert.equal(t.events().length, 0)
  }],
]
