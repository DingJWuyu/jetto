import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { setImmediate as turn } from 'node:timers/promises'
import type { DownloadItem } from 'electron'
import { download, prepareDownloads, quitDownloads } from '../src/tab/download.ts'

test('Quit gives a disk that stopped answering at most two seconds', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'jetto-download-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  prepareDownloads(dir)
  const item = Object.assign(new EventEmitter(), { pause() {}, resume() {}, setSavePath() {} })
  const saving = download(dir, item as unknown as DownloadItem, () => {}, () => new Promise(() => {}))
  await saving!.save(join(dir, 'report.txt'))
  item.emit('done', {}, 'completed')

  t.mock.timers.enable({ apis: ['setTimeout'] })
  let left = false
  const quit = quitDownloads().then(() => { left = true })
  t.mock.timers.tick(1999)
  await turn()
  assert.equal(left, false)
  const part = join(dir, 'browser', 'part')
  assert.ok(existsSync(part))
  t.mock.timers.tick(1)
  await turn()
  assert.equal(left, true, 'Quit can leave without an answer from the disk')
  await quit
  assert.ok(!existsSync(part))
})
