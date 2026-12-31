import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { test, type TestContext } from 'node:test'
import { escape, linuxNotifications } from '../src/notify-linux.ts'
import { start } from '../src/process.ts'
import { card, stillHere, words } from '../src/words.ts'
import { asking } from './news-data.ts'

const linux = { skip: process.platform !== 'linux', timeout: 12_000 }

async function privateBus(t: TestContext) {
  const bus = start('dbus-daemon', ['--session', '--nofork', '--print-address'], { stdio: 'pipe' })
  const old = process.env.DBUS_SESSION_BUS_ADDRESS
  t.after(() => {
    bus.kill()
    if (old === undefined) delete process.env.DBUS_SESSION_BUS_ADDRESS
    else process.env.DBUS_SESSION_BUS_ADDRESS = old
  })
  const [line] = await once(bus.stdout!, 'data')
  const address = line.toString().trim()
  assert.match(address, /^unix:/)
  process.env.DBUS_SESSION_BUS_ADDRESS = address
  return async (...caps: string[]) => {
    const script = join(import.meta.dirname, '../../../ui/test/window/notify.py')
    const child = start('/usr/bin/python3', ['-I', script, ...caps], { stdio: ['pipe', 'pipe', 'inherit'] })
    t.after(() => { child.kill() })
    const lines = createInterface({ input: child.stdout! })[Symbol.asyncIterator]()
    async function next() {
      const line = await lines.next()
      assert.ok(!line.done, 'the notification service ended')
      return JSON.parse(line.value)
    }
    assert.equal(await next(), 'ready')
    return {
      next, press(action: string) { child.stdin!.write(action + '\n') },
      async stop() { child.kill(); await once(child, 'exit') },
    }
  }
}

test('markup characters are text', () => {
  assert.equal(escape('a <b>&</b> c'), 'a &lt;b&gt;&amp;&lt;/b&gt; c')
  assert.equal(escape("echo 'x'"), "echo 'x'")
})

test('a bad answer ends the connection and the next notification can find a new bus', linux, async t => {
  const serve = await privateBus(t), service = await serve('actions')
  const address = process.env.DBUS_SESSION_BUS_ADDRESS
  const name = 'jetto-test-' + process.pid
  const bad = createServer(socket => socket.once('data', () => socket.write('OK 0123456789abcdef0123456789abcdef\r\nnot a binary reply')))
  bad.listen('\0' + name)
  t.after(() => { bad.close() })
  await once(bad, 'listening')
  process.env.DBUS_SESSION_BUS_ADDRESS = 'unix:abstract=' + name
  const plain = Promise.withResolvers<void>()
  const desktop = linuxNotifications(() => assert.fail(), () => plain.resolve(), () => assert.fail())
  const reminder = card(stillHere(false))
  desktop.show(reminder, false)
  await plain.promise
  process.env.DBUS_SESSION_BUS_ADDRESS = address
  desktop.show(reminder, false)
  assert.equal((await service.next())[4], reminder.body)
  await desktop.clear()
  assert.deepEqual(await service.next(), [7])
})

test('the service hears the words, the sound and gives the click', linux, async t => {
  const serve = await privateBus(t), service = await serve('actions', 'body-markup', 'sound')
  const clicked = Promise.withResolvers<string>(), errors: string[] = []
  const desktop = linuxNotifications(clicked.resolve, () => errors.push('plain'), () => errors.push('sound'))
  const reminder = card(stillHere(false))
  for (const loud of [true, false]) {
    desktop.show(reminder, loud)
    const hints = loud ? { 'sound-name': 'message-new-instant' } : { 'suppress-sound': true }
    assert.deepEqual(await service.next(), ['Jetto', loud ? 0 : 7, 'dev.jetto', 'Jetto', reminder.body,
      ['default', 'Open'], { 'desktop-entry': 'dev.jetto', ...hints }, -1])
  }
  service.press('default')
  assert.equal(await clicked.promise, 'open|')
  await desktop.clear()
  assert.deepEqual(await service.next(), [7])
  assert.deepEqual(errors, [])
})

test('a refused notification leaves the others available for withdrawal', linux, async t => {
  const serve = await privateBus(t), service = await serve('actions')
  const plain = Promise.withResolvers<string>()
  const desktop = linuxNotifications(() => assert.fail(), c => plain.resolve(c.title), () => assert.fail())
  const reminder = card(stillHere(false))
  desktop.show(reminder, false)
  assert.equal((await service.next())[4], reminder.body)
  desktop.show({ ...reminder, tag: 'other', title: 'Refuse' }, false)
  assert.equal(await plain.promise, 'Refuse')
  await desktop.clear()
  assert.deepEqual(await service.next(), [7])
})

test('a slow second question leaves the first one clickable and both can be withdrawn', linux, async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const serve = await privateBus(t), service = await serve('actions')
  const clicked = Promise.withResolvers<string>(), fallback = Promise.withResolvers<string>()
  const desktop = linuxNotifications(clicked.resolve, c => fallback.resolve(c.tag), () => assert.fail())
  function ask(task: string, title: string) {
    const { question } = asking(task, 'echo ' + task)
    desktop.show(card(words({ kind: 'asked', task, title, question, answers: true, first: true })!), false)
  }
  ask('one', 'First')
  const first = await service.next()
  ask('two', 'Slow')
  assert.equal((await service.next())[3], 'Slow')
  t.mock.timers.tick(5200)
  assert.equal(await fallback.promise, 'two')
  const decline = first[5][4]
  service.press(decline)
  assert.equal(await service.next(), true, 'the sender of the first question should still be connected')
  assert.equal(await clicked.promise, 'deny|one|qecho one')
  await desktop.clear()
  assert.deepEqual(await service.next(), [8])
  assert.deepEqual(await service.next(), [7])
})

test('the question after a late one does not share its number', linux, async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const serve = await privateBus(t), service = await serve('actions')
  const fallback = Promise.withResolvers<string>()
  const desktop = linuxNotifications(() => assert.fail(), c => fallback.resolve(c.title), () => assert.fail())
  const reminder = card(stillHere(false))
  for (const title of ['First', 'Slow']) desktop.show({ ...reminder, title }, false)
  assert.deepEqual((await service.next()).slice(1, 4), [0, 'dev.jetto', 'First'])
  assert.deepEqual((await service.next()).slice(1, 4), [7, 'dev.jetto', 'Slow'])
  t.mock.timers.tick(5200)
  assert.equal(await fallback.promise, 'Slow')
  desktop.show({ ...reminder, title: 'Third' }, false)
  // The late answer still names 7 and withdraws it.
  assert.deepEqual((await service.next()).slice(1, 4), [0, 'dev.jetto', 'Third'])
  await desktop.clear()
})

test('only the current service can answer its question, and a new one can reuse the number', linux, async t => {
  const serve = await privateBus(t), first = await serve('actions', 'body-markup', 'sound')
  const { question } = asking('a', 'echo <b>&')
  question.id = 'one'
  const original = card(words({ kind: 'asked', task: 'a', title: '<b>&', question, answers: true, first: true })!)
  const heard: string[] = [], click = Promise.withResolvers<void>(), beep = Promise.withResolvers<void>()
  const desktop = linuxNotifications(a => { heard.push(a); click.resolve() }, () => heard.push('plain'), beep.resolve)
  desktop.show(original, false)
  const ask = await first.next()
  assert.equal(ask[3], original.title)
  assert.equal(ask[4], 'Run this command?\necho &lt;b&gt;&amp;')
  assert.deepEqual(ask[5], ['default', 'Open', 'allow|a|one', 'Allow', 'deny|a|one', 'Decline'])
  const stranger = start('gdbus', ['emit', '--session', '--object-path', '/org/freedesktop/Notifications',
    '--signal', 'org.freedesktop.Notifications.ActionInvoked', 'uint32 7', 'allow|a|one'], { stdio: 'ignore' })
  assert.equal((await once(stranger, 'exit'))[0], 0)
  first.press('deny|a|one')
  await click.promise
  assert.deepEqual(heard, ['deny|a|one'])
  assert.deepEqual(await first.next(), [7])
  desktop.show(original, false)
  assert.equal((await first.next())[1], 0)
  await first.stop()
  const second = await serve()
  desktop.show(original, true)
  const bare = await second.next()
  assert.equal(bare[1], 0)
  assert.equal(bare[4], 'Run this command?\necho <b>&\nOpen Jetto to answer.')
  assert.deepEqual(bare[5], ['default', 'Open'])
  await beep.promise
  second.press('allow|a|one')
  desktop.take('a')
  assert.deepEqual(await second.next(), [7])
  await desktop.clear()
  assert.deepEqual(heard, ['deny|a|one'])
})
