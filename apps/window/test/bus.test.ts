import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { address, conversation, type Packet } from '../src/bus.ts'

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
    const received: Packet[] = []
    const hear = conversation(data => sent.push(data), 1000, p => received.push(p))
    hear(all.subarray(0, cut))
    assert.equal(received.length, 0)
    assert.equal(sent.length, cut < ok.length ? 1 : 2)
    hear(all.subarray(cut))
    assert.equal(received.length, 1)
    assert.deepEqual(received[0].values, [':1.0'])
    assert.deepEqual(sent, [Buffer.from('\0AUTH EXTERNAL 31303030\r\n'), hello])
  }
  const refused = conversation(() => {}, 1000, () => assert.fail())
  assert.throws(() => refused(Buffer.from('REJECTED EXTERNAL\r\n')))
})

// Recorded from a private dbus-daemon and dunst, with the bus GUID replaced.
test('a split anywhere in the replies and signals from dunst keeps their order', () => {
  const bytes = readFileSync(new URL('./dunst.bin', import.meta.url))
  const expected = [
    [1, undefined, [':1.4']], [0, 'NameAcquired', [':1.4']], [2, undefined, []], [3, undefined, [':1.1']],
    [4, undefined, [['actions', 'body', 'body-hyperlinks', 'icon-static', 'synchronous', 'private-synchronous',
      'x-canonical-private-synchronous', 'x-dunst-stack-tag', 'body-markup']]],
    [5, undefined, [2]], [0, 'ActionInvoked', [2, 'allow|task|quest']], [0, 'NotificationClosed', [2, 2]],
  ]
  for (let cut = 0; cut < bytes.length; cut++) {
    const received: Packet[] = []
    const hear = conversation(() => {}, 1000, p => received.push(p))
    if (!cut) for (const byte of bytes) hear(Buffer.of(byte))
    else { hear(bytes.subarray(0, cut)); hear(bytes.subarray(cut)) }
    assert.deepEqual(received.map(p => [p.reply, p.member, p.values]), expected)
    assert.equal(received[6].sender, ':1.1')
    assert.equal(received[6].path, '/org/freedesktop/Notifications')
    assert.equal(received[6].iface, 'org.freedesktop.Notifications')
  }
})

test('an invalid header, signature, length, character or terminator ends the conversation', () => {
  const bytes = readFileSync(new URL('./dunst.bin', import.meta.url))
  const prefix = bytes.subarray(0, bytes.indexOf('\r\n') + 2)
  const hello = bytes.subarray(prefix.length), wrong = Buffer.from('not a binary reply')
  for (const offset of [0, 3, 12, 18, hello.indexOf(':1.4'), hello.indexOf(':1.4') + 4]) {
    const hear = conversation(() => {}, 1000, () => assert.fail())
    const bad = Buffer.from(hello)
    if (offset === 12) bad.writeUInt32LE(0xffffffff, offset)
    else bad[offset] = 0xff
    hear(prefix)
    assert.throws(() => hear(bad), /Invalid session bus message|encoded data/)
  }
  const hear = conversation(() => {}, 1000, () => assert.fail())
  hear(prefix)
  assert.throws(() => hear(wrong), /Invalid session bus message/)
})
