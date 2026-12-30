import assert from 'node:assert/strict'
import { ChildProcess } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { Backup, backingUp, FolderError, progress, watchFailure } from '../src/backup.ts'
import { findEngine } from '../src/engine.ts'
import { checkFormat } from '../src/format.ts'

function folder(t: TestContext) {
  const path = mkdtempSync(join(tmpdir(), 'jetto-backup-'))
  t.after(() => rmSync(path, { recursive: true, force: true }))
  return path
}

test('silence counts from the end of the backup', () => {
  const backup = new Backup(0)
  backup.next(30_000, true, () => null)
  assert.equal(backup.slow(60_000), false)
  backup.next(60_000, true, () => null)
  backup.next(65_000, false, assert.fail)
  assert.equal(backup.slow(65_000), false)
  assert.equal(backup.slow(80_000), false)
  assert.equal(backup.slow(81_000), true)
  assert.equal(new Backup(0).slow(21_000), true)
})

test('the page hears progress at most twice a second and the end once', () => {
  const backup = new Backup(0)
  assert.equal(backup.next(0, false, assert.fail), undefined)
  assert.deepEqual(backup.next(0, true, () => null), { on: true, done: null })
  assert.equal(backup.next(499, true, assert.fail), undefined)
  assert.deepEqual(backup.next(500, true, () => [3, 8]), { on: true, done: [3, 8] })
  assert.deepEqual(backup.next(510, false, assert.fail), { on: false, done: null })
  assert.equal(backup.next(520, false, assert.fail), undefined)
})

test('the progress note expires after four missed updates and its count never exceeds the total', t => {
  const data = folder(t), file = join(data, 'backing-up.txt')
  assert.equal(backingUp(data), false)
  for (const line of ['0 0', '3', 'x 8', '-1 8', '1  8', '1 2 3']) {
    writeFileSync(file, 'began\n' + line)
    assert.equal(progress(data), null)
  }
  writeFileSync(file, 'began\r\n9 8\r\n')
  assert.deepEqual(progress(data), [8, 8])
  const when = Math.floor(statSync(file).mtimeMs)
  assert.equal(backingUp(data, when - 1), false)
  assert.equal(backingUp(data, when + 19_999), true)
  assert.equal(backingUp(data, when + 20_000), false)
})

test('a failed backup ends the attempts with its reason even if the child already exited', async t => {
  const data = folder(t), file = join(data, 'backup-needed.txt')
  writeFileSync(file, 'From a previous try.')
  utimesSync(file, 1, 1)
  const note = watchFailure(data)
  assert.equal(note(), undefined)
  writeFileSync(file, '  \n')
  assert.equal(note(), undefined)
  let starts = 0
  await assert.rejects(findEngine(data, t.signal, {
    version: '0.2.0', problem: assert.fail,
    begin: () => {
      starts++
      const child = new ChildProcess()
      setImmediate(() => {
        writeFileSync(file, "That backup didn't work.")
        child.emit('close', 1)
      })
      return child
    },
  }), (e: unknown) => e instanceof FolderError && e.message.startsWith("That backup didn't work.") && e.message.endsWith('engine.log'))
  assert.equal(starts, 1)
})

test('a newer marker takes precedence, even a copy left by an interrupted update', t => {
  const data = folder(t), main = join(data, 'format.json'), copy = join(data, 'format-copy.json')
  const check = () => checkFormat(data, '0.2.0')
  check()
  writeFileSync(copy, '{"format":3,"by":"1.2.3"}')
  assert.throws(check, /Jetto 1\.2\.3, and this is the older version 0\.2\.0/)
  writeFileSync(main, '{"format":1}')
  assert.throws(check, /Nothing was changed/)
  writeFileSync(copy, '{"format":2}')
  writeFileSync(main, '{"format":3}')
  assert.throws(check, /a newer version/)
  assert.equal(readFileSync(main, 'utf8'), '{"format":3}')
})

test('a torn marker is left to the engine unless the copy conflicts with the data', t => {
  const data = folder(t), main = join(data, 'format.json'), copy = join(data, 'format-copy.json')
  const check = () => checkFormat(data, '0.2.0')
  writeFileSync(main, '{}')
  check()
  writeFileSync(join(data, 'list.jsonl'), '{"task":{"extra":{"kept":[{"queue":[{"schedule":true}]}]}}}')
  assert.throws(check, FolderError)
  writeFileSync(main, '{')
  check()
  writeFileSync(copy, '{"format":1}')
  assert.throws(check, FolderError)
  writeFileSync(join(data, 'list.jsonl'), '{"task":{"scheduled":[')
  assert.throws(check, FolderError)
  writeFileSync(join(data, 'list.jsonl'), '{"task":{"scheduled":[]}}')
  check()
  writeFileSync(copy, 'cut off')
  assert.throws(check, FolderError)
  rmSync(main)
  assert.throws(check, FolderError)
  writeFileSync(copy, '{"format":2}')
  check()
})

test('a byte that is not UTF-8 breaks a marker and a line, as it does for the engine', t => {
  const data = folder(t), main = join(data, 'format.json'), copy = join(data, 'format-copy.json'), list = join(data, 'list.jsonl')
  const check = () => checkFormat(data, '0.2.0')
  const bad = (text: string) => Buffer.from(text.replace('?', '\xff'), 'latin1')
  writeFileSync(main, bad('{"format":3,"by":"?"}'))
  writeFileSync(list, bad('{}\n{"task":{"task":{"title":"?","send":null}}}\n'))
  check()
  writeFileSync(copy, '{"format":1}')
  assert.throws(check, FolderError)
  writeFileSync(list, '{}\n{"task":{"task":{"title":"\ufffd","send":null}}}\n')
  check()
  writeFileSync(main, '\ufeff{"format":3}')
  check()
  writeFileSync(copy, bad('{"format":2,"by":"?"}'))
  assert.throws(check, FolderError)
})

test('a list that cannot be read is damage only when the marker is broken', t => {
  const data = folder(t), main = join(data, 'format.json'), copy = join(data, 'format-copy.json')
  const check = () => checkFormat(data, '0.2.0')
  mkdirSync(join(data, 'list.jsonl'))
  writeFileSync(copy, '{"format":2}')
  writeFileSync(main, '{"format":2}')
  check()
  writeFileSync(main, '{')
  assert.throws(check, FolderError)
  rmSync(copy)
  assert.throws(check, FolderError)
  rmSync(main)
  mkdirSync(main)
  assert.throws(check, /^Error: Jetto couldn't read the version of your saved chats\. EISDIR/)
})
