// Use the same driver for every page. The sidebar belongs to the main window alone.
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { bytes } from '../../../apps/window/src/icon.ts'
import { calls, unavailable } from '../../../apps/window/src/contract.ts'
import { makePdf } from '../see-files.mjs'
import { withWindow } from '../window/launch.mjs'
import { drop } from './attachments.mjs'
import { crash } from './crash.mjs'
import { assert, helpers, sleep, str } from './lib.mjs'
import { chat, drawn, makePng, open, sees } from './things.mjs'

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
    await b.key('k', { ctrl: true })
    await t.until('document.activeElement.matches(\'input[aria-label="Search"]\')', 'Search opened in the main window')
    assert.equal(await b.run('!!document.querySelector(\'input[aria-label="Search"]\')'), false)
    await t.key('Escape')
    await t.until('!document.querySelector(\'input[aria-label="Search"]\')', 'the search closed')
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

  // Chromium keeps what a page writes to itself for about a second. A window that closed has promised more than that.
  ['A closed chat keeps its draft, or its empty box after a message, when Jetto is killed right after', async t => {
    const id = await start(t, 'Apple.')
    const words = () => t.run(id => JSON.parse(localStorage.getItem('draft:' + id)), id)
    const leave = async (by, chat, text) => {
      await by(chat).catch(closing)
      await closed(t, chat, id)
      assert.equal(await words(), text)
      await sleep(300)
      await t.w.again()
      await t.click(row(id))
      await t.until(`${box} === ${str(text ?? '')}`, 'the box as the chat left it')
      assert.equal(await words(), text)
    }
    let text = ''
    for (const by of [close, ownKey]) {
      const a = await detach(t, id)
      text += 'Not sent. '
      await a.say('Not sent. ', { send: false })
      await leave(by, a, text)
    }
    for (const by of [close, ownKey]) {
      const a = await detach(t, id), sent = t.events().filter(e => e.type === 'message.user').length
      await a.say(by === close ? 'Now.' : 'say: A pear.', { send: false })
      await sleep(2000) // The words are on the disk. The empty box has to replace them there.
      await a.key('Enter')
      await t.wait(() => t.events().filter(e => e.type === 'message.user').length === sent + 1, 'the message')
      await a.until(box + ' === ""', 'the empty box')
      await leave(by, a, null)
    }
  }],

  ['A chat can come back while its window is still opening', async t => {
    const id = await start(t, 'Apple.')
    await t.say('Remember this', { send: false })
    await t.until(`JSON.parse(localStorage.getItem("draft:${id}")) === "Remember this"`, 'the saved draft')
    await t.run(async task => {
      await window.jetto.call('windows', { do: 'open', task })
      await window.jetto.call('windows', { do: 'leave', task, then: 'open' })
    }, id)
    await t.wait(async () => (await windows(t, { do: 'list' })).length === 0 && await t.w.pages() === 1, 'the new window went away')
    await t.until(box + ' === "Remember this"', 'the saved draft in the main window')
    assert.doesNotMatch(t.w.outside(), /Question /)
    assert.ok(!existsSync(join(t.data, 'webview/window.log')))
  }],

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

  ['A missing save asks after fifteen seconds and its late answer cannot close the chat', async t => {
    const id = await start(t, 'Still here.'), a = await detach(t, id)
    await a.say('Half a sentence', { send: false })
    await a.main.hold()
    try {
      const began = performance.now()
      await windows(t, { do: 'leave', task: id, then: 'open' })
      await t.wait(() => t.w.outside().includes('Question ["Close this chat window?","Close anyway","Keep open"]'), 'the choice after a missing save', 40_000)
      assert.ok(performance.now() - began >= 14900, 'Jetto allowed fifteen seconds to save')
    } finally { await a.main.release() }
    await a.until(box + ' === "Half a sentence"', 'the draft after Keep open')
    // The first request reaches the page as soon as it can run again.
    await a.run('new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))')
    assert.deepEqual((await windows(t, { do: 'list' })).map(w => w.task), [id])
    await a.key('w', { ctrl: true }).catch(closing)
    await closed(t, a, id)
    await t.click(row(id))
    await t.until(box + ' === "Half a sentence"', 'the draft after the next close')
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

  ['Two data folders each keep the drafts and preferences of their own chat windows', async t => {
    const first = await start(t, 'First folder.'), a = await detach(t, first)
    await a.run('localStorage.setItem("profile-check", "red")')
    await a.say('Red kite', { send: false })
    await t.until('localStorage.getItem("profile-check") === "red"', 'the first preference')
    await withWindow(() => '', async other => {
      const u = helpers(other)
      const second = await start(u, 'Second folder.'), b = await detach(u, second)
      assert.equal(await b.run('localStorage.getItem("profile-check")'), null)
      assert.equal(await b.run(id => localStorage.getItem('draft:' + id), first), null)
      await b.run('localStorage.setItem("profile-check", "green")')
      await b.say('Green kite', { send: false })
      for (const [main, id, colour, words] of [[t, first, 'red', 'Red kite'], [u, second, 'green', 'Green kite']]) {
        await main.w.again({ close: true })
        const again = await own(main, id)
        await again.until(box + ' === ' + str(words), 'the draft of this folder after restart')
        assert.equal(await again.run('window.jetto.call("data_folder")'), main.data)
        assert.equal(await again.run('localStorage.getItem("profile-check")'), colour)
        assert.equal(await main.run('localStorage.getItem("profile-check")'), colour)
        assert.deepEqual(await again.main.wrong(), [])
        assert.deepEqual(await main.main.wrong(), [])
      }
    })
  }],

  ['Returning a chat puts it beside the active chat and deleting another closes only its window', async t => {
    if (await t.run('innerWidth < 1200')) {
      await t.main.send('Emulation.setDeviceMetricsOverride', { width: 1360, height: 860, deviceScaleFactor: 0, mobile: false })
    }
    const first = await start(t, 'First.'), second = await start(t, 'Second.'), third = await start(t, 'Third.')
    const b = await detach(t, third)
    await t.click(row(second))
    await t.until(`!!document.querySelector('${row(second)}.on')`, 'the second chat')
    const a = await detach(t, second)
    await a.say('Beside the first', { send: false })
    await t.click(row(first))
    await t.until(`!!document.querySelector('${row(first)}.on')`, 'the first chat')
    await choice(a, 'Put beside the main chat').catch(closing)
    await closed(t, a, second)
    await t.until('document.querySelectorAll("[data-col-x]").length === 2', 'two chats side by side')
    assert.deepEqual(await t.run('[...document.querySelectorAll("[data-col]")].map(e => e.dataset.col)'), [first, second])
    await t.until(`document.querySelector('[data-col="${second}"] .box textarea')?.value === 'Beside the first'`, 'the draft came beside the first chat')
    await t.engine('task.delete', { task: third })
    await closed(t, b, third)
    await sees(t, 'is deleted', '.toast')
    assert.equal(await t.run('document.querySelectorAll("[data-col]").length'), 2)
  }],

  ['Two windows can answer the same question but the engine accepts one answer', async t => {
    await t.say('A question please')
    const q = await t.wait(() => t.events().find(e => e.type === 'question.asked'), 'the question')
    await t.until(`!!document.querySelector('${row(q.task)}.on')`, 'the chat with the question')
    const a = await detach(t, q.task)
    await a.until('!!document.querySelector("section.card")', 'the question in its own window')
    const question = q.data.question
    const given = question.parts.map(part => ({ answers: [part.answers[0].id], text: null }))
    const args = { task: q.task, question: question.id, given }
    const answer = page => page.run(args => new Promise(resolve => {
      const id = 900001
      const off = window.jetto.on('engine', text => {
        const reply = JSON.parse(text)
        if (reply.t === 'reply' && reply.id === id) { off(); resolve(reply.result) }
      })
      window.jetto.send(JSON.stringify({ id, cmd: 'task.answer', args }))
    }), args)
    const replies = await Promise.all([answer(a), answer(t)])
    assert.ok(replies.some(reply => reply.ok))
    await a.until('!document.querySelector("section.card")', 'the question was answered')
    assert.equal(t.events().filter(e => e.type === 'question.answered' && e.data.question === question.id).length, 1)
    assert.deepEqual(await a.main.wrong(), [])
  }],

  ['A PDF and a web page open beside a chat in its own window', async t => {
    const sea = [28, 107, 120]
    const garden = '<!doctype html><body style="background:#1c6b78">Garden<script>document.body.style.background="#e8a37a"</script>'
    await chat(t, { 'Tide.pdf': makePdf(2), 'Garden.html': garden })
    const id = await t.task(), a = await detach(t, id)
    await open(a, 'Tide.pdf')
    await sees(a, '2 pages', '.fp footer')
    await drawn(a, '.fp .see-f', [sea, [232, 163, 122]], 'the PDF in the separate window')
    await open(a, 'Garden.html')
    await sees(a, 'Scripts are off', '.see-l')
    await drawn(a, '.fp .see-f', [sea], 'the web page in the separate window', 0.5)
    assert.equal(await a.main.frame('/page/', 'typeof window.jetto'), 'undefined')
    await a.click('.see-l .b', 'Run scripts')
    await drawn(a, '.fp .see-f', [[232, 163, 122]], 'the script ran in its own frame', 0.5)
    assert.equal(await a.main.frame('/page/', 'typeof window.jetto'), 'undefined')
    assert.equal(await t.run('!!document.querySelector(".fp")'), false)
    assert.deepEqual(await a.main.wrong(), [])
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

  ['A main page crash and an engine restart leave the chat connected', async t => {
    const id = await start(t, 'Apple.'), a = await detach(t, id)
    await a.say('Fresh pears', { send: false })
    await crash(t, 1)
    await t.until(`!!document.querySelector('${row(id)} [aria-label="In its own window"]')`, 'the main page found the same chat window')
    assert.equal(await a.run(box), 'Fresh pears')
    await a.run(() => {
      window.snapshots = 0
      window.jetto.on('engine', text => { if (JSON.parse(text).t === 'snapshot') window.snapshots++ })
    })
    const [pid] = t.w.engines()
    assert.ok(pid > 1 && pid !== t.w.pid && t.w.started().includes(pid))
    process.kill(pid, 'SIGKILL')
    await a.until('window.snapshots === 1', 'the chat connected to the replacement engine')
    await a.key('Enter')
    await sees(a, 'I looked at it again.', '[data-chat] .md p')
    await a.say('And apples', { send: false })
    await close(a)
    await closed(t, a, id)
    await t.click(row(id))
    await t.until(box + ' === "And apples"', 'the draft after the engine restarted')
    assert.equal(t.w.engines().length, 1)
    assert.equal(t.w.started().length, 2)
    assert.equal(t.events().filter(e => e.type === 'message.user' && e.data.text === 'Fresh pears').length, 1)
  }],

  ['Four crashes of one chat return it with its draft and leave the other window alone', async t => {
    const first = await start(t, 'Apples.'), second = await start(t, 'Pears.')
    const b = await detach(t, second)
    await t.click(row(first))
    await t.until(`!!document.querySelector('${row(first)}.on')`, 'the first chat')
    const a = await detach(t, first)
    const loads = id => [...t.w.outside().matchAll(new RegExp('^Chat ' + id + ' loaded in (\\d+)\\.$', 'gm'))].map(m => Number(m[1]))
    const other = await t.wait(() => loads(first)[0], 'the renderer of the first chat')
    const engine = t.w.engines()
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

  ['While one chat waits for its page, another gets one window and keeps its last letters', async t => {
    const first = await start(t, 'Apples.'), second = await start(t, 'Pears.')
    const a = await detach(t, second)
    const loads = () => [...t.w.outside().matchAll(new RegExp('^Chat ' + second + ' loaded in (\\d+)\\.$', 'gm'))].map(m => Number(m[1]))
    const stop = async n => {
      const pid = await t.wait(() => loads()[n - 1], 'the renderer of the second chat')
      assert.ok(pid > 1 && ![t.w.pid, ...t.w.engines(), Number(t.w.outside().match(/Interface loaded in (\d+)\./)[1])].includes(pid))
      process.kill(pid, 'SIGKILL')
    }
    for (let n = 1; n <= 2; n++) {
      await stop(n)
      await t.wait(() => loads()[n], 'the new renderer of the second chat')
      await a.until(`${box} !== undefined`, 'the chat after the crash')
    }
    // The third time Jetto waits four seconds, and meanwhile this window has no page that can hear anything.
    await stop(3)
    await t.wait(() => t.w.outside().includes('Page stopped. Trying again after 4000 ms.'), 'the wait after the third crash')
    await t.click(row(first))
    await t.until(`!!document.querySelector('${row(first)}.on')`, 'the first chat')
    const b = await detach(t, first)
    assert.notEqual(await t.task(), first, 'the main window gave the chat away')
    await b.say('The last plum', { send: false })
    // Quit would ask, because one page gives no answer.
    if (process.platform === 'win32') t.w.control('end')
    else process.kill(t.w.pid, 'SIGTERM')
    await t.wait(() => t.w.exitCode === 0, 'the end of Jetto')
    assert.equal(loads().length, 3, 'the page of the second chat was still away')
    await t.w.again()
    const again = await own(t, first)
    await again.until(`${box} === 'The last plum'`, 'every letter')
  }],
]
