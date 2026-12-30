import assert from 'node:assert/strict'
import { test } from 'node:test'
import { address, greeting } from '../src/bus.ts'

test('the session bus can have a path, an abstract name or the default socket in the runtime folder', () => {
  const dir = { XDG_RUNTIME_DIR: '/run/user/1000' }
  assert.equal(address({}), `/run/user/${process.geteuid?.()}/bus`)
  assert.equal(address({ XDG_RUNTIME_DIR: '' }), undefined)
  assert.equal(address(dir), '/run/user/1000/bus')
  assert.equal(address({ ...dir, DBUS_SESSION_BUS_ADDRESS: 'tcp:host=localhost' }), undefined)
  assert.equal(address({ DBUS_SESSION_BUS_ADDRESS: 'unix:path=/tmp/a%20b,guid=a' }), '/tmp/a b')
  assert.equal(address({ DBUS_SESSION_BUS_ADDRESS: 'unix:path=%xx;unix:abstract=jetto%2ctest' }), '\0jetto,test')
})

test('a recorded exchange with dbus-daemon can break at every byte of AUTH or the reply to Hello', () => {
  const ok = Buffer.from('OK 0123456789abcdef0123456789abcdef\r\n')
  const hello = Buffer.from('424547494e0d0a6c01000100000000010000006d00000001016f00150000002f6f72672f66726565' +
    '6465736b746f702f4442757300000002017300140000006f72672e667265656465736b746f702e4442757300000000' +
    '030173000500000048656c6c6f00000006017300140000006f72672e667265656465736b746f702e4442757300000000', 'hex')
  const response = Buffer.from('6c02010109000000010000003d00000006017300040000003a312e3000000000' +
    '0501750001000000080167000173000007017300140000006f72672e667265656465736b746f702e4442757300000000040000003a312e3000', 'hex')
  const all = Buffer.concat([ok, response])
  for (let cut = 1; cut < all.length; cut++) {
    const sent: Buffer[] = []
    const hear = greeting(data => sent.push(data), 1000)
    assert.equal(hear(all.subarray(0, cut)), undefined)
    assert.equal(sent.length, cut < ok.length ? 1 : 2)
    assert.equal(hear(all.subarray(cut)), true)
    assert.deepEqual(sent, [Buffer.from('\0AUTH EXTERNAL 31303030\r\n'), hello])
  }
  const refused = greeting(() => {}, 1000)
  assert.equal(refused(Buffer.from('REJECTED EXTERNAL\r\n')), false)
})
