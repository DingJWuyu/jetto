import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { open } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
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
    const saved = await moveDownload(file, to, false, new AbortController().signal, noLinks)
    assert.equal(saved, 'report (1).txt')
    assert.deepEqual(readFileSync(join(dir, saved)), bytes)
    assert.equal(readFileSync(to, 'utf8'), 'another program')
    assert.deepEqual(readdirSync(dir).sort(), ['download', 'report (1).txt', 'report.txt'])
  })
}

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
  const writing: typeof moveDownload = (file, to, replace, signal) =>
    moveDownload(file, to, replace, signal, across, async (from, half) => {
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
