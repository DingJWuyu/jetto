import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { closeSync, existsSync, fstatSync, mkdtempSync, openSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { receive, send } from '../src/deb.ts'
import { longestList } from '../src/release.ts'
import { signer } from './signer.ts'

const linux = { skip: process.platform !== 'linux' }
const owner = signer(), keys = [owner.point], mine = '1.2.9'
const bytes = Buffer.alloc(270_011, 42)
const release = {
  what: 'jetto linux-x64-deb', file: 'Jetto-linux-x64.deb', version: '1.2.10', size: bytes.length, news: [],
  sha256: createHash('sha256').update(bytes).digest('hex'),
}
const list = owner.list(release)

function home(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'jetto-deb-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

function message(list: Buffer, body = bytes) {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(list.length)
  return Buffer.concat([length, list, body])
}

function received(t: TestContext, data: Buffer, dir = home(t)) {
  const path = join(dir, 'input')
  writeFileSync(path, data)
  const fd = openSync(path, 'r')
  try { return receive(fd, dir, keys, mine) }
  finally { closeSync(fd) }
}

test('the desktop hands over just the length, signed list and checked bytes, with no public file', linux, t => {
  const dir = home(t), file = join(dir, release.file)
  writeFileSync(file, bytes)
  const input = send(file, list, release)
  try {
    assert.equal(fstatSync(input).nlink, 0)
    assert.equal(fstatSync(input).mode & 0o777, 0o600)
    assert.deepEqual(readFileSync(input), message(list))
  } finally { closeSync(input) }
  writeFileSync(file, Buffer.alloc(bytes.length))
  assert.throws(() => send(file, list, release), /changed/)
  assert.deepEqual(readdirSync(dir), [release.file])
})

test('only the signed number of bytes reaches a new private file, even across more than one buffer', linux, t => {
  const data = Buffer.concat([message(list), Buffer.from('another package')])
  const file = received(t, data)
  assert.equal(statSync(file).mode & 0o777, 0o600)
  assert.deepEqual(readFileSync(file), bytes)
  const dir = home(t), existing = join(dir, 'jetto.deb')
  writeFileSync(existing, 'first')
  assert.throws(() => received(t, data, dir), /EEXIST/)
  assert.equal(readFileSync(existing, 'utf8'), 'first')
})

test('root refuses a long or short list, another key, a different system and any version that is not newer', linux, t => {
  assert.throws(() => received(t, message(Buffer.alloc(longestList + 1))), /list/)
  for (const n of [0, 3, 4, list.length]) assert.throws(() => received(t, message(list).subarray(0, n)), /changed/)
  for (const bad of [signer().list(release), owner.list({ ...release, what: 'jetto linux-x64' })])
    assert.throws(() => received(t, message(bad)), /unsigned/)
  for (const version of [mine, '1.2.8', '1.1.99']) {
    const dir = home(t)
    assert.throws(() => received(t, message(owner.list({ ...release, version })), dir), /older/)
    assert.ok(!existsSync(join(dir, 'jetto.deb')))
  }
})

test('a short package or one changed byte cannot reach apt-get', linux, t => {
  const data = message(list)
  assert.throws(() => received(t, data.subarray(0, -1)), /changed/)
  data[data.length - 1] ^= 1
  assert.throws(() => received(t, data), /changed/)
})
