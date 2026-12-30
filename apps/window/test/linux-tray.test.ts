import assert from 'node:assert/strict'
import { once } from 'node:events'
import { hostname } from 'node:os'
import { test } from 'node:test'
import { launcher } from '../src/bus.ts'
import { cookie, oldTray, panel } from '../src/linux-tray.ts'
import { start } from '../src/process.ts'

test('a watcher needs a real host. Either system command can ask', async () => {
  for (const host of [false, true]) {
    const called: string[] = []
    assert.equal(await panel(async (tool, args) => {
      called.push(tool)
      assert.equal(args.at(-1), 'IsStatusNotifierHostRegistered')
      return '(<' + host + '>,)'
    }), host)
    assert.deepEqual(called, ['gdbus'])
    assert.equal(await panel(async tool => tool === 'busctl' ? 'b ' + host : ''), host)
  }
  assert.equal(await panel(async () => ''), false)
  assert.equal(await panel(async () => 'untrue'), false)
})

test('the X11 connection uses only a matching local display', async () => {
  const field = (s: string) => Buffer.concat([Buffer.from([0, s.length]), Buffer.from(s)])
  const record = (address: string, number: string, id: string) => Buffer.concat([
    Buffer.from([1, 0]), field(address), field(number), field('MIT-MAGIC-COOKIE-1'), field(id.repeat(16)),
  ])
  const local = process.env.XAUTHLOCALHOSTNAME || hostname()
  const records = Buffer.concat([record('another', '2', 'a'), record(local, '3', 'b'), record(local, '2', 'c')])
  assert.equal(cookie(records, '2')?.toString(), 'c'.repeat(16))
  assert.equal(cookie(records, '4'), undefined)
  assert.equal(cookie(records.subarray(0, -1), '2'), undefined)
  for (const display of ['', 'remote:1', ':1/../../file', 'localhost:10.0']) assert.equal(await oldTray(display), false)
})

test('the dock hears how many wait and when to clear the number', { skip: process.platform !== 'linux' }, async t => {
  const options = { stdio: 'pipe' as const, timeout: 8000 }
  const bus = start('dbus-daemon', ['--session', '--nofork', '--print-address'], options)
  t.after(() => { bus.kill() })
  const old = process.env.DBUS_SESSION_BUS_ADDRESS
  t.after(() => {
    if (old === undefined) delete process.env.DBUS_SESSION_BUS_ADDRESS
    else process.env.DBUS_SESSION_BUS_ADDRESS = old
  })
  const [address] = await once(bus.stdout!, 'data')
  process.env.DBUS_SESSION_BUS_ADDRESS = address.toString().trim()
  const dock = start('dbus-monitor', ['--session', "type='signal',interface='com.canonical.Unity.LauncherEntry'"], options)
  t.after(() => { dock.kill() })
  let heard = '', sent = false
  for await (const part of dock.stdout!) {
    heard += part
    if (!sent && heard.includes('NameAcquired')) {
      sent = true
      const count = launcher()
      count(0)
      count(3)
      count(0)
    }
    if (heard.includes('boolean false')) break
  }
  const updates = heard.split('path=/dev/jetto/desktop; interface=com.canonical.Unity.LauncherEntry; member=Update').slice(1)
  assert.equal(updates.length, 2, heard)
  const senders = [...heard.matchAll(/sender=(:[\d.]+) .*path=\/dev\/jetto\/desktop/g)].map(m => m[1])
  assert.equal(senders.length, 2)
  assert.equal(senders[0], senders[1])
  for (const [i, line] of updates.entries()) {
    assert.match(line, /string "application:\/\/dev\.jetto\.desktop"/)
    assert.match(line, /string "count"\s+variant\s+int64 /)
    assert.match(line, /string "count-visible"\s+variant\s+boolean /)
    assert.ok(line.includes(i ? 'int64 0' : 'int64 3'))
    assert.ok(line.includes(i ? 'boolean false' : 'boolean true'))
  }
})
