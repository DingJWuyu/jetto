// node --test packaging/linux/test-manifest.mjs   (needs tar and xz)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { FILE, manifest } from './manifest.mjs'

const cargoToml = '[workspace]\nmembers = []\n\n[workspace.package]\nversion = "0.3.1"\nedition = "2024"\n'

/// A small tar: one 512-byte header per entry (name, size in octal, "ustar\0" or GNU magic), then the padded bytes.
function tar(entries, magic = 'ustar\0') {
  const parts = []
  for (const [name, body = ''] of entries) {
    const header = Buffer.alloc(512)
    header.write(name, 0, 'latin1')
    header.write(body.length.toString(8).padStart(11, '0'), 124, 'latin1')
    header.write(magic, 257, 'latin1')
    header.fill(32, 148, 156)
    header.write(header.reduce((sum, b) => sum + b, 0).toString(8).padStart(6, '0') + '\0 ', 148, 'latin1')
    const data = Buffer.alloc(Math.ceil(body.length / 512) * 512)
    data.write(body, 0, 'latin1')
    parts.push(header, data)
  }
  return Buffer.concat([...parts, Buffer.alloc(1024)])
}
const all = ['jetto', 'add-to-menu', 'LICENSE.txt', 'third-party.txt', 'app/portable.sh', 'app/jetto', 'app/jetto-engine',
  'app/jetto-dictation', 'app/resources/app.asar', 'app/LICENSE', 'app/LICENSES.chromium.html']
const pack = (paths, magic) => execFileSync('xz', ['-c'], { input: tar(paths.map(name => ['Jetto/' + name, 'x'.repeat(700)]), magic) })
const bytes = pack(all)
const good = { archive: `out/${FILE}`, bytes, cargoToml, news: '- Faster\n\n* Linux build\n' }

test('has the windows-x64.txt keys in the same order', () => {
  const body = manifest(good)
  const parsed = JSON.parse(body)
  assert.deepEqual(Object.keys(parsed), ['what', 'version', 'file', 'size', 'sha256', 'news'])
  assert.deepEqual(parsed, {
    what: 'jetto linux-x64', version: '0.3.1', file: FILE, size: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'), news: ['Faster', 'Linux build'],
  })
  assert.equal(body.toString(), JSON.stringify(parsed), 'one line, no trailing newline, as signed')
})

test('reads names past file bodies, in GNU and POSIX archives', () => {
  assert.doesNotThrow(() => manifest({ ...good, bytes: pack(all, 'ustar  \0') }))
})

test('refuses the wrong archive, missing files and entries outside Jetto/', () => {
  assert.throws(() => manifest({ ...good, archive: 'Jetto-macos-x64.tar.gz' }), /Expected Jetto-linux-x64/)
  assert.throws(() => manifest({ ...good, bytes: Buffer.from('plain') }), /not xz/)
  for (const name of all) {
    const bytes = pack(all.filter(item => item !== name))
    assert.throws(() => manifest({ ...good, bytes }), { message: `The archive has no Jetto/${name}.` })
  }
  assert.throws(() => manifest({ ...good, bytes: pack([...all, '../outside']) }), /belongs in Jetto/)
})

test('news and version follow the release.mjs rules', () => {
  assert.throws(() => manifest({ ...good, news: '\n \n' }), /1 to 12/)
  assert.throws(() => manifest({ ...good, cargoToml: '[package]\nversion = "1.0.0"\n' }), /three-part/)
})
