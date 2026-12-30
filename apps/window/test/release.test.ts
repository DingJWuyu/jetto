import assert from 'node:assert/strict'
import { generateKeyPairSync, sign } from 'node:crypto'
import { test } from 'node:test'
import { longestList, type Platform, publicKey, readRelease } from '../src/release.ts'
import { KEYS, LIST, platform, RELEASES, source } from '../src/source.ts'
import { newer, version } from '../src/version.ts'

function signer() {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
  const { x, y } = publicKey.export({ format: 'jwk' })
  const point = Buffer.concat([x!, y!].map(n => Buffer.from(n, 'base64url'))).toString('hex')
  return { point, list(data: unknown) {
    const body = Buffer.isBuffer(data) ? data : Buffer.from(JSON.stringify(data))
    const signature = sign('sha256', body, { key: privateKey, dsaEncoding: 'ieee-p1363' })
    return Buffer.concat([Buffer.from(signature.toString('hex') + '\n'), body])
  } }
}
const old = signer(), fresh = signer(), stranger = signer()
const platformFiles = {
  'windows-x64': 'Jetto-0.2.0-setup.exe', 'macos-arm64': 'Jetto-macos-arm64.tar.gz', 'macos-x64': 'Jetto-macos-x64.tar.gz',
  'linux-x64': 'Jetto-linux-x64.tar.xz', 'linux-x64-appimage': 'Jetto-linux-x64.AppImage', 'linux-x64-deb': 'Jetto-linux-x64.deb',
}
const body = { what: 'jetto linux-x64-deb', version: '0.2.0', file: 'Jetto-linux-x64.deb', size: 5, sha256: 'a'.repeat(64) }
const read = (list: Buffer, key = old.point) => readRelease(list, 'linux-x64-deb', [key])

test('versions have exactly three numbers and compare as numbers', () => {
  assert.deepEqual(version('0.10.2'), [0, 10, 2])
  assert.ok(newer('0.10.0', '0.9.9'))
  for (const bad of ['', '1', '1.2', '1.2.3.4', '1.2.x', 'v1.2.3', '1.2.-3', '1.2.3-beta', '1..3', '9999999.0.0']) {
    assert.equal(version(bad), undefined)
    assert.ok(!newer(bad, '0.1.0') && !newer('0.1.0', bad))
  }
})

test('the built-in address and one valid verification point come together', () => {
  assert.equal(KEYS.length, RELEASES ? 1 : 0)
  if (RELEASES) {
    assert.match(RELEASES, /^https:\/\/[^?#]+\/$/)
    assert.match(KEYS[0], /^[0-9a-f]{128}$/)
    assert.ok(publicKey(KEYS[0]))
  } else assert.equal(source('folder'), undefined)
  assert.match(LIST, /^(\.\d+)?\.txt$/)
  assert.ok(publicKey(old.point))
  for (const bad of ['', '00', '0'.repeat(128), 'f'.repeat(128), 'zz'.repeat(64), old.point.slice(0, 64) + '1'.repeat(64)]) {
    assert.equal(publicKey(bad), undefined)
    assert.equal(read(old.list(body), bad), undefined)
  }
})

test('the installer and the processor decide the list', () => {
  for (const kind of ['appimage', 'deb', 'folder', 'package']) {
    assert.equal(platform(kind, 'win32', 'x64'), 'windows-x64')
    for (const cpu of ['arm64', 'x64'] as const) assert.equal(platform(kind, 'darwin', cpu), 'macos-' + cpu)
  }
  assert.equal(platform('folder', 'linux', 'x64'), 'linux-x64')
  assert.equal(platform('appimage', 'linux', 'x64'), 'linux-x64-appimage')
  assert.equal(platform('deb', 'linux', 'x64'), 'linux-x64-deb')
  assert.equal(platform('deb', 'linux', 'arm64'), undefined)
  assert.equal(platform('folder', 'sunos', 'x64'), undefined)
})

test('only a signed list of this program with the right file for this system counts', () => {
  const platforms = Object.keys(platformFiles) as Platform[]
  for (const here of platforms) {
    const file = platformFiles[here], list = old.list({ ...body, what: 'jetto ' + here, file, news: ['Faster'] })
    assert.deepEqual(readRelease(list, here, [old.point])?.news, ['Faster'])
    assert.equal(readRelease(list, here, []), undefined)
    for (const other of platforms) if (other !== here) assert.equal(readRelease(list, other, [old.point]), undefined)
    for (const bad of ['../' + file, '/' + file, '..\\' + file, 'a.bat', 'a.tar.gz.exe?', '.tar.xz', 'a#' + file]) {
      assert.equal(readRelease(old.list({ ...body, what: 'jetto ' + here, file: bad }), here, [old.point]), undefined)
    }
  }
  assert.equal(readRelease(old.list({ ...body, what: 'jetto linux-x64', file: 'a.tar.gz' }), 'linux-x64', [old.point]), undefined)
  assert.deepEqual(read(old.list(body)), { ...body, news: [] })
  for (const bad of [{ what: 'another program' }, { version: 'newest' }, { version: [1, 2, 3] }, { size: undefined },
    { size: -1 }, { size: 1.5 }, { size: 2 ** 54 }, { sha256: 'x'.repeat(64) }, { sha256: 'a' }, { news: [42] }, { news: null },
    { news: ['x'.repeat(longestList)] }]) assert.equal(read(old.list({ ...body, ...bad })), undefined)
  for (const bad of [Buffer.from('{}'), old.list(null), old.list(Buffer.from([0xff])), old.list(Buffer.from('{'))]) assert.equal(read(bad), undefined)
})

test('each generation accepts only its own key and only a higher version is offered', () => {
  for (const v of ['0.1.2', '0.1.99', '0.2.0', '0.2.1', '0.10.0', '9.0.0', '999999.0.0']) {
    const next = { ...body, version: v }
    for (const writer of [old, fresh, stranger]) {
      const list = writer.list(next)
      for (const reader of [old, fresh]) {
        const release = read(list, reader.point)
        assert.equal(!!release, writer === reader)
        if (release) {
          assert.equal(newer(release.version, '0.2.0'), !['0.1.2', '0.1.99', '0.2.0'].includes(v))
          if (writer === old && !v.startsWith('0.1.')) for (const mine of ['0.1.0', '0.1.1', '0.1.2']) assert.ok(newer(v, mine))
        }
      }
    }
  }
})

test('a different signature, a changed byte and a cut list are all refused', () => {
  const list = old.list(body)
  for (const signature of ['', '00', '0'.repeat(128), 'f'.repeat(128), 'zz'.repeat(64)]) {
    assert.equal(read(Buffer.concat([Buffer.from(signature + '\n'), list.subarray(129)])), undefined)
  }
  for (const i of [9, 128, list.length - 1]) {
    const changed = Buffer.from(list)
    changed[i] ^= 1
    assert.equal(read(changed), undefined)
  }
  assert.equal(read(Buffer.from(list.toString().replace('0.2.0', '0.2.1'))), undefined)
  assert.equal(read(Buffer.concat([fresh.list(body).subarray(0, 129), list.subarray(129)])), undefined)
  assert.equal(read(list.subarray(1)), undefined)
  assert.equal(read(list.subarray(0, -1)), undefined)
})

test('Node signatures with either high or low s work on every system', () => {
  const seen = new Set<number>()
  for (let i = 0; i < 100 && seen.size < 2; i++) {
    const list = old.list(body)
    seen.add(parseInt(list.toString('ascii', 64, 66), 16) >> 7)
    assert.ok(read(list))
  }
  assert.equal(seen.size, 2)
})
