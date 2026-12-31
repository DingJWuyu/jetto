import { app, type DownloadItem } from 'electron'
import { lstatSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { lstat, rm } from '../disk.ts'
import { moveDownload } from './destination.ts'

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
export function download(data: string, item: DownloadItem, end: (saved?: string | false) => void) {
  if (!folder || folder !== join(data, 'browser', 'part')) return
  let directory: string
  try { directory = mkdtempSync(join(folder, 'item-')) }
  catch { return }
  const file = join(directory, 'download')
  let chosen: string | undefined, replace = false, complete = false, finished = false
  function finish(saved?: string | false) {
    if (finished) return
    finished = true
    active.delete(cancel)
    if (!complete) item.cancel()
    void rm(directory, { force: true, recursive: true, maxRetries: 5 }).catch(() => {})
    end(saved)
  }
  function cancel() { finish() }

  function deliver(to: string) {
    void moveDownload(file, to, replace, () => finished).then(finish, () => finish(false))
  }
  async function save(to: string) {
    try { await lstat(to); replace = true }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') return finish(false)
    }
    if (finished) return
    chosen = to
    if (complete) deliver(to)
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
    else if (chosen) deliver(chosen)
  })
  return { save, cancel }
}
