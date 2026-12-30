import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { onlyName, put, sameName } from '../src/save-file.ts'

test('a new file gets just a name, without a path, control characters or a stream', () => {
  for (const [given, name] of [
    ['Fix the login.md', 'Fix the login.md'], ['..\\..\\Startup\\x.md', 'x.md'], ['C:/a/b.md', 'b.md'],
    ['a:b\n"c".md', 'abc.md'], ['..', 'Chat.md'], ['', 'Chat.md'], ['  .x?.md. ', 'x.md'], ['花'.repeat(125), '花'.repeat(120)],
  ]) assert.equal(onlyName(given), name)
})

test('a file is saved under the name it has', () => {
  const long = 'a'.repeat(140) + '.json'
  for (const [given, unix, windows] of [
    ['src/.editorconfig', '.editorconfig', '.editorconfig'], [long, long, long], ['..', 'Chat.md', 'Chat.md'], ['', 'Chat.md', 'Chat.md'],
    ['a/What now?.md', 'What now?.md', 'What now.md'], ['road\\map.csv', 'road\\map.csv', 'map.csv'], ['.git', '.git', 'git'],
  ]) assert.deepEqual([sameName(given, false), sameName(given, true)], [unix, windows])
})

test('a picture or a chat is saved whole or not at all', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'jetto-save-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const path = join(dir, 'picture.png'), folder = join(dir, 'folder.png')
  await put(path, 'one')
  await put(path, Buffer.from('two'))
  assert.equal(readFileSync(path, 'utf8'), 'two')
  // In a shared folder others can read it, as far as the user lets them.
  if (process.platform !== 'win32') assert.equal(statSync(path).mode & 0o777, 0o666 & ~process.umask())
  mkdirSync(folder)
  writeFileSync(join(folder, 'old'), 'kept')
  await assert.rejects(put(folder, Buffer.from('three')))
  assert.equal(readFileSync(join(folder, 'old'), 'utf8'), 'kept')
  assert.deepEqual(readdirSync(dir).sort(), ['folder.png', 'picture.png'])
  await assert.rejects(put(join(dir, 'gone', 'x'), 'four'))
  assert.deepEqual(readdirSync(dir).sort(), ['folder.png', 'picture.png'])
})
