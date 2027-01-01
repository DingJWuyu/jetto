import type { DownloadItem } from 'electron'
import { lstatSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import timers from 'node:timers/promises'
import { lstat, rm } from '../disk.ts'
import { moveDownload, type Older } from './destination.ts'

// The first visit creates the folder. Quit takes it over and leaves it closed to new downloads.
let folder: string | null | undefined
const active = new Set<() => Promise<void> | undefined>()

// The profile lock is held for the life of the program. A file left here at the first visit came from a previous run.
export function prepareDownloads(data: string) {
  if (folder !== undefined) return
  const root = join(data, 'browser'), part = join(root, 'part')
  try {
    mkdirSync(root, { recursive: true, mode: 0o700 })
    if (!lstatSync(root).isDirectory()) return
    rmSync(part, { recursive: true, force: true })
    mkdirSync(part, { mode: 0o700 })
  } catch { return }
  folder = part
}

export async function quitDownloads() {
  const part = folder
  folder = null
  if (!part) return
  // Chromium stops immediately. A local copy can still hold the temporary file open on Windows.
  const copies = [...active].map(stop => stop())
  if (copies.some(Boolean)) {
    // A network drive can stop answering even after cancellation.
    await Promise.race([Promise.allSettled(copies), timers.setTimeout(2000, undefined, { ref: false })])
  }
  try { rmSync(part, { recursive: true, force: true }) } catch { /* The first visit will try again. */ }
}

// Chromium can finish a small file before pause takes effect. The answer and the bytes can arrive in either order.
export function download(data: string, item: DownloadItem, end: (saved?: string | false) => void, move = moveDownload) {
  if (!folder || folder !== join(data, 'browser', 'part')) return
  let directory: string
  try { directory = mkdtempSync(join(folder, 'item-')) }
  catch { return }
  const file = join(directory, 'download')
  let chosen: string | undefined, older: Older | undefined, complete = false, finished = false
  const copy = new AbortController()
  let moving: Promise<void> | undefined
  function clean() {
    active.delete(cancel)
    if (folder) void rm(directory, { force: true, recursive: true, maxRetries: 5 }).catch(() => {})
  }
  function finish(saved?: string | false) {
    if (finished) return
    finished = true
    if (!complete) item.cancel()
    if (!moving) clean()
    end(saved)
  }
  function cancel() { copy.abort(); finish(); return moving }

  function deliver(to: string) {
    moving = move(file, to, older, copy.signal).then(finish, () => finish(false)).finally(clean)
  }
  async function save(to: string) {
    try { older = await lstat(to) }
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
    if (finished) return
    if (state !== 'completed') finish(false)
    else if (chosen) deliver(chosen)
  })
  return { save, cancel }
}
