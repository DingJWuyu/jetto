import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { constants, lstatSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync, type Stats } from 'node:fs'
import { copyFile, open } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { test } from 'node:test'
import { setImmediate as turn } from 'node:timers/promises'
import type { DownloadItem } from 'electron'
import { download, prepareDownloads, quitDownloads } from '../src/tab/download.ts'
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
    const copies: string[] = []
    const saved = await moveDownload(file, to, undefined, new AbortController().signal, noLinks, async (from, path) => {
      await copyFile(from, path, constants.COPYFILE_EXCL)
      copies.push(basename(path))
    })
    assert.equal(copies.length, code === 'EXDEV' ? 1 : 0, 'only a transfer across disks needs a copy')
    if (copies.length) assert.match(copies[0], /^\.jetto-.*\.part$/)
    assert.equal(saved, 'report (1).txt')
    assert.deepEqual(readFileSync(join(dir, saved)), bytes)
    assert.equal(readFileSync(to, 'utf8'), 'another program')
    const left = ['report (1).txt', 'report.txt']
    if (code === 'EXDEV') left.unshift('download')
    assert.deepEqual(readdirSync(dir).sort(), left)
  })
}

test('a failed rename releases the name that the download reserved', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'jetto-download-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const to = join(dir, 'report.txt')
  writeFileSync(to, 'another program')
  const noLinks = async () => { throw Object.assign(new Error('No hard links'), { code: 'EPERM' }) }
  await assert.rejects(moveDownload(join(dir, 'missing'), to, undefined, new AbortController().signal, noLinks), { code: 'ENOENT' })
  assert.deepEqual(readdirSync(dir), ['report.txt'])
  assert.equal(readFileSync(to, 'utf8'), 'another program')
})

test('Quit cancels the transfer and waits for a copy on another disk to close and disappear', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'jetto-download-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  prepareDownloads(dir)
  const receiving = new EventEmitter(), ready = new EventEmitter()
  let cancelled = false, abandoned = false
  function item(events: EventEmitter) {
    return Object.assign(events, {
      pause() {}, resume() {}, setSavePath(path: string) { writeFileSync(path, 'the report') },
      cancel() { if (events === receiving) cancelled = true },
    }) as unknown as DownloadItem
  }
  const copying = Promise.withResolvers<void>(), release = Promise.withResolvers<void>()
  const across = async () => { throw Object.assign(new Error('Another disk'), { code: 'EXDEV' }) }
  const writing: typeof moveDownload = (file, to, older, signal) =>
    moveDownload(file, to, older, signal, across, async (from, half) => {
      signal.addEventListener('abort', () => { abandoned = true })
      const output = await open(half, 'wx')
      try {
        await output.writeFile(readFileSync(from))
        copying.resolve()
        await release.promise
      } finally { await output.close() }
    })
  const first = download(dir, item(receiving), () => {})
  const second = download(dir, item(ready), () => {}, writing)
  await first!.save(join(dir, 'receiving.txt'))
  await second!.save(join(dir, 'report.txt'))
  ready.emit('done', {}, 'completed')
  await copying.promise
  assert.ok(readdirSync(dir).some(name => /^\.jetto-.*\.part$/.test(name)))
  let left = false
  const quit = quitDownloads().then(() => { left = true })
  await turn()
  try {
    assert.ok(cancelled, 'Quit cancelled the unfinished download')
    assert.ok(abandoned, 'Quit asked the disk copy to stop')
    assert.ok(!left, 'the copy still holds the file open')
  } finally { release.resolve() }
  await quit
  assert.deepEqual(readdirSync(dir), ['browser'])
})

test('a download replaces the older file only while nobody has changed it', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'jetto-download-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const to = join(dir, 'report.txt'), signal = new AbortController().signal
  const arrive = (text: string, older: Stats) => {
    writeFileSync(join(dir, 'download'), text)
    return moveDownload(join(dir, 'download'), to, older, signal)
  }
  writeFileSync(to, 'the old one')
  const older = lstatSync(to)
  assert.equal(await arrive('the first', older), 'report.txt')
  assert.equal(readFileSync(to, 'utf8'), 'the first')
  assert.equal(await arrive('the second', older), 'report (1).txt')
  assert.equal(readFileSync(to, 'utf8'), 'the first')
  rmSync(to)
  assert.equal(await arrive('the third', older), 'report.txt')
  assert.deepEqual(readdirSync(dir).filter(name => name !== 'download'), ['report (1).txt', 'report.txt'])
})
