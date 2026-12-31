// The test desktop records the XML that Windows takes, on every system.
import { existsSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { crash } from './crash.mjs'
import { assert, shop, str } from './lib.mjs'
import { card, sees, still } from './things.mjs'
import { detach, row } from './windows.mjs'

const notices = t => t.w.outside().split('\n').filter(line => /^(tell |take back )/.test(line))
const asked = t => t.events().filter(e => e.type === 'question.asked')
const answers = t => t.events().filter(e => e.type === 'question.answered')
async function answer(t, button) {
  await still(t)
  await t.click('section.card .acts button', button)
}

async function outside(t) {
  await t.folder(shop(join(t.top, 'shop')), 'shop')
  await t.mode('Ask me')
  await t.say('fix the total')
  await t.until(card('Run this command?'), 'the command about to run')
  const task = await t.task(), question = asked(t)[0].data.question.id
  await t.wait(() => /^waiting 1$/m.test(t.w.outside()), 'the first question on the desktop')
  const first = notices(t)
  assert.equal(first.length, 1)
  assert.ok(first[0].startsWith('tell <toast launch="open|' + task + '">'))
  assert.match(first[0], /<text>fix the total<\/text><text>Run this command\?<\/text><text>npm test<\/text>/)
  for (const [verb, label] of [['allow', 'Allow'], ['deny', 'Decline']]) {
    assert.ok(first[0].includes(`<action content="${label}" arguments="${verb}|${task}|${question}" activationType="foreground"/>`))
  }
  await answer(t, 'Allow once')
  await t.until(card('Change this file?'), 'the proposed edit')
  await answer(t, 'Decline')
  await sees(t, 'Okay, I left that out.', '[data-chat] .md p')
  await t.wait(() => notices(t).length >= 5, 'the answer and both withdrawals')
  const back = 'take back ' + task
  assert.deepEqual(answers(t).map(e => e.data.given[0].answers), [['allow'], ['deny']])
  await t.key('n', { ctrl: true })
  await t.until('!!document.querySelector(".start textarea")', 'a new task')
  await t.mode('Full access')
  await t.say('fail')
  await t.until('!!document.querySelector(".halt-r")', 'the failed chat')
  const other = await t.task()
  assert.ok(other && other !== task)
  await t.wait(() => notices(t).length >= 6, 'the failure on the desktop')
  const before = notices(t)
  assert.equal(before.length, 6)
  assert.equal(before[1], back)
  assert.equal(before[3], back)
  assert.ok(before[2].includes(`launch="open|${task}"`))
  assert.match(before[2], /<text>Change this file\?<\/text><text>Open Jetto to answer\.<\/text>/)
  assert.doesNotMatch(before[2], /<action/)
  assert.ok(before[4].includes(`launch="open|${task}"`))
  assert.match(before[4], /<text>The test agent answered<\/text>/)
  assert.ok(before[5].includes(`launch="open|${other}"`))
  assert.match(before[5], /<text>Stopped: Your Claude plan is used up for now\.<\/text>/)
  for (const line of before.filter(s => s.startsWith('tell '))) assert.ok(line.endsWith('<audio silent="true"/></toast>'))

  await t.run(() => {
    window.jetto.on('engine', text => { if (JSON.parse(text).t === 'snapshot') window.reconnected = true })
  })
  const [pid] = t.w.engines()
  assert.ok(pid > 1 && pid !== t.w.pid && t.w.started().includes(pid))
  process.kill(pid, 'SIGKILL')
  await t.until('window.reconnected', 'the list from the new engine')
  assert.equal(t.w.started().length, 2)
  assert.deepEqual(notices(t), before)
  command(t, before[0].match(/launch="([^"]+)"/)[1])
  await t.until(`!!document.querySelector('${row(task)}.on')`, 'the old notification opens the chat')
  await sees(t, 'Okay, I left that out.', '[data-chat] .md p')
}

const command = (t, what) => t.w.control('act ' + what)

async function button(t, word, line) {
  await t.until(card('Run this command?'), 'the question about ' + line)
  const xml = await t.wait(() => notices(t).find(s => s.includes('<text>' + line + '</text>')), 'the buttons for ' + line)
  const action = [...xml.matchAll(/<action content="([^"]+)" arguments="([^"]+)"/g)].find(m => m[1] === word)
  assert.ok(action)
  return action[2]
}

async function buttons(t) {
  await t.mode('Ask me')
  await t.run(() => {
    window.privateReplies = []
    window.jetto.on('engine', text => {
      const reply = JSON.parse(text)
      if (reply.t === 'reply' && reply.id >= 2 ** 50) window.privateReplies.push(reply.id)
    })
  })
  await t.say('first: echo apple\nsay: The apple is red.')
  const allow = await button(t, 'Allow', 'echo apple')
  command(t, allow + '\nact ' + allow)
  await sees(t, 'You chose Allow once: echo apple', '[data-chat]')
  await sees(t, 'That command is done.', '[data-chat] .md p')
  await sees(t, 'The apple is red.', '[data-chat] .md p')
  await t.until('!document.querySelector("section.card, .send.stop")', 'the first turn ended')
  await t.say('run: echo pear')
  const deny = await button(t, 'Decline', 'echo pear')
  command(t, allow + '\nact ' + deny)
  await sees(t, 'You chose Decline: echo pear', '[data-chat]')
  await sees(t, 'Okay, I left that out.', '[data-chat] .md p')
  await t.until('!document.querySelector("section.card, .send.stop")', 'the second question went away')
  const task = await t.task(), questions = asked(t).map(e => e.data.question.id)
  assert.equal(questions.length, 2)
  assert.notEqual(questions[0], questions[1])
  assert.deepEqual([allow, deny], [`allow|${task}|${questions[0]}`, `deny|${task}|${questions[1]}`])
  assert.deepEqual(answers(t).map(e => [e.data.question, ...e.data.given[0].answers]),
    [[questions[0], 'allow'], [questions[1], 'deny']])
  assert.equal(t.w.outside().match(/^Answer from a notification\.$/gm)?.length, 2)
  assert.deepEqual(await t.run('window.privateReplies'), [])
}

// After the second crash Jetto waits a second with the next page. The notification is on the desktop all that time.
async function away(t) {
  await t.mode('Ask me')
  await t.say('first: echo apple\nsay: The apple is red.')
  const allow = await button(t, 'Allow', 'echo apple')
  await crash(t, 1)
  await t.until('!!document.querySelector(".nav.task")', 'the list after the first crash')
  const page = Number([...t.w.outside().matchAll(/^Interface loaded in (\d+)\.$/gm)].at(-1)[1])
  assert.ok(page > 1 && page !== t.w.pid && !t.w.engines().includes(page))
  process.kill(page, 'SIGKILL')
  await t.wait(() => t.w.outside().includes('Page stopped. Trying again after 1000 ms.'), 'the wait without a page')
  command(t, allow)
  await t.wait(() => answers(t).length === 1, 'the answer')
  await t.wait(() => t.w.outside().match(/^Interface loaded in/gm).length === 3, 'the next page')
  await t.until('!!document.querySelector(".nav.task")', 'the list again')
  await t.click('.nav.task')
  await sees(t, 'The apple is red.', '[data-chat] .md p')
  assert.deepEqual(answers(t).map(e => e.data.given[0].answers), [['allow']])
  await t.wait(() => notices(t).length >= 3, 'the notice of the answer')
  assert.deepEqual(notices(t).map(s => s.match(/<text>([^<]*)<\/text><text>([^<]*)/)?.slice(1).join(': ') ?? s.split(' ').slice(0, 2).join(' ')),
    ['first: echo apple: Run this command?', 'take back', 'first: echo apple: The test agent answered'], 'each once')
}

// Ask in two chats together. Only the one the user cannot see belongs in the message with Open.
async function inside(t) {
  const gate = join(t.data, 'wait-for-desk')
  writeFileSync(gate, '')
  await t.main.send('Emulation.setFocusEmulationEnabled', { enabled: false })
  await t.until('document.hasFocus() && !document.hidden', 'the main window in front')
  await t.run(() => {
    window.news = []
    window.jetto.on('jetto-news', n => window.news.push(n))
  })
  async function pending(fruit) {
    await t.until('!!document.querySelector(".start textarea") && !document.querySelector(".leaving, .nav.task.on")', 'the next chat')
    await t.mode('Ask me')
    await t.say(`first: echo ${fruit}\nsay: Finished with ${fruit}.`)
    const id = await t.until('document.querySelector(".nav.task.on")?.dataset.key', 'the new task')
    await t.wait(() => t.events().some(e => e.task === id && e.type === 'turn.started'), 'the agent at work')
    await t.engine('task.set', { task: id, title: fruit, setting: null, model: null, effort: null })
    await t.until(`document.querySelector('.title h1')?.innerText === ${str(fruit)}`, 'the name of the chat')
    return id
  }
  const a = await pending('Oranges')
  await t.key('n', { ctrl: true })
  const b = await pending('Apples')
  assert.notEqual(a, b)
  rmSync(gate)
  await t.until(card('Run this command?'), 'the question in the open chat')
  await t.until('window.news.length >= 2', 'both changes in the main page')
  assert.deepEqual(await t.run('window.news.map(n => [n.task, n.kind, n.first]).sort()'), [[a, 'asked', true], [b, 'asked', true]].sort())
  await sees(t, 'asks you something in “Oranges”', '.toast')
  assert.doesNotMatch(await t.run('document.querySelector(".toast").innerText'), /Apples/)
  await t.run(async () => { await Promise.allSettled(document.querySelector('.toast').getAnimations().map(a => a.finished)) })
  await t.shot('Open the question in the other chat')
  await t.click('.toast button', 'Open')
  await t.until(`!!document.querySelector('${row(a)}.on') && !!${card('Run this command?')}`, 'Open reached the hidden question')
  await sees(t, 'echo Oranges', 'section.card')
  await t.until('!document.querySelector(".toast")', 'the message went away')

  const chat = await detach(t, a)
  await chat.main.send('Emulation.setFocusEmulationEnabled', { enabled: false })
  command(t, 'open|' + b)
  await t.until(`document.hasFocus() && !!document.querySelector('${row(b)}.on')`, 'the other chat in the main window')
  command(t, 'open|' + a)
  await chat.until('document.hasFocus() && !document.hidden', 'the question in its own window came forward')
  await answer(chat, 'Allow once')
  await sees(chat, 'Finished with Oranges.', '[data-chat] .md p')
  await t.wait(() => t.w.outside().includes('News already in the chat window.'), 'the answer was already on screen')
  assert.equal(await t.task(), b)
  assert.equal(await t.run('window.news.length'), 2)
  assert.deepEqual(await chat.main.wrong(), [])
  assert.ok(!existsSync(join(t.data, 'outside.txt')))
}

export default [
  ['Only new questions, answers and failures reach the desktop, even after an engine restart', outside],
  ['Allow and Decline answer their own question once, even with a late click', buttons],
  ['Allow works while the page is away after a crash', away],
  ['Open in a message finds the other chat, and the chat on screen stays quiet', inside,
    { env: { JETTO_POS: undefined, JETTO_FAKE_COMMAND_GATE: '1' } }],
]
