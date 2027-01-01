import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { checkMac, discard, exchange, prepare, putInPlace, tidyOld } from '../src/swap.ts'

const unix = { skip: process.platform === 'win32' }

test('a Mac needs the right app and meets its minimum version down to the patch', () => {
  const id = 'dev.jetto.desktop'
  assert.throws(() => checkMac('another', '13', '14'), /incomplete/)
  assert.throws(() => checkMac(id, '13.3.1', '13.3'), /mac/)
  assert.throws(() => checkMac(id, '13.10', '13.9.9'), /mac/)
  checkMac(id, '13.3.0', '13.3')
  checkMac(id, '13.10.1', '14')
})

function trial(t: TestContext) {
  const home = mkdtempSync(join(tmpdir(), 'jetto-swap-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const target = join(home, 'My Jetto'), file = join(home, 'download')
  const write = (path: string, text: string) => {
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, text, { mode: 0o755 })
  }
  const signed = () => ({
    file: 'download', news: [], what: 'jetto linux-x64', version: '1.2.3', size: statSync(file).size,
    sha256: createHash('sha256').update(readFileSync(file)).digest('hex'),
  })
  return { home, target, file, write, signed }
}

function folder(t: TestContext) {
  const { home, target, file, write, signed } = trial(t)
  const copy = { kind: 'folder', target } as const, src = join(home, 'Jetto')
  write(join(target, 'jetto'), 'old')
  write(join(target, 'jetto.png'), 'old')
  write(join(src, 'jetto'), '#!/bin/sh\n[ "$1" = --version ] && echo 1.2.3\n')
  for (const mark of ['app/jetto', 'app/jetto-engine', 'app/resources/app.asar', 'LICENSE.txt', 'third-party.txt']) {
    write(join(target, mark), 'old')
    write(join(src, mark), 'new')
  }
  const pack = () => execFileSync('tar', ['-cJf', file, '-C', home, 'Jetto'])
  pack()
  return { home, src, target, file, pack, write, signed, stage: () => prepare(copy, file, signed()) }
}

test('the archive is checked beside the installation, and a system exchange moves both trees', unix, t => {
  const { target, stage } = folder(t)
  const staged = stage()
  assert.equal(dirname(staged.scratch), dirname(target))
  assert.match(staged.scratch, /\.My Jetto\.jetto-new-\w{6}$/)
  assert.equal(readFileSync(join(target, 'jetto.png'), 'utf8'), 'old')
  let swapped = false
  putInPlace(staged, (a, b) => swapped = exchange(a, b))
  if ((process.platform === 'darwin' || process.arch === 'x64') && existsSync('/usr/bin/perl')) assert.ok(swapped)
  assert.equal(readFileSync(join(target, 'app/jetto-engine'), 'utf8'), 'new')
  assert.ok(!existsSync(join(target, 'jetto.png')))
  assert.ok(existsSync(join(swapped ? staged.next : join(staged.scratch, 'old'), 'jetto.png')))
  discard(staged)
  assert.ok(!existsSync(staged.scratch))
})

test('either rename can fail. The original folder returns and a later try works', unix, t => {
  const { target, stage } = folder(t)
  const staged = stage()
  for (const failure of [1, 2]) {
    let n = 0
    assert.throws(() => putInPlace(staged, () => false, (a, b) => {
      if (++n === failure) throw new Error('busy')
      renameSync(a, b)
    }), /busy/)
    assert.equal(readFileSync(join(target, 'jetto.png'), 'utf8'), 'old')
    assert.ok(existsSync(join(staged.next, 'jetto')))
    assert.ok(!existsSync(join(staged.scratch, 'old')))
  }
  putInPlace(staged, () => false)
  assert.ok(existsSync(join(target, 'app/jetto-engine')))
  discard(staged)
})

test('what took the place of the copy meanwhile stays: files of the user, or a newer version', unix, t => {
  const { home, target, write, stage } = folder(t)
  const first = stage(), second = stage()
  putInPlace(second)
  discard(second)
  write(join(target, 'jetto.png'), 'newer')
  assert.throws(() => putInPlace(first), /replaced/)
  assert.equal(readFileSync(join(target, 'jetto.png'), 'utf8'), 'newer')
  discard(first)
  const third = stage()
  renameSync(target, join(home, 'moved'))
  assert.throws(() => putInPlace(third), /replaced/)
  write(join(target, 'notes'), 'mine')
  assert.throws(() => putInPlace(third), /replaced/)
  discard(third)
  assert.equal(readFileSync(join(target, 'notes'), 'utf8'), 'mine')
  assert.ok(existsSync(join(home, 'moved/jetto.png')))
})

test('an AppImage that another update has replaced stays', unix, t => {
  const { target, file, write, signed } = trial(t)
  const copy = { kind: 'appimage', target } as const
  write(target, 'old')
  write(file, '#!/bin/sh\necho 1.2.3\n')
  const first = prepare(copy, file, signed()), second = prepare(copy, file, signed())
  putInPlace(second)
  writeFileSync(target, 'newer')
  assert.throws(() => putInPlace(first), /replaced/)
  assert.equal(readFileSync(target, 'utf8'), 'newer')
})

test('a data folder inside a bundle or archive stays where it is', unix, t => {
  const { target, signed, write } = folder(t)
  const saved = join(target, 'data/update/download')
  write(saved, 'keep')
  for (const kind of ['folder', 'bundle'] as const) {
    assert.throws(() => prepare({ kind, target }, saved, signed()), /data/)
  }
  assert.equal(readFileSync(saved, 'utf8'), 'keep')
})

test('a partial archive does not take the user’s licence with it', unix, t => {
  const { home, target, stage, write } = folder(t)
  const licence = join(target, 'LICENSE.txt'), notice = join(target, 'third-party.txt')
  write(licence, 'mine')
  rmSync(notice)
  assert.throws(stage, /foreign/)
  assert.ok(!readdirSync(home).some(name => name.includes('.jetto-new-')))
  write(notice, 'old')
  const staged = stage()
  rmSync(notice)
  symlinkSync(licence, notice)
  assert.throws(() => putInPlace(staged), /foreign/)
  discard(staged)
  assert.equal(readFileSync(licence, 'utf8'), 'mine')
})

test('a shared installation folder stays in place, even if a file arrives after preparation', unix, t => {
  const { home, target, write, stage } = folder(t)
  const notes = join(target, 'notes.txt')
  write(notes, 'mine')
  assert.throws(stage, /foreign/)
  assert.deepEqual(readdirSync(home).filter(name => name.includes('.jetto-new-')), [])
  assert.equal(readFileSync(notes, 'utf8'), 'mine')
  rmSync(notes)
  const staged = stage()
  write(notes, 'added while waiting')
  assert.throws(() => putInPlace(staged), /foreign/)
  discard(staged)
  assert.equal(readFileSync(notes, 'utf8'), 'added while waiting')
  assert.equal(readFileSync(join(target, 'jetto.png'), 'utf8'), 'old')
})

test('a regular .directory keeps Dolphin’s latest settings across the exchange', unix, t => {
  const { target, stage } = folder(t)
  const view = join(target, '.directory'), latest = Buffer.from([0, 255, 10, 13])
  writeFileSync(view, '[Desktop Entry]\nIcon=folder\n')
  const staged = stage()
  writeFileSync(view, latest)
  putInPlace(staged)
  discard(staged)
  assert.deepEqual(readFileSync(view), latest)
  assert.equal(readFileSync(join(target, 'app/jetto-engine'), 'utf8'), 'new')
})

test('a directory or link called .directory still prevents an update', unix, t => {
  const { target, stage } = folder(t)
  const view = join(target, '.directory')
  mkdirSync(view)
  assert.throws(stage, /foreign/)
  rmSync(view, { recursive: true })
  const staged = stage()
  symlinkSync('LICENSE.txt', view)
  assert.throws(() => putInPlace(staged), /foreign/)
  discard(staged)
  assert.equal(readFileSync(view, 'utf8'), 'old')
})

test('a later archive may add a top-level file of its own', unix, t => {
  const { target, src, write, pack, stage } = folder(t)
  write(join(src, 'new-file'), 'from the new version')
  pack()
  const staged = stage()
  putInPlace(staged)
  discard(staged)
  assert.equal(readFileSync(join(target, 'new-file'), 'utf8'), 'from the new version')
})

test('when even the rollback fails the previous copy stays on disk', unix, t => {
  const { stage } = folder(t), staged = stage()
  let n = 0
  assert.throws(() => putInPlace(staged, () => false, (a, b) => {
    if (++n > 1) throw new Error('lost disk')
    renameSync(a, b)
  }), /lost disk/)
  discard(staged)
  assert.equal(readFileSync(join(staged.scratch, 'old/jetto.png'), 'utf8'), 'old')
})

test('a new occupant of the old name cannot make cleanup erase the backup', unix, async t => {
  const { stage, target, write } = folder(t), staged = stage()
  assert.throws(() => putInPlace(staged, () => false, (a, b) => {
    if (a === staged.next) write(join(target, 'other'), 'occupied')
    renameSync(a, b)
  }), /ENOTEMPTY|EEXIST/)
  assert.equal(discard(staged), 'recovery')
  const saved = join(staged.scratch, 'old/jetto.png')
  assert.equal(readFileSync(saved, 'utf8'), 'old')
  write(join(staged.scratch, 'owner'), '2147483647')
  await tidyOld(target, Date.now() + 610_000)
  assert.equal(readFileSync(saved, 'utf8'), 'old')
  assert.equal(readFileSync(join(target, 'other'), 'utf8'), 'occupied')
})

test('a damaged archive, a missing or linked mark and a wrong or absent answer all leave nothing behind', unix, t => {
  const { home, target, file, stage, src, write, pack } = folder(t)
  const refused = (why: RegExp) => {
    assert.throws(stage, why)
    assert.equal(readFileSync(join(target, 'jetto.png'), 'utf8'), 'old')
    assert.ok(!readdirSync(home).some(name => name.includes('.jetto-new-')))
  }
  write(file, 'not an archive')
  refused(/archive/)
  const mark = join(src, 'app/resources/app.asar')
  rmSync(mark)
  pack()
  refused(/incomplete/)
  symlinkSync('../../LICENSE.txt', mark)
  pack()
  refused(/incomplete/)
  rmSync(mark)
  write(mark, 'new')
  for (const reply of ['exit 1', 'echo 1.2.30', 'echo 1.2.3; echo more', 'exit 0']) {
    write(join(src, 'jetto'), '#!/bin/sh\n' + reply + '\n')
    pack()
    refused(/start/)
  }
})

test('an AppImage keeps its mode, must match the signed bytes and needs only one rename', unix, t => {
  const { target, file, write, signed } = trial(t)
  const copy = { kind: 'appimage', target } as const
  write(target, 'old')
  chmodSync(target, 0o750)
  write(file, '#!/bin/sh\necho 1.2.3\n')
  assert.throws(() => prepare(copy, file, { ...signed(), sha256: 'a'.repeat(64) }), /changed/)
  const staged = prepare(copy, file, signed())
  assert.equal(statSync(staged.next).mode & 0o777, 0o750)
  assert.throws(() => putInPlace(staged, undefined, () => { throw new Error('busy') }), /busy/)
  assert.equal(readFileSync(target, 'utf8'), 'old')
  putInPlace(staged, () => assert.fail('a file is replaced in one rename'))
  assert.deepEqual(readFileSync(target), readFileSync(file))
  discard(staged)
})

test('cleanup skips another running helper, a neighbour, a link and a recent attempt', unix, async t => {
  const { home, target, stage, write } = folder(t)
  const { scratch } = stage()
  const neighbour = join(home, '.My Jetto.jetto-new-others')
  write(join(neighbour, 'notes'), 'keep')
  write(join(home, 'another.pid'), '2147483647')
  symlinkSync(join(home, 'another.pid'), join(neighbour, 'owner'))
  symlinkSync(neighbour, join(home, '.My Jetto.jetto-new-linked'))
  const past = new Date(Date.now() - 610_000)
  utimesSync(neighbour, past, past)
  utimesSync(scratch, past, past)
  await tidyOld(target)
  assert.ok(existsSync(scratch))
  write(join(scratch, 'owner'), '2147483647')
  utimesSync(scratch, new Date(), new Date())
  await tidyOld(target)
  assert.ok(existsSync(scratch))
  await tidyOld(target, Date.now() + 610_000)
  assert.ok(!existsSync(scratch))
  assert.equal(readFileSync(join(neighbour, 'notes'), 'utf8'), 'keep')
  assert.ok(existsSync(join(home, '.My Jetto.jetto-new-linked')))
})
