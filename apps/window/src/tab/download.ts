import { app, type DownloadItem } from 'electron'
import { randomUUID } from 'node:crypto'
import { constants, lstatSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { copyFile, rename, rm, unlink } from '../disk.ts'

let folder: string | undefined
const active = new Set<() => void>()

// The profile lock is held for the life of the program. A file left here at the first visit came from a previous run.
export function prepareDownloads(data: string) {
  if (folder) return
  const root = join(data, 'browser'), part = join(root, 'part')
  try {
    mkdirSync(root, { recursive: true, mode: 0o700 })
    if (!lstatSync(root).isDirectory()) return
    rmSync(part, { recursive: true, force: true })
    mkdirSync(part, { mode: 0o700 })
  } catch { return }
  folder = part
  app.once('quit', () => {
    for (const stop of active) stop()
    try { rmSync(part, { recursive: true, force: true }) } catch { /* The first visit will try again. */ }
  })
}

// Chromium can finish a small file before pause takes effect. The answer and the bytes can arrive in either order.
export function download(data: string, item: DownloadItem, end: (ok?: boolean) => void) {
  if (!folder || folder !== join(data, 'browser', 'part')) return
  let directory: string
  try { directory = mkdtempSync(join(folder, 'item-')) }
  catch { return }
  const file = join(directory, 'download')
  let chosen: string | undefined, complete = false, finished = false
  function finish(ok?: boolean) {
    if (finished) return
    finished = true
    active.delete(cancel)
    if (!complete) item.cancel()
    void rm(directory, { force: true, recursive: true, maxRetries: 5 }).catch(() => {})
    end(ok)
  }
  function cancel() { finish() }

  async function move(to: string) {
    try { await rename(file, to) }
    catch (error) {
      if (finished || (error as NodeJS.ErrnoException).code !== 'EXDEV') throw error
      // Copying across disks can stop halfway. Replace the chosen file only when the copy is whole.
      const half = join(dirname(to), '.jetto-' + randomUUID() + '.part')
      await copyFile(file, half, constants.COPYFILE_EXCL)
      try { if (!finished) await rename(half, to) }
      finally { await unlink(half).catch(() => {}) }
    }
  }
  function save(to: string) {
    if (finished) return
    chosen = to
    if (complete) void move(to).then(() => finish(true), () => finish(false))
    else item.resume()
  }

  item.setSavePath(file)
  item.pause()
  active.add(cancel)
  item.on('updated', (_event, state) => {
    if (state === 'interrupted') finish(false)
  })
  item.once('done', (_event, state) => {
    complete = true
    if (state !== 'completed') finish(false)
    else if (chosen) save(chosen)
  })
  return { save, cancel }
}
