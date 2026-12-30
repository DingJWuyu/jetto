// Use a disposable desktop. None of these windows have JETTO_POS.
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { engineLives } from '../../../apps/window/src/locks.ts'
import { area, chord, click, desktop, mac, scale, win32 } from '../window/desktop.mjs'
import { assert, fact, sleep, str, windows } from './lib.mjs'

const options = { env: { JETTO_POS: undefined } }
export const panel = join(import.meta.dirname, '../window/panel.py')
const labels = ['Open Jetto', 'New task', '', 'Quit Jetto']
const seen = (t, text, n = 1) => t.wait(() => t.w.outside().split('\n').filter(s => s === text).length === n, text)
const start = t => t.until('!!document.querySelector(".start textarea")', 'the box in New task')
const restored = t => t.until('!!document.querySelector(".nav.task")', 'the previous chat in the sidebar')
const close = t => t.run('window.jetto.call("window", { do: "close" })')
const closed = t => t.wait(() => t.w.exitCode === 0 && !engineLives(t.data), 'the window and the engine ended')
async function chat(t) {
  await start(t)
  await t.say('say: Standing by.')
  await t.until('document.querySelector("[data-chat] .md p")?.innerText === "Standing by."', 'the answer in a chat')
}
async function hide(t, count = 1) {
  await close(t)
  await seen(t, 'Window hidden.', count)
  assert.ok(existsSync(join(t.data, 'closed.once')))
}
async function stop(child) {
  if (child.exitCode !== null || child.signalCode) return
  child.kill()
  await once(child, 'exit')
}

export async function withPanel(t, use) {
  const host = spawn('/usr/bin/python3', ['-I', panel], { stdio: ['ignore', 'pipe', 'inherit'] })
  let lines = ''
  host.stdout.on('data', b => { lines += b })
  try {
    await t.wait(() => lines.startsWith('ready\n'), 'our panel on the session bus')
    const registered = async () => JSON.parse(await t.wait(() => lines.split('\n').find(line => line.startsWith('[') && line.endsWith(']')), 'an icon registered with the panel'))
    await use(registered, () => [...lines.matchAll(/^count (\d+)$/gm)].map(m => Number(m[1])))
  } finally { await stop(host) }
}

const chooser = async registered => {
  const address = await registered()
  return action => assert.deepEqual(JSON.parse(desktop('/usr/bin/python3', '-I', panel, ...address, action)), labels)
}

// The question itself is on the screen, not just asked for.
async function dialog(t) {
  await t.wait(() => {
    if (windows) return win32(t, 'dialog')
    // Layer 8 is a dialog of its own. A sheet takes the focus from the page instead.
    if (mac) return apple(`const all = ObjC.deepUnwrap(ObjC.castRefToObject($.CGWindowListCopyWindowInfo(1, 0)))
      all.some(one => one.kCGWindowOwnerPID === ${t.w.pid} && one.kCGWindowLayer === 8)`) === 'true'
    const id = desktop('xprop', '-root', '_NET_ACTIVE_WINDOW').match(/0x[1-9a-f][a-f0-9]*/i)?.[0]
    if (!id) return false
    const props = desktop('xprop', '-id', id, '_NET_WM_PID', '_NET_WM_WINDOW_TYPE')
    return props.includes('_NET_WM_WINDOW_TYPE_DIALOG') && props.includes('= ' + t.w.pid)
  }, 'the system dialog of this Jetto')
}

// Nobody answers a question any more when the session ends.
async function leave(t) {
  const draft = 'Three pears and a plum'
  const ends = async what => {
    const start = performance.now()
    if (windows) win32(t, 'session')
    else process.kill(t.w.pid, 'SIGTERM')
    await t.wait(() => t.w.exitCode === 0, 'the window ends behind its question', 5000)
    fact(`The session ended ${Math.round(performance.now() - start)} ms after its signal, ${what}.`)
  }
  await start(t)
  await seen(t, 'Window shown.')
  await t.say(draft, { send: false })
  await t.until(`localStorage.getItem('draft:new') === ${str(str(draft))}`, 'the draft in storage before the page hangs')
  await t.main.send('Emulation.setFocusEmulationEnabled', { enabled: false })
  await t.main.send('Debugger.enable')
  await t.main.send('Debugger.pause')
  t.w.control('quit')
  await seen(t, 'Question ' + str(['Quit without checking drafts?', 'Quit anyway', 'Keep open']))
  if (mac) await sleep(1000) // The page can't say that it lost the focus to the sheet.
  else await dialog(t)
  await ends('with the question on the window')
  await t.w.again()
  await t.until(`document.querySelector('.start textarea')?.value === ${str(draft)}`, 'the draft after the session')
  if (process.platform === 'linux') return
  // The page is ready before its window is on the screen, and only a window that is there can be closed.
  await seen(t, 'Window shown.', 2)
  // Without a window on the screen a Mac shows a dialog that holds the whole program.
  await t.main.send('Debugger.enable')
  await hide(t)
  await t.main.send('Debugger.pause')
  t.w.control('quit')
  await dialog(t)
  await ends('with the question alone on the screen')
  await t.w.again()
  await start(t)
}

async function ordinary(t) {
  await seen(t, 'Window shown.')
  await sleep(1500)
  await withPanel(t, async registered => {
    const choose = await chooser(registered)
    choose('Open Jetto')
    await start(t)
    assert.ok(!t.w.outside().includes('Window hidden.'))
  })
}

async function dbus(t) {
  await seen(t, 'Window shown.')
  await t.w.again({ end: true, args: ['--tray'] })
  await seen(t, 'Quiet start.')
  await withPanel(t, async registered => {
    const choose = await chooser(registered)
    await seen(t, 'Window shown.')
    choose('Open Jetto')
    await seen(t, 'Window shown.', 2)
    await chat(t)
    await hide(t)
    choose('Open Jetto')
    await seen(t, 'Window back.')
    assert.ok(await t.task())
    await hide(t, 2)
    choose('New task')
    await seen(t, 'Window back.', 2)
    await start(t)
    fact('The panel found an image, Open Jetto, New task and Quit Jetto.')
    const gate = join(t.data, 'wait-for-desk')
    writeFileSync(gate, '')
    await t.say('first: echo apple\nsay: All done.')
    await t.wait(() => t.events().filter(e => e.type === 'turn.started').length === 2, 'active work before using the tray')
    choose('Quit Jetto')
    await seen(t, 'Question ' + str(['Jetto', 'Quit the window', 'Cancel']))
    await dialog(t)
    desktop('xdotool', 'key', 'Escape')
    await seen(t, 'Quit cancelled.')
    rmSync(gate)
    await t.until('[...document.querySelectorAll("[data-chat] .md p")].some(p => p.innerText === "All done.")', 'the agent finished after Cancel')
    await t.wait(() => t.events().filter(e => e.type === 'turn.done').length === 2, 'the second turn ended')
    choose('Quit Jetto')
    await closed(t)
    await t.w.again()
    await restored(t)
    await seen(t, 'Tray on panel.', 2)
    await seen(t, 'Window shown.', 3)
  })
  // The panel went away after we started. Close must ask again whether the icon is reachable.
  await close(t)
  await closed(t)
  await t.w.again()
  await restored(t)
}

async function x11(t) {
  const tray = spawn('stalonetray', ['--geometry', '2x1+10+10', '--icon-size', '24', '--slot-size', '32', '--window-type', 'dock'])
  try {
    const tree = () => desktop('xwininfo', '-root', '-tree')
    await t.wait(() => tree().includes('"stalonetray"'), 'the old X11 tray')
    await t.w.again({ end: true })
    await chat(t)
    const rect = await t.wait(() => /"jetto": .*?24x24\+\d+\+\d+\s+\+(\d+)\+(\d+)/i.exec(tree()), 'the icon in the X11 tray')
    const at = ['mousemove', Number(rect[1]) + 12, Number(rect[2]) + 12]
    await hide(t)
    desktop('xdotool', ...at, 'click', 1)
    await seen(t, 'Window back.')
    assert.ok(await t.task())
    await hide(t, 2)
    desktop('xdotool', ...at, 'click', 3)
    await t.wait(() => /"jetto": .*?\d{3}x\d+\+\d+\+\d+/i.test(tree()), 'the GTK menu of the icon')
    desktop('xdotool', 'key', 'Home', 'Down', 'Return')
    await seen(t, 'Window back.', 2)
    await start(t)
    fact('The X11 tray embedded Jetto. Its first click reopened the chat and its menu opened New task.')
  } finally { await stop(tray) }
}

async function neither(t) {
  await start(t)
  await seen(t, 'Window shown.')
  await close(t)
  await closed(t)
  assert.ok(!existsSync(join(t.data, 'closed.once')))
  await t.w.again({ args: ['--tray'] })
  await seen(t, 'Quiet start.')
  await seen(t, 'Window shown.')
  await t.wait(() => t.w.outside().split('Window shown.').length === 3, 'a visible window when no panel appeared', 45_000)
  await start(t)
  assert.ok(!t.w.outside().includes('Tray on '))
}

const apple = body => desktop('/usr/bin/osascript', '-l', 'JavaScript', '-e',
  "ObjC.import('AppKit'); ObjC.import('CoreGraphics'); " + body)
export const keys = (...codes) => apple(`for (const code of ${str(codes)}) for (const down of [true, false]) {
  const event = $.CGEventCreateKeyboardEvent($(), code, down)
  $.CGEventSetFlags(event, 0)
  $.CGEventPost(0, event)
  delay(0.06)
}`)

// The page cannot see a Mac's status item or menu. Keep just that part of the runner's screen.
function picture(name, rect) {
  if (process.env.E2E_KEEP !== '1') return
  const out = process.env.E2E_OUT ?? join(import.meta.dirname, 'out')
  mkdirSync(out, { recursive: true })
  desktop('screencapture', '-x', '-R' + rect.join(','), join(out, name + '.png'))
}

export async function touch(t, action, name = '') {
  if (windows) return win32(t, 'tray', action)
  const bounds = async () => {
    const from = t.w.outside().length
    t.w.control('tray')
    const rect = JSON.parse(await t.wait(() => /^Tray bounds (.+)$/m.exec(t.w.outside().slice(from))?.[1], 'the Mac status item'))
    assert.ok(rect.width > 0 && rect.height > 0)
    return rect
  }
  // Hiding a window and taking a screenshot can both move the items in the menu bar.
  const { x, y, width, height } = await t.wait(async () => {
    const rect = await bounds(), from = t.w.outside().length
    apple(`for (const y of [${rect.y + rect.height + 8}, ${rect.y + rect.height / 2}]) {
      $.CGEventPost(0, $.CGEventCreateMouseEvent($(), 5, {x: ${rect.x + rect.width / 2}, y}, 0))
      delay(0.08)
    }`)
    const now = await bounds(), events = t.w.outside().slice(from)
    if (str(rect) === str(now) && events.lastIndexOf('Pointer over tray.') > events.lastIndexOf('Pointer left tray.')) return now
  }, 'the pointer over the Jetto status item')
  const right = action === 'menu'
  apple(`for (const kind of [5, ${right ? '3, 4' : '1, 2'}]) {
    const event = $.CGEventCreateMouseEvent($(), kind, { x: ${x + width / 2}, y: ${y + height / 2} }, ${right ? 1 : 0})
    $.CGEventSetFlags(event, 0)
    $.CGEventSetIntegerValueField(event, 1, 1)
    $.CGEventPost(0, event)
    delay(0.07)
  }`)
  if (right) picture('Tray menu' + name, [x - 150, y, 330, name ? 260 : 165])
  else picture('Status item' + name, [x - 100, y, width + 200, height])
}

async function system(t) {
  await chat(t)
  await t.main.send('Emulation.setFocusEmulationEnabled', { enabled: false })
  if (mac) await t.until('document.hasFocus()', 'Jetto in front before Close')
  await hide(t)
  await t.until('document.hidden', 'the closed window left the screen')
  await touch(t, 'open')
  if (mac) await seen(t, 'Tray clicked.')
  await t.until('!document.hidden && document.hasFocus()', 'the icon brought the chat to the front')
  assert.ok(await t.task())
  await hide(t, 2)
  await t.until('document.hidden', 'the window closed again')
  const menu = 'Tray menu ' + str(labels) + '.'
  await touch(t, 'menu')
  await seen(t, menu)
  if (windows) win32(t, 'menu', 'Home', 'Down', 'Enter')
  else keys(45, 36) // Select by typing N, then Return.
  await t.until('!document.hidden && document.hasFocus()', 'the menu brought Jetto to the front')
  await start(t)
  await t.click('.nav.task')
  await touch(t, 'menu')
  await seen(t, menu, 2)
  if (windows) win32(t, 'menu', 'Home', 'Down', 'Down', 'Enter')
  else keys(12, 36)
  await closed(t)
  await t.w.again()
  await restored(t)
}

// Focus leaves the page as soon as the animation starts. Wait for the actual Cancel button.
async function cancelSheet(t, n, trusted) {
  await t.until('!document.hasFocus()', 'the sheet is in front')
  const [x, y, width, height] = await area(t), k = await scale(t)
  picture('Quit sheet ' + n, [Math.round((x + width / 2) / k) - 200, Math.round((y + height / 2) / k) - 220, 400, 440])
  if (trusted) {
    await t.wait(() => desktop('/usr/bin/osascript', '-e', `tell application "System Events"
      tell (first application process whose unix id is ${t.w.pid})
        repeat with w in (get windows)
          repeat with s in (get sheets of w)
            set sheetItems to get entire contents of s
            repeat with itemRef in sheetItems
              set b to contents of itemRef
              if role of b is "AXButton" and name of b is "Cancel" and enabled of b then
                perform action "AXPress" of b
                return "pressed"
              end if
            end repeat
          end repeat
        end repeat
      end tell
    end tell`) === 'pressed', 'the Cancel button in the native sheet')
    fact('System Events pressed Cancel in sheet ' + n + '.')
  } else keys(53)
  await seen(t, 'Quit cancelled.', n)
}

async function menus(t) {
  const focus = () => t.until('document.hasFocus()', 'the Mac has focused Jetto')
  await chat(t)
  await t.main.send('Emulation.setFocusEmulationEnabled', { enabled: false })
  await focus()
  chord(t, ',')
  await t.until('!!document.querySelector(".skin")', 'Settings in the application menu')
  chord(t, 'n')
  await start(t)
  chord(t, 'h')
  await t.wait(() => apple(`$.NSRunningApplication.runningApplicationWithProcessIdentifier(${t.w.pid}).hidden`) === 'true', 'Hide Jetto')
  assert.equal(t.w.tryStart(), 0)
  await focus()
  // The page uses Cmd W for a panel or one of the chats. The red button closes the main window.
  const before = t.w.outside()
  const [x, y] = await area(t), k = await scale(t)
  await click(t, x + 20 * k, y + 20 * k)
  await t.wait(() => t.w.outside().slice(before.length).includes('Window hidden.'), 'the red close button')
  const current = t.w.outside()
  const trusted = apple("ObjC.import('ApplicationServices'); $.AXIsProcessTrusted()") === 'true'
  if (trusted) {
    desktop('/usr/bin/osascript', '-e', 'tell application "System Events" to tell process "Dock" to click UI element "Jetto" of list 1')
    fact('The Dock accepted a click on Jetto.')
  } else {
    // Launch Services delivers the same reopen event when the runner denies UI scripting.
    desktop('/usr/bin/open', '-a', join(t.w.bin, '../..'))
    fact('This Mac denied UI scripting. Launch Services sent the Dock reopen request.')
  }
  await t.wait(() => t.w.outside().slice(current.length).includes('Dock reopen.'), 'the Dock asked to reopen')
  await focus()
  await start(t)
  const gate = join(t.data, 'wait-for-desk')
  writeFileSync(gate, '')
  await t.say('first: echo apple\nsay: All done.')
  await t.wait(() => t.events().filter(e => e.type === 'turn.started').length === 2, 'an agent at work')
  chord(t, 'q')
  const question = 'Question ' + str(['Jetto', 'Quit the window', 'Cancel'])
  await seen(t, question)
  await cancelSheet(t, 1, trusted)
  await focus()
  apple(`$.NSRunningApplication.runningApplicationWithProcessIdentifier(${t.w.pid}).terminate`)
  await seen(t, question, 2)
  await cancelSheet(t, 2, trusted)
  assert.ok(engineLives(t.data))
  rmSync(gate)
  await t.wait(() => t.events().filter(e => e.type === 'turn.done').length === 2, 'the agent finished after cancellation')
}

export default [
  ['The end of a session gets through the open question of Quit', leave, options],
  ...(process.platform === 'linux' ? [
    ['A panel arriving after an ordinary start gets the icon before Close', ordinary, options],
    ['A late panel reads the icon and uses its menus over D-Bus', dbus,
      { env: { ...options.env, JETTO_FAKE_COMMAND_GATE: '1' } }],
    ['An X11 tray can open Jetto and start a task', x11, options],
    ['With neither a panel nor an X11 tray Close quits', neither, options],
  ] : [
    ['The system tray icon opens the chat. Its menu starts a task and quits', system, options],
  ]),
  ...(mac ? [['The Mac menus edit and hide. The Dock reopens. Cmd Q and Quit in the Dock ask', menus,
    { env: { ...options.env, JETTO_FAKE_COMMAND_GATE: '1' } }]] : []),
]
