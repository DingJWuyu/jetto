import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { moveDownload } from '../src/tab/destination.ts'

for (const code of ['EISDIR', 'ENO_LINKS_HERE', 'EXDEV']) {
  test('a disk that refuses hard links with ' + code + ' keeps both files', async t => {
    const dir = mkdtempSync(join(tmpdir(), 'jetto-download-'))
    t.after(() => rmSync(dir, { recursive: true, force: true }))
    const file = join(dir, 'download'), to = join(dir, 'report.txt')
    const bytes = Buffer.from([0, 1, 2, 3, 255])
    writeFileSync(file, bytes)
    writeFileSync(to, 'another program')
    const noLinks = async () => { throw Object.assign(new Error('No hard links'), { code }) }
    const saved = await moveDownload(file, to, false, () => false, noLinks)
    assert.equal(saved, 'report (1).txt')
    assert.deepEqual(readFileSync(join(dir, saved)), bytes)
    assert.equal(readFileSync(to, 'utf8'), 'another program')
    assert.deepEqual(readdirSync(dir).sort(), ['download', 'report (1).txt', 'report.txt'])
  })
}
