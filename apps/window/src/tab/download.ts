import { app, type DownloadItem } from 'electron'
import { randomUUID } from 'node:crypto'
import { constants, lstatSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { basename, dirname, join, parse } from 'node:path'
import { copyFile, link, lstat, rename, rm, unlink } from '../disk.ts'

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

// Some disks have no hard links. Both operations fail if the name has been taken.
async function add(from: string, path: string) {
  try { await link(from, path) }
  catch (error) {
    if (!['EPERM', 'ENOTSUP', 'ENOSYS'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error
    await copyFile(from, path, constants.COPYFILE_EXCL)
  }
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

  // A free name in the dialog can belong to someone else by the time the last byte arrives.
  async function put(from: string, to: string) {
    if (replace) { await rename(from, to); return basename(to) }
    const { dir, name, ext } = parse(to)
    for (let n = 0; !finished; n++) {
      const path = n ? join(dir, name + ' (' + n + ')' + ext) : to
      try {
        await add(from, path)
        return basename(path)
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
      }
    }
  }
  async function move(to: string) {
    try { return await put(file, to) }
    catch (error) {
      if (finished || (error as NodeJS.ErrnoException).code !== 'EXDEV') throw error
      // Copying across disks can stop halfway. Publish only the complete copy.
      const half = join(dirname(to), '.jetto-' + randomUUID() + '.part')
      await copyFile(file, half, constants.COPYFILE_EXCL)
      try { if (!finished) return await put(half, to) }
      finally { await unlink(half).catch(() => {}) }
    }
  }
  function deliver(to: string) { void move(to).then(finish, () => finish(false)) }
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
