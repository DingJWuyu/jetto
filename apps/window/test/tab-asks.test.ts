import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Push } from '../../../ui/src/protocol.ts'
import { unavailable } from '../src/contract.ts'
import { Folders } from '../src/folders.ts'
import { request } from '../src/tab/rules.ts'
import { wish } from '../src/tab/wish.ts'

test('a permission question names only the requested device or right', () => {
  assert.equal(wish('media', 'audio'), 'microphone')
  assert.equal(wish('media', 'video'), 'camera')
  assert.equal(wish('media', 'unknown'), undefined)
  for (const [name, what] of Object.entries({
    geolocation: 'place', 'geolocation-approximate': 'place', 'clipboard-read': 'clipboard', notifications: 'notifications',
    sensors: 'sensors', fileSystem: 'files', 'local-fonts': 'fonts', midiSysex: 'midi',
  })) assert.equal(wish(name), what)
  for (const name of ['media', 'display-capture', 'usb', 'hid', 'serial', 'bluetooth', 'midi', 'unknown', 'openExternal',
    'pointerLock', 'keyboardLock', 'clipboard-sanitized-write', 'persistent-storage', 'toString']) {
    assert.equal(wish(name), undefined)
  }
  assert.equal(wish('display-capture', 'video'), undefined)
})

test('an answer identifies a question and cannot give a download a path', () => {
  const folders = new Folders('data')
  folders.learn({ t: 'changes', changes: [{ is: 'task', task: { id: 'T', project: 'P' } }] } as Push)
  const reply = { do: 'answer', id: 1, yes: true }
  const call = (args: object) => request(folders, { task: 'T', project: 'P', what: { ...reply, ...args } }).what
  for (const args of [{}, { yes: false }, { name: 'buyer', password: 'pears' }]) assert.deepEqual(call(args), { ...reply, ...args })
  for (const bad of [{ path: '../file' }, { id: -1 }, { id: 0 }, { id: NaN }, { id: 1.1 }, { id: 2 ** 53 }, { id: '1' },
    { yes: 'yes' }, { name: 'buyer' }, { password: 1 }, { yes: false, name: 'a', password: 'b' }]) {
    assert.throws(() => call(bad), e => e === unavailable)
  }
})
