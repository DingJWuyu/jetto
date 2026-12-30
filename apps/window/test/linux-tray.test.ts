import assert from 'node:assert/strict'
import { hostname } from 'node:os'
import { test } from 'node:test'
import { cookie, oldTray, panel } from '../src/linux-tray.ts'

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
