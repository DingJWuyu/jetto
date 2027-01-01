// Real windows, a real engine and a local signed release. Only the program that would put that release in place stands in.
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { delimiter, dirname, join } from 'node:path'
import { unavailable } from '../../../apps/window/src/contract.ts'
import { engineLives } from '../../../apps/window/src/locks.ts'
import { win32 } from '../window/desktop.mjs'
import { drop } from './attachments.mjs'
import { assert, shop, str, windows } from './lib.mjs'
import { current, next, releases } from './test-release.mjs'
import { openTab, press, shop as cart, visit } from './tab.mjs'
import { busy, kept, rename, write } from './texts.mjs'
import { chat, sees } from './things.mjs'
import { box, close, closed, detach, own, row, start } from './windows.mjs'

const standIn = join(import.meta.dirname, 'update-helper.mjs')
const answer = 'The last apple is green.'
const draft = 'Keep the last apple for me.'
const call = (t, what = { do: 'state' }) => t.run(what => window.jetto.call('updates', what), what)
const click = (t, anyway = false) => call(t, { do: 'install', anyway })
const gate = t => join(t.data, 'wait-for-desk')
const state = t => JSON.parse(readFileSync(join(t.data, 'update/state.json')))
const asked = t => {
  const log = join(t.data, 'helper.log')
  if (!existsSync(log)) return []
  return readFileSync(log, 'utf8').split('\n').slice(0, -1).map(line => JSON.parse(line))
}
const waitFor = (t, yes, why) => t.wait(async () => { const s = await call(t); return yes(s) && s }, why)
const offered = t => t.until(`document.querySelector('.nav.upd')?.innerText.includes(${str('Jetto ' + next + ' is ready')})`, 'the offer')
const atRest = t => t.until('!!document.querySelector(".start textarea")', 'the first composer')
// On a Mac the composer and the daily check can both precede the first picture. Quit then leaves without asking the engine.
const visible = (t, n) => t.wait(() => t.w.outside().split('Window shown.').length === n + 1, 'window ' + n + ' on screen')
const shown = t => t.run(async () => {
  await Promise.allSettled(document.querySelector('.upd-d').getAnimations().map(a => a.finished))
})

function offer(name, body, { site = false, helper = true } = {}) {
  const flow = releases(name, async (t, release) => {
    await atRest(t)
    await visible(t, 1)
    await call(t, { do: 'look' })
    await offered(t)
    assert.equal((await call(t)).ready.version, next)
    await body(t, release)
  }, { busy: true, every: 200, recent: true })
  const options = flow[2], seed = options.seed, web = options.web
  options.web = (url, ...rest) => url.pathname === '/cart' ? cart : web(url, ...rest)
  options.seed = args => {
    const env = seed(args)
    env.JETTO_TEST_ASK = '1'
    env.JETTO_TEST_HELPER = helper ? standIn : undefined
    if (site && !windows) {
      // A Mac's login shell can put the system programs before this test's PowerShell and Node.
      writeFileSync(join(args.top, 'powershell'), '#!/bin/sh\necho starting > site-status\nexec /bin/sh -c "$4"\n', { mode: 0o700 })
      env.TERM = 'xterm'
      env.PATH = [args.top, dirname(process.execPath), process.env.PATH].join(delimiter)
    }
    return env
  }
  return flow
}

async function work(t) {
  writeFileSync(gate(t), '')
  await t.say('first: echo apple\nsay: ' + answer)
  const id = await t.until('document.querySelector(".nav.task.on")?.dataset.key', 'a working chat')
  await t.until('!!document.querySelector(".chat .box textarea")', 'the follow-up box')
  assert.ok(!t.events().some(e => e.type === 'turn.done'))
  return id
}

// Advance only the renderer's date, after the last input. The actual check in recentInput still decides.
const minuteLater = t => t.run(() => { const now = Date.now; Date.now = () => now() + 61_000 })

async function waiting(t) {
  await t.until(`document.querySelector('.nav.upd')?.innerText.includes('Waiting to restart')`, 'waiting in the sidebar')
  const state = await call(t)
  assert.equal(state.doing, 'waiting')
  assert.ok(state.calm.works.length)
  assert.deepEqual(asked(t), [])
}

async function action(t, text) {
  await t.until(`!!${t.find('.upd-d .acts button', text)}`, text)
  // The dialog ignores clicks during the first 600 ms after it changes buttons.
  const appeared = await t.run('performance.now()')
  await t.until(`performance.now() >= ${appeared + 600}`, 'the dialog accepts a new click')
  await t.click('.upd-d .acts button', text)
}

async function ended(t, release, flags = ['--open']) {
  await t.wait(() => t.w.exitCode === 0, 'Jetto ended normally')
  await t.wait(() => asked(t).includes('closed'), 'the helper received the end of its input')
  const [first, ...rest] = asked(t)
  assert.deepEqual(first.args, [release.path, ...flags])
  assert.deepEqual(rest, ['closed'], 'one helper received permission')
  assert.equal(state(t).tried.new.version, next)
  assert.equal(t.w.started().length, 1, 'no engine came back before the window ended')
  await t.wait(() => !engineLives(t.data), 'the engine ended')
  await t.w.again()
  await waitFor(t, s => s.kind === 'install', 'the same copy after the stand-in finished')
}

async function running(t) {
  const reply = await t.run(() => new Promise(resolve => {
    const id = 800001
    const off = window.jetto.on('engine', text => {
      const push = JSON.parse(text)
      if (push.t !== 'reply' || push.id !== id) return
      off()
      resolve(push.result)
    })
    window.jetto.send(JSON.stringify({ id, cmd: 'engine.calm', args: {} }))
  }))
  assert.equal(reply.ok?.is, 'calm')
  assert.equal(await t.run('document.documentElement.inert'), false)
  assert.ok(!existsSync(join(t.data, 'webview/window.log')))
  return reply.ok.calm
}

async function blockSave(t) {
  await t.run(() => {
    const save = Storage.prototype.setItem
    window.restoreSaving = () => { Storage.prototype.setItem = save }
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith('draft:')) throw new DOMException('Full', 'QuotaExceededError')
      return save.call(this, key, value)
    }
  })
}

async function hide(t) {
  await t.main.send('Emulation.setFocusEmulationEnabled', { enabled: false })
  await t.run('window.jetto.call("window", { do: "close" })')
  await t.until('document.hidden', 'the hidden page')
}

async function quietChecks(t) {
  await minuteLater(t)
  await t.run(() => {
    window.draftChecks = 0
    window.jetto.on('updates-typed', () => window.draftChecks++)
  })
  await hide(t)
  await t.until('window.draftChecks >= 2', 'two quiet checks while a draft is there')
  assert.deepEqual(asked(t), [])
  await running(t)
  assert.equal(t.w.tryStart(), 0)
  await t.until('!document.hidden', 'the page is back')
  await t.main.send('Emulation.setFocusEmulationEnabled', { enabled: true })
}

async function holdHelper(t) {
  const hold = join(t.data, 'hold')
  writeFileSync(hold, '')
  await t.run('void window.jetto.call("updates", {do:"install", anyway:false})')
  await t.wait(() => asked(t).length && !engineLives(t.data), 'a helper waiting and a stopped engine')
  return () => rmSync(hold)
}

const watchChecks = t => t.run(() => {
  window.checks = []
  for (const name of ['updates-typed', 'updates-last']) window.jetto.on(name, () => window.checks.push(document.documentElement.inert))
})

// After the first check, put a file write behind a busy transaction. The main window answers first.
async function slowFile(t, release, quit) {
  await chat(t, { 'notes.txt': 'First line\n' })
  const other = await detach(t, await t.task())
  await write(other, 'notes.txt', 'Pears. ')
  await t.wait(async () => (await kept(t)).length === 1, 'the first edit in the store')
  await t.say(draft, { send: false })
  await watchChecks(t)
  await busy(t, Infinity)
  const [engine] = t.w.engines()
  if (quit) t.w.pause(engine)
  const resume = quit ? () => t.w.pause(engine, 'resume') : await holdHelper(t)
  try {
    if (quit) {
      t.w.control('quit')
      await t.wait(() => t.w.outside().includes('Quit asks the engine to stop.'), 'both pages answered the first check')
    }
    await other.main.type('Plums. ')
    await sees(other, 'Plums.', '.ed .cm-line')
  } finally { resume() }
  await t.until('checks.length === 2', 'the check while the chat is still saving')
  if (!quit) {
    const file = join(t.top, 'late.txt')
    writeFileSync(file, 'Too late.')
    await t.run(() => { window.jetto.on('dropped', () => { window.droppedWhileFrozen = document.documentElement.inert }) })
    await drop(t, [file])
    await t.until('window.droppedWhileFrozen', 'the drop reached the frozen page')
    assert.equal(await t.run('!!document.querySelector(".start .chip")'), false, 'no attachment appeared')
  }
  await blockSave(t)
  await t.main.type(' Lost.')
  const text = await t.run('document.querySelector(".start textarea").value')
  await t.run('freeStore()')
  await ended(t, release, quit ? [] : ['--open'])
  await t.until(`${t.find('textarea')}?.value === ${str(draft)}`, 'the draft after leaving')
  assert.equal(text, draft, 'the main window took no more letters while the other one was saving')
  assert.deepEqual(await kept(t), ['notes.txt: Pears. Plums. First line\n'])
}

async function failedWrite(t) {
  const dir = await chat(t, { 'notes.txt': 'First line\n' })
  await t.run(() => {
    const transaction = IDBDatabase.prototype.transaction
    window.restoreWrites = () => { IDBDatabase.prototype.transaction = transaction }
    IDBDatabase.prototype.transaction = function (name, mode, ...rest) {
      if (name === 'drafts' && mode === 'readwrite') throw new DOMException('Full', 'QuotaExceededError')
      return transaction.call(this, name, mode, ...rest)
    }
  })
  await write(t, 'notes.txt', 'Pears. ')
  await sees(t, 'There’s no room', '.ed-w')
  return join(dir, 'notes.txt')
}

async function signOut(t) {
  t.w.control('sign-out')
  await t.wait(() => t.w.outside().includes('Signing out.'), 'the Mac sign-out request')
}

async function website(t) {
  const address = createServer()
  await new Promise(resolve => address.listen(0, '127.0.0.1', resolve))
  const { port } = address.address()
  await new Promise(resolve => address.close(resolve))
  const dir = shop(join(t.top, 'shop'), { git: false })
  // On Unix the agent can finish as soon as the command returns. Keep it there until the site is listening.
  writeFileSync(join(dir, 'site.cjs'), `
    if (process.argv.includes('--start')) {
      const site = require('node:child_process').fork(__filename)
      site.once('message', state => {
        require('node:fs').writeFileSync('site-status', state)
        site.disconnect()
        site.unref()
      })
    } else {
      require('node:http').createServer((req, res) => res.end('The shop'))
        .listen(${port}, '127.0.0.1', () => process.send?.('listening'))
    }
  `)
  await t.folder(dir, 'shop')
  const command = windows ? "Start-Process node -WindowStyle Hidden -ArgumentList 'site.cjs'; Start-Sleep 99" : 'node site.cjs --start'
  const name = 'localhost:' + port
  await t.say(`serve: ${command} || Visit http://${name}/.`)
  await sees(t, name, '[data-chat] .md p', 30_000)
  await t.wait(() => t.events().some(e => e.type === 'turn.done'), 'the agent finished starting the site')
  if (!windows) {
    assert.ok(existsSync(join(dir, 'site-status')), 'the agent ran the test shell in the shop')
    assert.equal(readFileSync(join(dir, 'site-status'), 'utf8'), 'listening', 'the site had the port before the command ended')
  }
  const visit = async () => {
    try { return await (await fetch('http://127.0.0.1:' + port, { signal: AbortSignal.timeout(3000) })).text() }
    catch { return null }
  }
  await t.wait(async () => await visit() === 'The shop', 'the website answers')
  assert.deepEqual((await running(t)).runs, [name])
  return { name, visit }
}

export default [
  ...['Restart', 'Quit'].map(way => offer(way + ' keeps the first window safe during the last check of a slow file', (t, release) => slowFile(t, release, way === 'Quit'))),

  offer('A failed last check gives back the cursor in a half typed file name and address', async t => {
    const dir = await chat(t, { 'notes.txt': 'First line\n' })
    const other = await detach(t, await t.task())
    await start(t, 'Another apple.')
    await openTab(t)
    await rename(other)
    await other.run('document.activeElement.setSelectionRange(4, 4)')
    await watchChecks(other)
    const resume = await holdHelper(t)
    await blockSave(t)
    await t.say(draft, { send: false })
    await t.click('.web-a input')
    await t.main.type('localhost:3456/page')
    await t.run('document.activeElement.setSelectionRange(9, 9)')
    resume()
    await waitFor(t, s => s.kind === 'drafts', 'the late failure')
    await t.until('!document.documentElement.inert && document.activeElement.matches(".web-a input")', 'the address has focus again')
    await t.main.type('x')
    assert.equal(await t.run('document.activeElement.value'), 'localhostx:3456/page')
    await other.until('!document.documentElement.inert && document.activeElement.matches(".tr.naming input")', 'the name box has focus again')
    assert.deepEqual(await other.run('checks'), [false, true])
    assert.equal(await other.run('document.activeElement.selectionStart'), 4)
    await other.main.type('way')
    assert.equal(await other.run('document.activeElement.value'), 'halfway a na.txt')
    assert.equal(readFileSync(join(dir, 'notes.txt'), 'utf8'), 'First line\n')
    await t.run('restoreSaving()')
    await running(t)
    // A real blur after cancellation still accepts the name.
    await other.run('document.activeElement.blur()')
    await t.wait(() => existsSync(join(dir, 'halfway a na.txt')), 'the name was accepted on leaving the box')
  }),

  offer('Quit lets the first window type again when the last check times out', async t => {
    const other = await detach(t, await start(t, 'One apple.'))
    await t.say(draft, { send: false })
    await watchChecks(t)
    await watchChecks(other)
    await other.main.send('Debugger.enable')
    // Stop the page inside the freeze, before it has a chance to reply.
    await other.run(() => { addEventListener('pagehide', () => { debugger }, { once: true }) })
    t.w.control('quit')
    try {
      await t.wait(() => t.w.exitCode === 0 || t.w.outside().includes('quit blocked by draft'), 'the missing answer')
      assert.equal(t.w.exitCode, null)
      await t.until('!document.documentElement.inert', 'the main window accepts input')
      assert.deepEqual(await t.run('checks'), [false, true])
      t.w.control('no')
      await t.wait(() => t.w.outside().includes('Quit cancelled.'), 'the choice to stay')
      await t.main.type(' More.')
      assert.equal(await t.run('document.activeElement.value'), draft + ' More.')
    } finally { if (t.w.exitCode === null) await other.main.send('Debugger.resume') }
    await t.wait(() => t.w.started().length === 2, 'the engine came back')
    await other.until('checks.length === 2 && !document.documentElement.inert', 'the late page accepts input too')
    await other.say('More.', { send: false })
    assert.equal(await other.run(box), 'More.')
    await running(other)
  }),

  ...['Restart', 'Quit'].map(way => offer(way + ' accepts a saved file after a failed draft write', async (t, release) => {
    const file = await failedWrite(t)
    await t.key('s', { ctrl: true })
    await sees(t, 'Saved', '.fp header')
    assert.equal(readFileSync(file, 'utf8'), 'Pears. First line\n')
    if (way === 'Quit') {
      t.w.control('quit')
      await t.wait(() => t.w.exitCode === 0 || t.w.outside().includes('quit blocked by draft'), 'the decision to quit')
      assert.equal(t.w.exitCode, 0)
    } else assert.notEqual((await click(t))?.kind, 'drafts')
    await ended(t, release, way === 'Quit' ? [] : ['--open'])
  })),

  offer('Restart retries a failed draft write without another letter', async (t, release) => {
    await failedWrite(t)
    await t.run('restoreWrites()')
    assert.notEqual((await click(t))?.kind, 'drafts')
    await ended(t, release)
    assert.deepEqual(await kept(t), ['notes.txt: Pears. First line\n'])
  }),

  offer('Quit can leave a file draft in a deleted chat unsaved without installing an update', async t => {
    const file = await failedWrite(t), task = await t.task()
    await t.engine('task.delete', { task })
    await t.until(`!document.querySelector('${row(task)}')`, 'the chat left the list')
    assert.equal((await click(t)).kind, 'drafts')
    const ask = async n => {
      t.w.control('quit')
      await t.wait(() => t.w.outside().split('quit blocked by draft').length === n + 1, 'the unsaved file')
      assert.ok(t.w.outside().includes('Question ["Unsaved changes","Quit anyway","Keep open"]'))
    }
    await ask(1)
    t.w.control('no')
    await t.wait(() => t.w.outside().includes('Quit cancelled.'), 'the choice to stay')
    await running(t)
    await ask(2)
    t.w.control('yes')
    await t.wait(() => t.w.exitCode === 0, 'the choice to quit without saving')
    assert.deepEqual(asked(t), [])
    assert.equal(state(t).tried, null)
    assert.equal(readFileSync(file, 'utf8'), 'First line\n')
    await t.w.again()
    await atRest(t)
  }),

  offer('A draft write that fails after Save leaves the saved file alone', async (t, release) => {
    await chat(t, { 'notes.txt': 'First line\n' })
    await t.run(() => {
      const put = IDBObjectStore.prototype.put, drop = IDBObjectStore.prototype.delete
      IDBObjectStore.prototype.put = function (...args) {
        if (this.name !== 'drafts') return put.apply(this, args)
        const pending = () => { this.count().onsuccess = pending }
        pending()
        window.failWrite = () => this.transaction.abort()
      }
      IDBObjectStore.prototype.delete = function (...args) {
        if (this.name === 'drafts') throw new DOMException('Full', 'QuotaExceededError')
        return drop.apply(this, args)
      }
    })
    await write(t, 'notes.txt', 'Pears. ')
    await t.until('!!window.failWrite', 'the write started')
    await t.key('s', { ctrl: true })
    await sees(t, 'Saved', '.fp header')
    await t.run('failWrite()')
    assert.notEqual((await click(t))?.kind, 'drafts')
    await ended(t, release)
  }),

  offer('A restart waits for an agent and keeps the draft when the agent finishes', async (t, release) => {
    const id = await work(t)
    await t.say(draft, { send: false })
    await t.click('.nav.upd')
    await action(t, 'Restart when agents finish')
    await waiting(t)
    await t.shot('A restart waiting for an agent')
    await minuteLater(t)
    rmSync(gate(t))
    await ended(t, release)
    await t.click(row(id))
    await sees(t, answer, '[data-chat] .md p')
    await t.until(`${box} === ${str(draft)}`, 'the complete unsent draft')
    assert.equal(t.events().filter(e => e.type === 'message.user').length, 1)
  }),

  offer('Typing into the browser tab gives a postponed restart another minute', async (t, release) => {
    await t.folder(shop(join(t.top, 'shop')), 'shop')
    await work(t)
    await openTab(t)
    const page = await visit(t)
    await click(t)
    await waiting(t)
    await press(page, '#box')
    await page.until('document.activeElement.id === "box"', 'the form in the tab')
    await page.type('Pear')
    await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 's', code: 'KeyS', text: 's' })
    await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 's', code: 'KeyS' })
    await page.until('document.querySelector("#box").value === "Pears"', 'the last letter')
    // The minute after typing the address is over. The minute after typing into the page has just begun.
    await minuteLater(t)
    await watchChecks(t)
    rmSync(gate(t))
    await t.wait(async () => asked(t).length || await t.run('checks.length >= 2'), 'the next check after the agent finished')
    assert.deepEqual(asked(t), [])
    assert.equal(await page.run('document.querySelector("#box").value'), 'Pears')
    await t.wait(() => asked(t).length, 'the minute after the last key in the tab', 80_000)
    await ended(t, release)
    page.close()
  }),

  offer('Cancelling a waiting restart leaves the chat working and a new click works', async (t, release) => {
    const id = await work(t)
    await t.key(',', { ctrl: true })
    await t.click('button.nav', 'General')
    await t.click('.set-version button', 'What is new')
    await action(t, 'Restart when agents finish')
    await t.until('document.querySelector(".set-version")?.dataset.phase === "waiting"', 'waiting in Settings')
    assert.ok((await call(t)).calm.works.length)
    assert.deepEqual(asked(t), [])
    await action(t, 'Don’t restart')
    await t.until(`!!${t.find('.upd-d .acts button', 'Restart when agents finish')}`, 'the offer again while the agent works')
    await minuteLater(t)
    rmSync(gate(t))
    await t.wait(() => t.events().some(e => e.type === 'turn.done'), 'the agent finished after Cancel')
    await t.until(`!!${t.find('.set-version button', 'Restart now')}`, 'Settings sees the agent finish')
    const s = await call(t)
    assert.equal(s.doing, null)
    assert.equal(s.calm, null)
    assert.deepEqual(asked(t), [])
    assert.deepEqual((await running(t)).works, [])
    await action(t, 'Restart now')
    await ended(t, release)
    await t.click(row(id))
    await sees(t, answer, '[data-chat] .md p')
  }),

  offer('A restart names the website and stops it only after Restart anyway', async (t, release) => {
    const { name, visit } = await website(t)
    await t.key(',', { ctrl: true })
    await t.click('button.nav', 'General')
    await t.click('.set-version button', 'Restart now')
    const warning = () => t.until(`document.querySelector('.upd-d .upd-n')?.innerText.includes(${str('This ends “' + name + '”')})`, 'the name of the website')
    await warning()
    await shown(t)
    await t.shot('A restart asks about a website')
    await t.click('.upd-d .acts button', 'Later')
    await waitFor(t, s => !s.calm, 'Cancel dismissed the warning')
    assert.equal(await visit(), 'The shop')
    assert.deepEqual(asked(t), [])
    await t.click('.set-version button', 'Restart now')
    await warning()
    await action(t, 'Restart anyway')
    await ended(t, release)
    assert.equal(await visit(), null)
  }, { site: true }),

  offer('Typing in a separate chat holds a postponed restart until a fresh click', async (t, release) => {
    const id = await work(t), chat = await detach(t, id)
    await minuteLater(t)
    await chat.say(draft, { send: false })
    await click(t)
    await waiting(t)
    rmSync(gate(t))
    await sees(chat, answer, '[data-chat] .md p')
    await t.until(`document.querySelector('.nav.upd')?.innerText.includes('Until you stop typing')`, 'only the other window is still typing')
    assert.deepEqual(asked(t), [])
    await call(t, { do: 'cancel' })
    await click(t)
    await ended(t, release)
    assert.deepEqual(await chat.main.wrong(), [])
    const back = await own(t, id)
    await back.until(`${box} === ${str(draft)}`, 'a click kept the chat draft')
  }),

  offer('An unsaved draft and a missing reply each block even an explicit restart', async t => {
    const id = await start(t, 'One apple.'), chat = await detach(t, id)
    const [engine] = t.w.engines()
    await blockSave(chat)
    await chat.say(draft, { send: false })
    const saving = await click(t, true)
    assert.equal(saving.kind, 'drafts')
    assert.equal(saving.problem, 'A draft hasn’t been saved yet. Try again in a moment.')
    await running(t)
    await chat.run('restoreSaving()')
    await chat.say(' More.', { send: false })
    await chat.main.send('Debugger.enable')
    await chat.main.send('Debugger.pause')
    try {
      const missed = await click(t)
      assert.equal(missed.kind, 'drafts')
      assert.equal(missed.problem, 'Couldn’t check your drafts. Try again.')
    } finally { await chat.main.send('Debugger.resume') }
    assert.deepEqual(asked(t), [])
    assert.deepEqual(t.w.engines(), [engine])
    await running(chat)
    await t.click('.nav.upd')
    await sees(t, 'Couldn’t check your drafts. Try again.', '.upd-why')
    await shown(t)
    assert.deepEqual(await chat.main.wrong(), [])
  }),

  offer('A draft arriving after the engine stops calls off the helper and brings the engine back', async t => {
    const id = await start(t, 'One apple.'), chat = await detach(t, id)
    const resume = await holdHelper(t)
    await blockSave(chat)
    await chat.say(draft, { send: false })
    resume()
    const s = await waitFor(t, s => s.kind === 'drafts', 'the last draft cancelled the restart')
    assert.equal(s.problem, 'Check your drafts before trying the update again.')
    assert.equal(state(t).tried, null)
    assert.equal(asked(t).length, 1)
    assert.throws(() => process.kill(asked(t)[0].pid, 0), { code: 'ESRCH' })
    await t.wait(() => t.w.started().length === 2, 'a new engine')
    await running(t)
    await running(chat)
    await chat.until(`${box} === ${str(draft)}`, 'the late draft in the chat')
    await chat.run('restoreSaving()')
    await chat.say(' More.', { send: false })
    await t.w.again({ end: true })
    const back = await own(t, id, 0)
    await back.until(`${box} === ${str(draft + ' More.')}`, 'the recovered draft on disk')
    assert.equal(asked(t).length, 1)
  }),

  offer('The helper refuses a restart at once and Jetto explains why', async t => {
    writeFileSync(join(t.data, 'refuse'), '')
    const failed = await click(t)
    assert.equal(failed.kind, 'install')
    assert.equal(failed.problem, `Jetto ${next} couldn’t be installed, because Jetto was still working. You still have ${current}, and nothing changed.`)
    assert.equal(state(t).tried.new.version, next)
    assert.ok(!existsSync(join(t.data, 'update/refused.txt')))
    await t.wait(() => t.w.started().length === 2, 'the engine started again after the refusal')
    await running(t)
    await t.click('.nav.upd')
    await sees(t, 'Jetto was still working.', '.upd-why')
    await shown(t)
    assert.equal(asked(t).length, 1)
  }),

  offer('A missing helper leaves the download, draft and engine in place', async t => {
    await t.say(draft, { send: false })
    const before = t.w.engines()
    const failed = await click(t)
    assert.equal(failed.kind, 'start')
    assert.equal(failed.problem, "The new version couldn't be started")
    assert.equal(failed.ready.version, next)
    assert.equal(state(t).tried, null)
    assert.deepEqual(t.w.engines(), before)
    assert.equal(await t.run('document.querySelector(".start textarea").value'), draft)
    await running(t)
  }, { helper: false }),

  offer('A restart waits for the text of a file in a closing chat', async (t, release) => {
    await chat(t, { 'notes.txt': 'First line\n' })
    const id = await t.task(), other = await detach(t, id)
    await write(other, 'notes.txt', 'Pears. ')
    await t.wait(async () => (await kept(t)).length === 1, 'the first edit in the store')
    await busy(t, Infinity)
    await other.main.type('Plums. ')
    await close(other)
    assert.equal((await click(t)).kind, 'drafts')
    assert.deepEqual(asked(t), [])
    await t.run('freeStore()')
    await closed(t, other, id)
    await click(t)
    await ended(t, release)
    assert.deepEqual(await kept(t), ['notes.txt: Pears. Plums. First line\n'])
  }),

  offer('A failed write of a file draft holds a tray restart until the edit is undone', async (t, release) => {
    await failedWrite(t)
    await quietChecks(t)
    assert.deepEqual(await kept(t), [])
    await sees(t, 'Pears. First line', '.ed .cm-line')
    await t.click('.ed .cm-line')
    await t.key('z', { ctrl: true })
    await t.until('document.querySelector(".ed .cm-line").innerText === "First line"', 'the original text')
    assert.notEqual((await click(t))?.kind, 'drafts')
    await ended(t, release)
  }),

  offer('A saved draft holds a tray restart until it is cleared, then Jetto asks to reopen in the tray', async (t, release) => {
    await t.say(draft, { send: false })
    await quietChecks(t)
    await t.run('document.querySelector(".start textarea").select()')
    await t.key('Backspace')
    await t.until('document.querySelector(".start textarea").value === ""', 'the draft was cleared')
    await minuteLater(t)
    await hide(t)
    await ended(t, release, ['--open', '--tray'])
  }),

  offer('Quit installs after a confirmed stop without reopening, and a second Quit leaves a failed try alone', async (t, release) => {
    await t.say(draft, { send: false })
    t.w.control('quit')
    await ended(t, release, [])
    assert.match(t.w.outside(), /Engine confirmed stop\./)
    await t.until(`${t.find('textarea')}?.value === ${str(draft)}`, 'the complete draft after Quit')
    await visible(t, 2)
    await t.w.again({ close: true })
    await atRest(t)
    assert.equal(asked(t).length, 2)
  }),

  offer('Quit uses the checked download while the daily list is late', async (t, release) => {
    release.serve('slow list')
    await t.w.again({ end: true, before() {
      writeFileSync(join(t.data, 'update/state.json'), JSON.stringify({ ...state(t), looked: null }))
    } })
    await visible(t, 2)
    await t.wait(() => t.w.heard.filter(path => path === 'GET /' + release.list).length === 2, 'the daily request')
    const looking = await call(t)
    assert.equal(looking.doing, 'looking')
    assert.equal(looking.ready.version, next)
    t.w.control('quit')
    await t.wait(() => t.w.exitCode === 0, 'Jetto ended normally')
    assert.match(t.w.outside(), /Engine confirmed stop\./)
    assert.equal(state(t).tried?.new.version, next)
    await t.wait(() => asked(t).includes('closed'), 'permission to install')
    assert.deepEqual(asked(t)[0].args, [release.path])
    release.serve('good')
    await t.w.again()
  }),

  offer('Quit during a restart leaves the one helper in charge', async (t, release) => {
    const resume = await holdHelper(t)
    t.w.control('quit')
    await t.wait(() => t.w.outside().includes('Quit already pending.'), 'Quit saw a restart')
    assert.equal((await call(t)).doing, 'installing')
    assert.equal(asked(t).length, 1)
    resume()
    await ended(t, release)
    assert.doesNotMatch(t.w.outside(), /Engine confirmed stop\./)
  }),

  offer('A restart during Quit explains the conflict, and quitting just the window leaves the agent working', async t => {
    const id = await work(t)
    const quit = async n => {
      t.w.control('quit')
      await t.wait(() => t.w.outside().split('quit blocked by active work').length === n + 1, 'the question about the agent')
    }
    await quit(1)
    const busy = await click(t)
    assert.equal(busy.kind, 'quitting')
    assert.equal(busy.problem, 'Jetto is busy quitting. Finish or cancel that first, then try the update again.')
    t.w.control('no')
    await t.wait(() => t.w.outside().includes('Quit cancelled.'), 'Quit gave the window back')
    assert.ok((await running(t)).works.length)
    await quit(2)
    t.w.control('yes')
    await t.wait(() => t.w.exitCode === 0, 'the window left')
    assert.ok(engineLives(t.data))
    assert.deepEqual(asked(t), [])
    assert.equal(state(t).tried, null)
    rmSync(gate(t))
    await t.wait(() => t.events().some(e => e.type === 'turn.done'), 'the agent finished on its own')
    await t.w.again()
    await t.click(row(id))
    await sees(t, answer, '[data-chat] .md p')
  }),

  offer('A Mac sign-out during a draft check prevents the restart', async t => {
    const other = await detach(t, await start(t, 'One apple.'))
    await other.main.hold()
    try {
      await t.run(() => new Promise(resolve => {
        const off = window.jetto.on('updates-typed', () => { off(); resolve() })
        void window.jetto.call('updates', { do: 'install', anyway: false })
      }))
      await signOut(t)
    } finally { await other.main.release() }
    await t.wait(() => t.w.exitCode === 0, 'the session ended')
    assert.deepEqual(await other.main.wrong(), [])
    assert.deepEqual(asked(t), [])
    assert.equal(state(t).tried, null)
    await t.w.again()
    await offered(t)
  }),

  offer('A Mac sign-out after the engine stops calls off the waiting helper', async t => {
    const resume = await holdHelper(t)
    await signOut(t)
    await t.wait(() => t.w.exitCode === 0, 'the session ended')
    resume()
    assert.equal(asked(t).length, 1, 'the helper got no permission to install')
    assert.throws(() => process.kill(asked(t)[0].pid, 0), { code: 'ESRCH' })
    assert.equal(state(t).tried, null)
    assert.equal(t.w.started().length, 1)
    await t.w.again()
    await offered(t)
  }),

  offer('Cancelling a Mac sign-out leaves the update on offer instead of waiting to restart', async t => {
    await work(t)
    await click(t)
    await waiting(t)
    await signOut(t)
    await t.wait(() => t.w.outside().includes('the end of the session waits for active work'), 'the sign-out question')
    t.w.control('no')
    await t.wait(() => t.w.outside().includes('Quit cancelled.'), 'the user stayed signed in')
    assert.equal((await call(t)).doing, null)
    await offered(t)
    rmSync(gate(t))
    await sees(t, answer, '[data-chat] .md p')
    assert.deepEqual(asked(t), [])
  }),

  offer('The end of a session leaves a ready update for another time', async t => {
    if (windows) win32(t, 'session')
    else t.w.control('shutdown')
    await t.wait(() => t.w.exitCode === 0, 'the session ended')
    assert.equal(state(t).tried, null)
    await t.w.again()
    await offered(t)
    assert.deepEqual(asked(t), [])
  }),

  offer('A chat cannot read an offer, change checks, cancel or install it', async t => {
    const chat = await detach(t, await start(t, 'One apple.'))
    await chat.run(() => { window.updatesHeard = 0; window.jetto.on('updates', () => window.updatesHeard++) })
    const attempts = [{ do: 'state' }, { do: 'look' }, { do: 'on', on: false }, { do: 'seen' }, { do: 'cancel' }, { do: 'install', anyway: true }]
    const refusals = await chat.run(async attempts => Promise.all(attempts.map(what =>
      window.jetto.call('updates', what).then(() => 'allowed', error => error))), attempts)
    assert.deepEqual(refusals, attempts.map(() => unavailable))
    assert.equal(await call(chat, { do: 'typed', probe: 0, any: false, now: false }), undefined, 'the draft receipt carries no update state')
    assert.equal((await call(t)).on, true)
    assert.equal((await call(t, { do: 'on', on: false })).on, false)
    assert.equal(await chat.run('window.updatesHeard'), 0)
    assert.deepEqual(asked(t), [])
    await running(chat)
    assert.deepEqual(await chat.main.wrong(), [])
  }),
]
