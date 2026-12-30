// A real renderer stops. The engine and this WebContents stay alive.
import { existsSync, readFileSync } from 'node:fs'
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

  ...[['1', 'before the first page is there'], ['paint', 'while the first page is drawn']].map(([when, words]) => [`A crash ${words} leads to the page all the same`, async t => {
    await t.until('!!document.querySelector(".start textarea")', 'the new chat')
    assert.deepEqual(t.w.outside().match(/^Page stopped\..*$/gm), ['Page stopped. Trying again after 0 ms.'])
    assert.equal(t.w.outside().split('Window shown.').length, 2)
    assert.equal(t.w.started().length, 1)
    assert.equal(t.w.exitCode, null)
  }, { env: { JETTO_TEST_CRASH: when } }]),

  ['A draft survives quitting as soon as the last letter is typed', async t => {
    await t.say(draft, { send: false })
    await t.w.again({ close: true })
    await restored(t)
    assert.equal(await t.run('window.jetto.call("came_back")'), null)
    assert.equal(t.events().length, 0)
  }],
]
