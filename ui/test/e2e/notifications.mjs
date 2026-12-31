// Only a disposable desktop gets real notifications. Hold the command until Jetto is out of sight.
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { consoleLocked } from '../../../apps/window/src/notify-mac.ts'
import { group } from '../../../apps/window/src/notify-win.ts'
import { desktop, mac } from '../window/desktop.mjs'
import { assert, fact, hosted, str, windows } from './lib.mjs'
import { card, sees, still } from './things.mjs'
import { withPanel } from './tray.mjs'

const title = '-e <b>Fruit</b> & pears'
const line = 'echo apple'
const tray = 'Jetto keeps running in the tray, so agents can go on. To end it, choose Quit there.'
const first = t => (t.w.outside().match(/^First close notification\.$/gm) ?? []).length
const options = { env: { JETTO_POS: undefined, JETTO_FAKE_COMMAND_GATE: '1' } }

// Focus emulation makes the composer visible to the page before the native window has opened.
const shown = t => t.wait(() => t.w.outside().split('Window quitting.').at(-1).includes('Window shown.'), 'the visible window')
async function start(t) {
  await shown(t)
  await t.until('!!document.querySelector(".start textarea") && !document.hidden', 'the first message box')
}

async function hide(t) {
  const before = t.w.outside().length
  await t.main.send('Emulation.setFocusEmulationEnabled', { enabled: false })
  await t.run('window.jetto.call("window", { do: "close" })')
  await t.wait(() => t.w.outside().slice(before).includes('Window hidden.'), 'the native window to hide')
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
// Earlier flows left toasts of their own data folders in Action Center.
const mine = t => toast('history').filter(n => n.group === group(t.data))
async function history(t, tag, lines, buttons = []) {
  const rows = await t.wait(() => {
    const all = mine(t)
    if (all.some(n => n.tag === tag)) return all
  }, 'Windows history for ' + tag)
  assert.deepEqual(rows, [{ tag, group: group(t.data), lines, buttons, silent: true }])
}

const empty = t => t.wait(() => !mine(t).length, 'no toast left in Action Center')
const other = () => toast('history').some(n => n.group === 'jetto-other')

async function windowsCrash(t) {
  assert.ok(hosted)
  await start(t)
  await hide(t)
  const reminder = () => history(t, 'closed', ['Jetto', tray])
  await reminder()
  // Kill the window and read the old toast again before Jetto restarts.
  await t.w.again({ before: async () => {
    await reminder()
    toast('other')
    await t.wait(other, 'a toast of another copy')
  } })
  await start(t)
  await empty(t)
  assert.ok(other(), 'the toast of the other copy is still there')
  toast('forget')
  fact('The reminder survived the crash. The next start removed it from Action Center and left the one of another copy.')
}

async function windowsDesktop(t) {
  assert.ok(hosted)
  await start(t)
  await hide(t)
  await history(t, 'closed', ['Jetto', tray])
  const entry = await t.wait(() => {
    const item = toast('entry')
    return item.server && item
  }, 'the shortcut and its activator')
  assert.equal(entry.name, 'Jetto')
  assert.equal(entry.icon, join(t.data, 'icon.ico'))
  assert.ok(existsSync(entry.icon))
  assert.equal(entry.target, join(t.w.bin, 'jetto.exe'), 'Start menu shortcuts ' + str(entry.links))
  assert.equal(entry.server, entry.target)
  assert.equal(entry.installedServer, false)
  assert.equal(entry.installed, false)
  await reopen(t)
  await hide(t)
  assert.equal(first(t), 1)
  await history(t, 'closed', ['Jetto', tray])
  await t.w.again({ close: true, before: () => empty(t) })
  fact('Only the unpacked shortcut and activator point at this Jetto. Quit removed the one tray reminder.')
  const task = await question(t)
  await history(t, task, [title, 'Run this command?', line], ['Allow', 'Decline'])
  await decline(t)
  await empty(t)
  fact('Windows kept one question with both buttons and the original title. Decline in the chat removed it.')
  await t.key('n', { ctrl: true })
  const second = await question(t, 'echo pear')
  await history(t, second, [title, 'Run this command?', 'echo pear'], ['Allow', 'Decline'])
  if (toast('allow')) {
    await t.wait(() => t.events().some(e => e.task === second && e.type === 'question.answered' && e.data.given[0].answers[0] === 'allow'), 'Allow on the toast')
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
  const at = performance.now()
  const locked = await consoleLocked()
  fact(`ioreg reported IOConsoleLocked = ${locked} in ${(performance.now() - at).toFixed(1)} ms.`)
  assert.equal(locked, false, 'the Mac session running the desktop is unlocked')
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
  await shown(t)
  await t.key('n', { ctrl: true })
  await question(t)
  await recorded(t)
  await decline(t)
  fact('Only the copy outside the bundle called osascript. The title and the question arrived as two arguments.')
}

const dunst = (...args) => desktop('dunstctl', ...args)
const displayed = () => Number(dunst('count', 'displayed'))
const past = () => JSON.parse(dunst('history')).data[0]
const service = 'org.freedesktop.Notifications'
const bus = method => desktop('gdbus', 'call', '--session', '--dest', 'org.freedesktop.DBus', '--object-path',
  '/org/freedesktop/DBus', '--method', 'org.freedesktop.DBus.' + method, service)

async function linuxDesktop(t) {
  assert.ok(hosted && process.env.DBUS_SESSION_BUS_ADDRESS)
  assert.equal(bus('NameHasOwner'), '(false,)', 'the test needs a private bus without a notification service')
  const menu = join(t.top, 'choose'), config = join(t.top, 'dunstrc')
  writeFileSync(menu, '#!/bin/sh\ntee "$JETTO_MENU" | grep "^#Allow "\n', { mode: 0o700 })
  // A name other than "default" makes dunstctl action ask its menu which button was pressed.
  writeFileSync(config, `[global]
    markup = full
    dmenu = ${menu}
[urgency_normal]
    timeout = 0
[questions]
    body = "*Run this command*"
    action_name = "choose"
`)
  const list = join(t.top, 'menu')
  const daemon = spawn('dunst', ['-config', config], { stdio: 'inherit', env: { ...process.env, HOME: t.top, JETTO_MENU: list } })
  const exit = once(daemon, 'exit')
  try {
    await t.wait(() => bus('NameHasOwner') === '(true,)', 'dunst on our session bus')
    assert.equal(bus('GetConnectionUnixProcessID'), '(uint32 ' + daemon.pid + ',)')
    await withPanel(t, async () => {
      await start(t)
      await hide(t)
      await t.wait(() => displayed() === 1, 'the first close notification')
      await reopen(t)
      await hide(t)
      assert.equal(first(t), 1)
      await t.w.again({ close: true, before: () => t.wait(() => !displayed(), 'Quit removed the reminder') })
      assert.deepEqual(past().map(n => n.body.data), [tray])
      const task = await question(t)
      await t.wait(() => displayed() === 1, 'the question on the desktop')
      dunst('action')
      await t.wait(() => t.events().some(e => e.task === task && e.type === 'question.answered'), 'the reply from dunst')
      const buttons = readFileSync(list, 'utf8')
      assert.match(buttons, /^#Allow /m)
      assert.match(buttons, /^#Decline /m)
      const body = 'Run this command?\n' + line
      const alert = await t.wait(() => past().find(n => n.body.data === body), 'the question in dunst history')
      assert.equal(alert.appname.data, 'Jetto')
      assert.equal(alert.summary.data, title)
      assert.ok(alert.message.data.includes('-e &lt;b&gt;Fruit&lt;/b&gt; &amp; pears'))
      await t.wait(() => displayed() === 1, 'the answer on the desktop')
      dunst('action')
      await t.until('!document.hidden', 'a click on the answer brought back Jetto')
      await sees(t, 'You chose Allow once: ' + line, '[data-chat]')
      await sees(t, 'The apple is red.', '[data-chat] .md p')
      assert.equal(t.events().filter(e => e.type === 'question.answered').length, 1)
      assert.equal(past().filter(n => n.body.data === body).length, 1)
      fact('dunst showed the title as text, offered Allow and Decline and opened the answer after Allow.')
      daemon.kill()
      await exit
      assert.equal(bus('NameHasOwner'), '(false,)')
      await t.key('n', { ctrl: true })
      await question(t, 'echo pear')
      await recorded(t, 'echo pear')
      await decline(t)
      assert.equal(first(t), 1)
      assert.ok(!existsSync(join(t.data, 'outside.txt')))
      fact('After dunst stopped, notify-send got the protected title, the question and directions to open Jetto.')
    })
  } finally {
    if (daemon.exitCode === null && !daemon.signalCode) daemon.kill()
    await exit
  }
}

// The shell resolves the Start menu through USERPROFILE. Use the same disposable account as PowerShell.
const shell = { env: { ...options.env, USERPROFILE: process.env.USERPROFILE } }
export default [
  ...(process.platform === 'linux' ? [['Linux shows a question through dunst and takes Allow from it', linuxDesktop, { ...options, seed: recorder }]] : []),
  ...(windows ? [
    ['Windows shows a question in Action Center and removes it on answer and Quit', windowsDesktop, shell],
    ['Windows removes a notification left by a crashed window on the next start', windowsCrash, shell],
  ] : []),
  ...(mac ? [['A Mac asks the notification centre and only an unbundled copy uses osascript', macDesktop, { ...options, seed: recorder }]] : []),
]
