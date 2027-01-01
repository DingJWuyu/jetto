import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { withdraw } from '../src/notify.ts'
import { consoleLocked, macNotifications } from '../src/notify-mac.ts'
import { group, register, setActivator, windowsNotifications } from '../src/notify-win.ts'
import { card, stillHere, words } from '../src/words.ts'
import { asking } from './news-data.ts'

const question = (id: string) => {
  const { question } = asking('task', 'echo "<b>&"')
  question.id = id
  return card(words({ kind: 'asked', task: 'task', title: 'A <b> & B', question, answers: true, first: true })!)
}

function system() {
  const actions: string[] = [], shown: Notice[] = [], plain: string[] = []
  let clears = 0, locked = false
  let activate: (info: Partial<Electron.ActivationArguments>) => void
  class Notice extends EventEmitter {
    options: Electron.NotificationConstructorOptions
    constructor(options: Electron.NotificationConstructorOptions) { super(); this.options = options }
    show() { shown.push(this) }
    close() { this.emit('close', { reason: 'applicationHidden' }) }
    static removeAll() { clears++ }
    static handleActivation(callback: typeof activate) { activate = callback }
  }
  const native = Notice as unknown as typeof Electron.Notification
  const act = (what: string) => { actions.push(what) }
  return {
    actions, shown, plain, clears: () => clears, lock: (on: boolean) => { locked = on },
    mac: (bundle = true, check: () => Promise<boolean | undefined> = async () => false) =>
      macNotifications(native, act, () => locked, bundle, c => plain.push(c.title), check),
    win: (registered = Promise.resolve()) => windowsNotifications(native, act, 'jetto-test', registered),
    activate: (args: string, actionIndex: number) => activate({ type: 'action', arguments: args, actionIndex }),
  }
}

test('a notification has a sound only when it was chosen', () => {
  const s = system(), desktop = s.mac()
  assert.equal(s.clears(), 1)
  for (const loud of [true, false]) {
    desktop.show(card(stillHere(true)), loud)
    const n = s.shown.at(-1)!
    assert.deepEqual(n.options, { id: 'closed', title: 'Jetto', body: card(stillHere(true)).body, actions: [], silent: !loud })
    n.emit('show')
  }
  s.shown[0].emit('click')
  s.shown[1].emit('click')
  assert.deepEqual(s.actions, ['open|'])
  desktop.clear()
  assert.equal(s.clears(), 2)
})

test('a no on macOS is not the same as no notification centre', () => {
  const s = system(), desktop = s.mac()
  desktop.show(question('waiting'), false)
  assert.deepEqual(s.plain, [])
  s.shown[0].emit('failed', {}, 'Not allowed')
  s.shown[0].emit('action', { actionIndex: 0 })
  desktop.show(question('error'), false)
  s.shown[1].emit('failed', {}, 'Unknown error')
  assert.deepEqual(s.actions, [])
  assert.deepEqual(s.plain, [])
  s.mac(false).show(question('outside'), false)
  assert.deepEqual(s.plain, ['A <b> & B'])
  assert.equal(s.clears(), 1)
  assert.equal(s.shown.length, 2)
})

const checked = () => new Promise(resolve => setImmediate(resolve))

test('a Mac locked before Jetto started has sent no lock event, but Allow still leaves the question up', async () => {
  const s = system(), desktop = s.mac(true, () => consoleLocked(async () => '<key>IOConsoleLocked</key>\n\t<true/>'))
  desktop.show(question('waiting'), true)
  s.shown[0].emit('action', { actionIndex: 0 })
  await checked()
  assert.deepEqual(s.actions, [])
  assert.equal(s.shown[1].options.id, 'task|waiting')
  assert.equal(s.shown[1].options.silent, true)
})

test('an unknown lock state opens the question instead of granting permission', async () => {
  const s = system(), desktop = s.mac(true, () => consoleLocked(async () => ''))
  desktop.show(question('unknown'), true)
  s.shown[0].emit('action', { actionIndex: 0 })
  await checked()
  assert.deepEqual(s.actions, ['open|task'])
  assert.equal(s.shown[1].options.id, 'task|unknown')
  assert.equal(s.shown[1].options.silent, true)
})

test('a question taken back while the Mac checks the lock stays withdrawn', async () => {
  const check = Promise.withResolvers<boolean>()
  const s = system(), desktop = s.mac(true, () => check.promise)
  desktop.show(question('old'), false)
  s.shown[0].emit('action', { actionIndex: 0 })
  desktop.take('task')
  check.resolve(false)
  await checked()
  assert.deepEqual(s.actions, [])
  assert.equal(s.shown.length, 1)
})

test('a locked Mac keeps the question and a late press cannot answer a replacement', async () => {
  const s = system(), desktop = s.mac()
  desktop.show(question('one'), true)
  const allow = { actionIndex: 0 }, decline = { actionIndex: 1 }
  const first = s.shown[0]
  assert.equal(first.options.id, 'task|one')
  assert.deepEqual(first.options.actions, [{ type: 'button', text: 'Allow' }, { type: 'button', text: 'Decline' }])
  s.lock(true)
  first.emit('action', allow)
  assert.equal(s.shown[1].options.id, first.options.id)
  assert.equal(s.shown[1].options.silent, true)
  assert.deepEqual(s.actions, [])
  s.lock(false)
  first.emit('action', allow)
  s.shown[1].emit('action', { actionIndex: 2 })
  s.shown[1].emit('action', allow)
  await checked()
  s.shown[1].emit('action', decline)
  desktop.show(question('two'), false)
  desktop.show(question('three'), false)
  s.shown[2].emit('action', allow)
  s.lock(true)
  s.shown[3].emit('action', decline)
  desktop.show(question('four'), false)
  desktop.take('task')
  s.shown[4].emit('action', decline)
  assert.deepEqual(s.actions, ['allow|task|one', 'deny|task|three'])
})

test('an unpacked Jetto leaves the installed notification server registered', () => {
  const servers = new Map<string, string>()
  function launch(exe: string, installed: boolean) {
    const app = { name: 'Jetto', setToastActivatorCLSID(id: string) { servers.set(id, exe) } }
    setActivator(app, installed)
    return app.name
  }
  assert.equal(launch('installed.exe', true), 'Jetto')
  assert.equal(launch('first.exe', false), 'Jetto (unpacked)')
  assert.equal(launch('second.exe', false), 'Jetto (unpacked)')
  assert.equal(servers.get('{81E43EEC-9DF2-4CC6-ADA8-CC9182DF5E83}'), 'installed.exe')
  assert.deepEqual([...servers.values()], ['installed.exe', 'second.exe'])
})

test('Windows clears the toasts of a crashed window with the same data before showing a new one', async t => {
  const folder = mkdtempSync(join(tmpdir(), 'jetto-toasts-')), root = process.env.SystemRoot
  t.after(() => {
    if (root === undefined) delete process.env.SystemRoot
    else process.env.SystemRoot = root
    rmSync(folder, { recursive: true, force: true })
  })
  process.env.SystemRoot = folder
  const history = ['old'], ready = Promise.withResolvers<void>()
  const registered = register(folder, folder, async (program: string, args: string[]) => {
    if (program.endsWith('powershell.exe')) {
      assert.match(args.at(-1)!, /ToastNotificationManager.*::History/)
      assert.ok(args.at(-1)!.includes(`.RemoveGroup('${group(folder)}', 'dev.jetto.desktop')`))
      assert.notEqual(group(folder), group(folder + '-other'))
      await ready.promise
      history.length = 0
    }
    return ''
  })
  const s = system(), desktop = s.win(registered)
  desktop.show(question('new'), false)
  await checked()
  const early = s.shown.length
  ready.resolve()
  await registered
  assert.deepEqual(history, [])
  assert.equal(early, 0)
  assert.equal(s.shown.length, 1)
})

test('Windows takes a button number and returns the exact toast that supplied it', async () => {
  const s = system(), desktop = s.win()
  desktop.show(question('one'), false)
  await Promise.resolve()
  const first = s.shown[0], xml = first.options.toastXml!
  assert.equal(first.options.id, 'task')
  assert.equal(first.options.groupId, 'jetto-test')
  assert.ok(xml.includes('<text>A &lt;b&gt; &amp; B</text><text>Run this command?</text><text>echo &quot;&lt;b&gt;&amp;&quot;</text>'))
  assert.ok(xml.includes('<audio silent="true"/>'))
  assert.ok(!xml.includes('allow|') && !xml.includes('deny|'))
  const buttons = (n: typeof first) => [...n.options.toastXml!.matchAll(/arguments="([^"]+)"/g)].map(m => m[1].replaceAll('&amp;', '&'))
  const [old] = buttons(first)
  assert.match(old, /^type=action&action=0&tag=task&/)
  first.emit('show')
  first.emit('close', { reason: 'timedOut' })
  desktop.show(question('two'), true)
  await Promise.resolve()
  const next = s.shown[1], [allow, deny] = buttons(next)
  assert.ok(!next.options.toastXml!.includes('<audio'))
  assert.notEqual(allow, old)
  next.emit('show')
  first.emit('click')
  s.activate(old, 0)
  s.activate(allow, 1)
  s.activate(deny, 1)
  s.activate(allow, 0)
  assert.deepEqual(s.actions, ['deny|task|two'])
  desktop.show(question('three'), false)
  await Promise.resolve()
  const last = s.shown.at(-1)!
  last.emit('show')
  last.emit('close', { reason: 'timedOut' })
  last.emit('click')
  assert.deepEqual(s.actions, ['deny|task|two', 'open|task'])
  await desktop.clear()
})

test('Windows can finish showing a toast after it was answered or Jetto began to quit', async () => {
  const s = system(), desktop = s.win()
  desktop.show(question('gone'), false)
  desktop.take('task')
  await Promise.resolve()
  assert.equal(s.shown.length, 0)
  desktop.show(question('pending'), false)
  await Promise.resolve()
  const notice = s.shown[0]
  let closed = 0
  notice.once('close', () => { closed++ })
  const cleared = desktop.clear()
  assert.equal(closed, 0)
  notice.emit('show')
  await cleared
  assert.equal(closed, 1)
  notice.emit('click')
  assert.deepEqual(s.actions, [])
})

test('Quit gives the service a second, even if the desktop is already gone', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const desktop = system().mac()
  await withdraw({ ...desktop, clear() { throw new Error('gone') } })
  let done = false
  const end = withdraw({ ...desktop, clear: () => new Promise(() => {}) }).then(() => { done = true })
  t.mock.timers.tick(999)
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(done, false)
  t.mock.timers.tick(1)
  await end
  assert.equal(done, true)
})
