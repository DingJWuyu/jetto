// Only a disposable desktop gets real notifications. Hold the command until Jetto is out of sight.
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { desktop, mac } from '../window/desktop.mjs'
import { assert, fact, hosted, str, windows } from './lib.mjs'
import { card, sees, still } from './things.mjs'

const title = '-e <b>Fruit</b> & pears'
const line = 'echo apple'
const tray = 'Jetto keeps running in the tray, so agents can go on. To end it, choose Quit there.'
const first = t => (t.w.outside().match(/^First close notification\.$/gm) ?? []).length
const start = t => t.until('!!document.querySelector(".start textarea") && !document.hidden', 'the first message box')
const options = { env: { JETTO_POS: undefined, JETTO_FAKE_COMMAND_GATE: '1' } }

async function hide(t) {
  await t.main.send('Emulation.setFocusEmulationEnabled', { enabled: false })
  await t.run('window.jetto.call("window", { do: "close" })')
  await t.until('document.hidden', 'the main window in the tray')
  await t.wait(() => existsSync(join(t.data, 'closed.once')), 'the first close on disk')
}

async function reopen(t) {
  assert.equal(t.w.tryStart(), 0)
  await t.until('!document.hidden && document.hasFocus()', 'the same window came back')
}

async function question(t, command = line) {
  const gate = join(t.data, 'wait-for-desk')
  writeFileSync(gate, '')
  await start(t)
  await t.mode('Ask me')
  await t.say('first: ' + command + '\nsay: The apple is red.')
  const task = await t.until('document.querySelector(".nav.task.on")?.dataset.key', 'the new chat')
  await t.wait(() => t.events().some(e => e.task === task && e.type === 'turn.started'), 'the agent at work')
  await t.engine('task.set', { task, title, setting: null, model: null, effort: null })
  await t.until(`document.querySelector('.title h1')?.innerText === ${str(title)}`, 'the title with markup')
  await hide(t)
  rmSync(gate)
  await t.wait(() => t.events().some(e => e.task === task && e.type === 'question.asked'), 'the question while away')
  return task
}

async function decline(t) {
  await reopen(t)
  await t.until(card('Run this command?'), 'the question in the chat')
  await still(t)
  await t.click('section.card .acts button', 'Decline')
  await sees(t, 'Okay, I left that out.', '[data-chat] .md p')
  await t.until('!document.querySelector("section.card, .send.stop")', 'the answer in the window')
}

const toast = what => JSON.parse(desktop('powershell.exe', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
  '-File', join(import.meta.dirname, '../window/toasts.ps1'), what))
async function history(t, tag, lines, buttons = []) {
  const rows = await t.wait(() => {
    const all = toast('history')
    if (all.some(n => n.tag === tag)) return all
  }, 'Windows history for ' + tag)
  assert.deepEqual(rows, [{ tag, group: 'jetto', lines, buttons, silent: true }])
}

async function windowsDesktop(t) {
  assert.ok(hosted)
  assert.ok(toast('start'))
  await start(t)
  await hide(t)
  await history(t, 'closed', ['Jetto', tray])
  const entry = await t.wait(() => {
    const item = toast('entry')
    return item.target && item.server && item
  }, 'the shortcut and its activator')
  assert.equal(entry.name, 'Jetto')
  assert.equal(entry.icon, join(t.data, 'icon.ico'))
  assert.ok(existsSync(entry.icon))
  assert.equal(entry.target, join(t.w.bin, 'jetto.exe'))
  assert.equal(entry.server, entry.target)
  assert.equal(entry.installed, false)
  await reopen(t)
  await hide(t)
  assert.equal(first(t), 1)
  await history(t, 'closed', ['Jetto', tray])
  const empty = () => t.wait(() => !toast('history').length, 'no toast left in Action Center')
  await t.w.again({ close: true, before: empty })
  fact('The unpacked shortcut and fixed activator point at this Jetto. Quit removed the one tray reminder.')
  const task = await question(t)
  await history(t, task, [title, 'Run this command?', line], ['Allow', 'Decline'])
  await decline(t)
  await empty()
  fact('Windows kept one question with both buttons and the original title. Decline in the chat removed it.')
  await t.key('n', { ctrl: true })
  await question(t, 'echo pear')
  if (toast('allow')) {
    await t.wait(() => t.events().some(e => e.type === 'question.answered' && e.data.given[0].answers[0] === 'allow'), 'Allow on the toast')
    await reopen(t)
    await sees(t, 'You chose Allow once: echo pear', '[data-chat]')
    await sees(t, 'The apple is red.', '[data-chat] .md p')
    fact('UI Automation pressed Allow on the Windows toast. The chat showed the answer.')
  } else {
    fact('UI Automation found no visible Allow button in the Windows shell.')
    await decline(t)
  }
  assert.equal(first(t), 1)
  assert.ok(!existsSync(join(t.data, 'outside.txt')))
}

function recorder({ top }) {
  const program = mac ? 'osascript' : 'notify-send'
  writeFileSync(join(top, program), '#!/bin/sh\nprintf "%s\\0" "$@" >> "$JETTO_WORDS"\n' +
    (mac ? 'exec /usr/bin/osascript "$@"\n' : ''), { mode: 0o700 })
  return { PATH: top + ':' + process.env.PATH, JETTO_WORDS: join(top, 'words') }
}

async function recorded(t, command = line) {
  const file = join(t.top, 'words')
  const args = await t.wait(() => existsSync(file) && readFileSync(file, 'utf8'), 'the plain notification')
  const options = mac ? ['-e', 'on run argv', '-e', 'display notification (item 2 of argv) with title (item 1 of argv)', '-e', 'end run']
    : ['--app-name=Jetto', '--']
  assert.deepEqual(args.split('\0'), [...options, '\u2060' + title, 'Run this command?\n' + command + '\nOpen Jetto to answer.', ''])
}

async function macDesktop(t) {
  assert.ok(hosted)
  const result = async index => {
    const line = await t.wait(() => t.w.outside().match(/^Mac notification (?:accepted|failed).*$/gm)?.[index], 'the answer of Notification Center')
    fact(line)
    assert.ok(!existsSync(join(t.top, 'words')))
  }
  await start(t)
  await hide(t)
  await result(0)
  await reopen(t)
  await hide(t)
  assert.equal(first(t), 1)
  await reopen(t)
  await question(t)
  await result(1)
  await decline(t)
  assert.equal(first(t), 1)
  assert.ok(!existsSync(join(t.top, 'words')))
  // The same signed program, with its framework and resources, outside a .app folder.
  const copy = join(t.top, 'unpacked')
  desktop('/usr/bin/ditto', resolve(t.w.bin, '../..'), copy)
  await t.w.again({ close: true, folder: copy })
  await t.key('n', { ctrl: true })
  await question(t)
  await recorded(t)
  await decline(t)
  fact('Only the copy outside the bundle called osascript. The title and the question arrived as two arguments.')
}

export default [
  ...(windows ? [['Windows shows a question in Action Center and removes it on answer and Quit', windowsDesktop, options]] : []),
  ...(mac ? [['A Mac asks the notification centre and only an unbundled copy uses osascript', macDesktop, { ...options, seed: recorder }]] : []),
]
