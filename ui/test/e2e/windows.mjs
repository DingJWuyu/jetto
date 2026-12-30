// Use the same driver for every page. The sidebar belongs to the main window alone.
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { bytes } from '../../../apps/window/src/icon.ts'
import { calls, unavailable } from '../../../apps/window/src/contract.ts'
import { drop } from './attachments.mjs'
import { assert, helpers, str } from './lib.mjs'
import { makePng, sees } from './things.mjs'

const ownKey = t => t.key('n', { ctrl: true, shift: true })
export const row = id => '.nav.task[data-key="' + id + '"]'
export const box = 'document.querySelector(".box textarea")?.value'
export const windows = (t, what) => t.run(what => window.jetto.call('windows', what), what)

export async function start(t, answer) {
  if (await t.task()) await t.key('n', { ctrl: true })
  await t.until('!document.querySelector(".title h1") && !!document.querySelector(".start textarea")', 'the new chat')
  await t.say('say: ' + answer)
  await sees(t, answer, '[data-chat] .md p')
  await t.until('!!document.querySelector(".nav.task.on") && !document.querySelector(".leaving, .send.stop")', 'the chat at rest')
  return t.task()
}

export async function own(t, id, from = t.w.outside().lastIndexOf('Started engine ')) {
  await t.wait(() => t.w.outside().slice(Math.max(0, from)).includes('Chat ' + id + ' shown.'), 'the separate window on the desktop')
  const page = await t.w.page(target => target.url === 'jetto://app/?chat=' + id)
  await page.send('Emulation.setFocusEmulationEnabled', { enabled: true })
  const chat = helpers({ ...t.w, main: page, shot: page.shot })
  await chat.until('!!document.querySelector(".title h1") && !!document.querySelector(".box textarea")', 'the chat in its own window')
  return chat
}

export async function detach(t, id) {
  const from = t.w.outside().length
  await ownKey(t)
  await t.until(`!!document.querySelector('${row(id)} [aria-label="In its own window"]')`, 'the sidebar marks the chat in its own window')
  return own(t, id, from)
}

export const kept = t => JSON.parse(readFileSync(join(t.data, 'windows.json'), 'utf8'))
// The renderer may be gone before the key-up or the reply. The main window checks the outcome.
const closing = error => { if (error.message !== 'The page closed') throw error }
export const close = t => t.run('void window.jetto.call("window", { do: "close" })').catch(closing)
export const choice = async (t, name) => {
  await t.click('button', 'More for this task')
  await t.click('.menu .mi', name)
}
export async function closed(t, chat, id) {
  await t.wait(async () => !(await windows(t, { do: 'list' })).some(w => w.task === id), 'the main window has the chat')
  await t.wait(async () => await t.w.pages() === 1 + (await windows(t, { do: 'list' })).length, 'the window closed')
  await t.until(`!document.querySelector('${row(id)} [aria-label="In its own window"]')`, 'the sidebar agrees')
  assert.deepEqual(await chat.main.wrong(), [])
  assert.ok(!existsSync(join(t.data, 'webview/window.log')), 'no error while the window went away')
}

export default [
  ['Two chats have their own windows and each message goes once', async t => {
    const first = await start(t, 'One apple.'), second = await start(t, 'Two pears.')
    assert.notEqual(first, second)
    await t.say('Half a thought', { send: false })
    const b = await detach(t, second)
    await b.until(`${box} === 'Half a thought'`, 'the draft from the main window')
    assert.notEqual(await t.task(), second)
    await t.click(row(first))
    await t.until(`document.querySelector('.nav.task.on')?.dataset.key === ${str(first)}`, 'the first chat again')
    const a = await detach(t, first)
    assert.equal(await t.w.pages(), 3)
    assert.deepEqual((await windows(t, { do: 'list' })).map(w => w.task), [second, first])
    assert.equal(await a.run('!!document.querySelector(".side, .show-side")'), false)
    await a.until(`document.title === 'say: One apple. - Jetto'`, 'the name of the chat')
    await t.engine('task.set', { task: first, title: 'Orchard', setting: null, model: null, effort: null })
    await a.until(`document.title === 'Orchard - Jetto' && document.querySelector('.title h1')?.innerText === 'Orchard'`, 'the new name')
    const shown = t.w.outside().length
    await t.click(row(second))
    await t.wait(() => t.w.outside().slice(shown).includes('Chat ' + second + ' shown.'), 'a sidebar click brought the same window forward')
    assert.equal(await t.w.pages(), 3)
    assert.notEqual(await t.task(), second)
    const width = await a.run('innerWidth')
    await choice(a, 'Make narrow')
    await a.until('innerWidth === 480', 'a narrow chat')
    await choice(a, 'Stay on top')
    await t.wait(() => kept(t).some(w => w.task === first && w.top && w.wide === width), 'the pin and previous width are kept')
    assert.deepEqual(await windows(b, { do: 'list' }), [
      { task: second, top: false, narrow: false }, { task: first, top: true, narrow: true },
    ])
    await a.until('!document.querySelector(".menu")', 'the window menu closed')
    await a.shot('A narrow chat')
    await choice(a, 'Make wide')
    await a.until('innerWidth === ' + width, 'the original width')
    await a.say('say: A single answer.')
    await sees(a, 'I looked at it again.', '[data-chat] .md p')
    assert.deepEqual(t.events().filter(e => e.type === 'message.user' && e.data.text === 'say: A single answer.').map(e => e.task), [first])
    assert.equal(await b.run(box), 'Half a thought')
    for (const chat of [a, b]) assert.deepEqual(await chat.main.wrong(), [])
  }],

  ['Closing a chat hands over its draft and leaves its agent running', async t => {
    const gate = join(t.data, 'wait-for-desk')
    writeFileSync(gate, '')
    await t.say('first: echo apple\nsay: Still working.')
    const id = await t.until('document.querySelector(".nav.task.on")?.dataset.key', 'the working chat')
    await t.until('!!document.querySelector(".chat .box textarea")', 'the next message box')
    const a = await detach(t, id)
    await a.say('Not sent', { send: false })
    await close(a)
    await closed(t, a, id)
    assert.ok(!t.events().some(e => e.type === 'turn.done' || e.type === 'turn.stopped'))
    await t.click(row(id))
    await t.until(`${box} === 'Not sent'`, 'the draft after Close')
    const b = await detach(t, id)
    await b.say(' yet', { send: false })
    await ownKey(b).catch(closing)
    await closed(t, b, id)
    await t.until(`document.querySelector('.nav.task.on')?.dataset.key === ${str(id)} && ${box} === 'Not sent yet'`, 'the draft and chat came back together')
    rmSync(gate)
    await sees(t, 'Still working.', '[data-chat] .md p')
    assert.equal(t.events().filter(e => e.type === 'message.user').length, 1)
  }, { env: { JETTO_FAKE_COMMAND_GATE: '1' } }],

  ['A failed save keeps the chat, asks on the second try and blocks Quit', async t => {
    const id = await start(t, 'A pear.'), a = await detach(t, id)
    await a.run(task => {
      const put = Storage.prototype.setItem
      Storage.prototype.setItem = function (key, value) {
        if (key === 'draft:' + task) throw new DOMException('Full', 'QuotaExceededError')
        put.call(this, key, value)
      }
      window.again = () => { Storage.prototype.setItem = put }
    }, id)
    await a.say('Keep these words', { send: false })
    const questions = () => t.w.outside().split('\n').filter(s => s.startsWith('Question ')).map(s => JSON.parse(s.slice(9)))
    for (let i = 1; i <= 2; i++) {
      const at = t.w.outside().length
      await close(a)
      await t.wait(() => t.w.outside().slice(at).includes('Chat ' + id + ' shown.'), 'the chat came back after attempt ' + i)
      await sees(a, 'Couldn’t save', '.toast')
      assert.equal(await a.run(box), 'Keep these words')
      assert.equal(await t.w.pages(), 2)
      assert.deepEqual(questions(), i === 1 ? [] : [['Close this chat window?', 'Close anyway', 'Keep open']])
    }
    t.w.control('quit')
    await t.wait(() => t.w.outside().includes('Quit cancelled.'), 'Quit waits for the unsaved detached draft')
    assert.deepEqual(questions().at(-1), ['Jetto is still open', 'OK'])
    await a.run('window.again()')
    await close(a)
    await closed(t, a, id)
    await t.click(row(id))
    await t.until(`${box} === 'Keep these words'`, 'the saved text after retry')
  }],

  ['Quit saves both separate drafts and a quiet start waits to restore their windows', async t => {
    const first = await start(t, 'Apples.'), second = await start(t, 'Pears.')
    const b = await detach(t, second)
    await t.click(row(first))
    await t.until(`!!document.querySelector('${row(first)}.on')`, 'the first chat')
    const a = await detach(t, first)
    await a.say('For the apples', { send: false })
    await b.say('For the pears', { send: false })
    await t.w.again({ close: true, args: ['--tray'] })
    await t.wait(() => t.w.outside().includes('Quiet start.'), 'only the hidden main window at sign-in')
    assert.equal(await t.w.pages(), 1)
    assert.deepEqual(kept(t).map(w => w.task), [second, first])
    assert.equal(t.w.tryStart(), 0)
    const again = await own(t, first), other = await own(t, second)
    await again.until(`${box} === 'For the apples'`, 'the first draft')
    await other.until(`${box} === 'For the pears'`, 'the second draft')
    await t.until('document.querySelectorAll(\'[aria-label="In its own window"]\').length === 2', 'both sidebar marks after restart')
    await again.run('localStorage.setItem("test-preference", "1")')
    await t.until('localStorage.getItem("test-preference") === "1"', 'the same preferences')
    assert.deepEqual(await again.main.wrong(), [])
    assert.deepEqual(await other.main.wrong(), [])
  }],

  ['A chat cannot use any call that belongs to the main window', async t => {
    const first = await start(t, 'First.'), second = await start(t, 'Second.')
    const a = await detach(t, second)
    const mainOnly = Object.entries(calls).filter(([, who]) => who === 'main').map(([name]) => name)
    const attempts = {
      app_icon: null, startup: null, set_startup: { on: true }, notification_sounds: { edit: null },
      news_sound: { kinds: ['asked'] }, allow_sandbox: null,
    }
    assert.deepEqual(Object.keys(attempts).sort(), mainOnly.sort())
    const denied = await a.run(async (attempts, bytes, first) => {
      // The page can change its address, but that does not make it the main window.
      history.replaceState(null, '', '/')
      const failures = []
      attempts.app_icon = new Uint8Array(bytes)
      const check = async (name, args) => {
        try { await window.jetto.call(name, args); failures.push('allowed: ' + name) }
        catch (error) { failures.push(error) }
      }
      for (const [name, args] of Object.entries(attempts)) await check(name, args)
      await check('windows', { do: 'open', task: first })
      await check('windows', { do: 'leave', task: first, then: 'open' })
      await check('updates', { do: 'state' })
      return failures
    }, attempts, bytes, first)
    assert.deepEqual(denied, Array(mainOnly.length + 3).fill(unavailable))
    assert.equal(await t.run('window.jetto.call("startup")'), false)
    assert.deepEqual((await windows(t, { do: 'list' })).map(w => w.task), [second])
    for (const task of ['../x', 'a b', '', 'x'.repeat(65)]) await assert.rejects(windows(t, { do: 'open', task }))
    for (const verb of ['top', 'narrow', 'done', 'blocked']) await assert.rejects(windows(t, { do: verb, on: true, attempt: 1, draft: {} }))
    assert.equal(await t.w.pages(), 2)
    assert.deepEqual(await a.main.wrong(), [])
  }],

  ['A dropped picture goes only to the window under the pointer', async t => {
    const first = await start(t, 'Apples.'), second = await start(t, 'Pears.')
    const a = await detach(t, second)
    await t.click(row(first))
    await t.until(`!!document.querySelector('${row(first)}.on')`, 'a different chat in the main window')
    const path = join(t.top, 'Garden.png'), image = makePng(237, 125, [28, 107, 120])
    writeFileSync(path, image)
    await drop(a, [path], '.chat')
    await a.until('document.querySelector(".box .chip img")?.naturalWidth === 237', 'only the detached composer has the picture')
    assert.equal(await t.run('!!document.querySelector(".box .chip")'), false)
    await a.say('A picture in a separate window')
    await sees(a, 'I looked at it again.', '[data-chat] .md p')
    const sent = t.events().filter(e => e.type === 'message.user' && e.data.files?.length)
    assert.deepEqual(sent.map(e => e.task), [second])
    assert.deepEqual(readFileSync(sent[0].data.files[0]), image)
    assert.deepEqual(await a.main.wrong(), [])
  }],

  ['Four crashes of one chat return it with its draft and leave the other window alone', async t => {
    const first = await start(t, 'Apples.'), second = await start(t, 'Pears.')
    const b = await detach(t, second)
    await t.click(row(first))
    await t.until(`!!document.querySelector('${row(first)}.on')`, 'the first chat')
    const a = await detach(t, first)
    const loads = id => [...t.w.outside().matchAll(new RegExp('^Chat ' + id + ' loaded in (\\d+)\\.$', 'gm'))].map(m => Number(m[1]))
    const [other] = loads(first), engine = t.w.engines()
    const main = Number(t.w.outside().match(/Interface loaded in (\d+)\./)[1])
    await b.say('A draft that stays', { send: false })
    await t.until(`JSON.parse(localStorage.getItem('draft:${second}')) === 'A draft that stays'`, 'the draft has reached shared storage')
    await a.say('No reload here', { send: false })
    for (let n = 1; n <= 4; n++) {
      const pid = await t.wait(() => loads(second)[n - 1], 'the current renderer of the second chat')
      assert.ok(pid > 1 && ![main, other, t.w.pid, ...engine].includes(pid), 'this test ends only the renderer of the second chat')
      process.kill(pid, 'SIGKILL')
      if (n < 4) {
        await t.wait(() => loads(second)[n], 'the new renderer of the second chat')
        await b.until(`${box} === 'A draft that stays'`, 'the draft after the crash')
        await sees(b, 'The window had stopped.', '.toast')
        assert.equal(await b.run('window.jetto.call("came_back")'), null)
      }
      assert.equal(await a.run(box), 'No reload here')
    }
    await closed(t, b, second)
    await t.until(`!!document.querySelector('${row(second)}.on') && ${box} === 'A draft that stays'`, 'the main window took back the chat and draft')
    assert.deepEqual(t.w.outside().match(/^Page stopped\..*$/gm), [
      'Page stopped. Trying again after 0 ms.', 'Page stopped. Trying again after 1000 ms.',
      'Page stopped. Trying again after 4000 ms.', 'Page stopped.',
    ])
    assert.deepEqual(loads(first), [other])
    assert.equal(await t.w.pages(), 2)
    assert.deepEqual(t.w.engines(), engine)
    await a.key('Enter')
    await sees(a, 'I looked at it again.', '[data-chat] .md p')
    assert.deepEqual(t.events().filter(e => e.type === 'message.user').map(e => e.data.text).sort(),
      ['No reload here', 'say: Apples.', 'say: Pears.'])
    assert.deepEqual(await a.main.wrong(), [])
  }],
]
