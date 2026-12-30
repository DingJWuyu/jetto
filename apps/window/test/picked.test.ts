import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { picked } from '../src/picked.ts'

test('choosing starts where something was chosen last, also after a new start', t => {
  const data = mkdtempSync(join(tmpdir(), 'jetto-picked-'))
  t.after(() => rmSync(data, { recursive: true, force: true }))
  const code = join(data, 'code'), pictures = join(data, 'pictures')
  const first = picked(data)
  assert.equal(first.from('folder'), undefined)
  first.keep('folder', join(code, 'garden'))
  first.keep('files', join(pictures, 'lake.png'))
  for (const last of [first, picked(data)]) assert.deepEqual([last.from('folder'), last.from('files')], [code, pictures])
  for (const broken of ['', 'null', '{"folder":3,"files":"lake"}']) {
    writeFileSync(join(data, 'picked.json'), broken)
    assert.deepEqual([picked(data).from('folder'), picked(data).from('files')], [undefined, undefined])
  }
})
