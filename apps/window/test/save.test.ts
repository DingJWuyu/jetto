import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { linkSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type TestContext, test } from 'node:test'
import { read, replace } from '../src/save.ts'

function place(t: TestContext) {
  const folder = mkdtempSync(join(tmpdir(), 'jetto-save-'))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  return { folder, file: join(folder, 'window.json') }
}

test('a preference is replaced while another program has it open for a moment', async t => {
  const { folder, file } = place(t)
  writeFileSync(file, 'old')
  const other = spawn(process.execPath, ['-e',
    'require("fs").openSync(process.argv[1]); console.log("open"); setTimeout(() => {}, 400)', file], { windowsHide: true })
  await once(other.stdout, 'data')
  assert.equal(replace(file, 'new'), true)
  assert.equal(read(file)?.toString(), 'new')
  assert.deepEqual(readdirSync(folder), ['window.json'])
  if (other.exitCode === null) await once(other, 'exit')
})

test('a preference is read when a backup linked it, and from the place where a link leads', { skip: process.platform === 'win32' }, t => {
  const { folder, file } = place(t)
  assert.equal(read(file), undefined)
  assert.equal(read(folder), undefined)
  writeFileSync(file, 'kept')
  linkSync(file, join(folder, 'backup'))
  symlinkSync(file, join(folder, 'link'))
  assert.equal(read(file)?.toString(), 'kept')
  assert.equal(read(join(folder, 'link'))?.toString(), 'kept')
  assert.equal(read(file, 5), undefined)
})
