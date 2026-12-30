// Real windows, a real engine and a local signed release. Only the program that would put that release in place stands in.
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { delimiter, join } from 'node:path'
import { unavailable } from '../../../apps/window/src/contract.ts'
import { engineLives } from '../../../apps/window/src/locks.ts'
import { assert, shop, str, windows } from './lib.mjs'
import { current, next, releases } from './test-release.mjs'
import { sees } from './things.mjs'
import { box, detach, own, row, start } from './windows.mjs'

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

function offer(name, body, { site = false, helper = true } = {}) {
  const flow = releases(name, async (t, release) => {
    await atRest(t)
    await call(t, { do: 'look' })
    await offered(t)
    assert.equal((await call(t)).ready.version, next)
    await body(t, release)
  }, { busy: true, every: 200, recent: true })
  const options = flow[2], seed = options.seed
  options.seed = args => {
    const env = seed(args)
    if (helper) env.JETTO_TEST_HELPER = standIn
    if (site && !windows) {
      // The pretend agent invokes PowerShell on every system. Run its one command through the local shell here.
      writeFileSync(join(args.top, 'powershell'), '#!/bin/sh\nexec /bin/sh -c "$4"\n', { mode: 0o700 })
      env.PATH = args.top + delimiter + process.env.PATH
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
  const shown = await t.run('performance.now()')
  await t.until(`performance.now() >= ${shown + 600}`, 'the dialog accepts a new click')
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

async function website(t) {
  const address = createServer()
  await new Promise(resolve => address.listen(0, '127.0.0.1', resolve))
  const { port } = address.address()
  await new Promise(resolve => address.close(resolve))
  const dir = shop(join(t.top, 'shop'), { git: false })
  writeFileSync(join(dir, 'site.cjs'), `require('node:http').createServer((req, res) => res.end('The shop')).listen(${port}, '127.0.0.1')`)
  await t.folder(dir, 'shop')
  const command = windows ? "Start-Process node -WindowStyle Hidden -ArgumentList 'site.cjs'; Start-Sleep 99" : 'node site.cjs &'
  const name = 'localhost:' + port
  await t.say(`serve: ${command} || Visit http://${name}/.`)
  await sees(t, name, '[data-chat] .md p', 30_000)
  await t.wait(() => t.events().some(e => e.type === 'turn.done'), 'the agent finished starting the site')
  const visit = async () => {
    try { return await (await fetch('http://127.0.0.1:' + port, { signal: AbortSignal.timeout(3000) })).text() }
    catch { return null }
  }
  await t.wait(async () => await visit() === 'The shop', 'the website answers')
  assert.deepEqual((await running(t)).runs, [name])
  return { name, visit }
}

export default [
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

  offer('Cancelling a waiting restart leaves the chat working and a new click works', async (t, release) => {
    await work(t)
    await click(t)
    await waiting(t)
    await t.click('.nav.upd')
    await action(t, 'Don’t restart')
    await offered(t)
    await t.key('Escape')
    await minuteLater(t)
    rmSync(gate(t))
    await sees(t, answer, '[data-chat] .md p')
    const s = await call(t)
    assert.equal(s.doing, null)
    assert.equal(s.calm, null)
    assert.deepEqual(asked(t), [])
    await running(t)
    await t.click('.nav.upd')
    await action(t, 'Restart now')
    await ended(t, release)
  }),

  offer('A restart names the website and stops it only after Restart anyway', async (t, release) => {
    const { name, visit } = await website(t)
    await t.key(',', { ctrl: true })
    await t.click('button.nav', 'General')
    await t.click('.set-version button', 'Restart now')
    const warning = () => t.until(`document.querySelector('.upd-d .upd-n')?.innerText.includes(${str('This ends “' + name + '”')})`, 'the name of the website')
    await warning()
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
    assert.deepEqual(await chat.main.wrong(), [])
  }),

  offer('A draft arriving after the engine stops calls off the helper and brings the engine back', async t => {
    const id = await start(t, 'One apple.'), chat = await detach(t, id)
    const hold = join(t.data, 'hold')
    writeFileSync(hold, '')
    await t.run('void window.jetto.call("updates", {do:"install", anyway:false})')
    await t.wait(() => asked(t).length && !engineLives(t.data), 'a helper waiting and a stopped engine')
    await blockSave(chat)
    await chat.say(draft, { send: false })
    rmSync(hold)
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
    await running(t)
    await t.click('.nav.upd')
    await sees(t, 'Jetto was still working.', '.upd-why')
    assert.equal(asked(t).length, 1)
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
