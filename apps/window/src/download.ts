// Only the signed list fits in memory. A package goes straight to a new file, then is checked from disk.
import { createHash, randomUUID } from 'node:crypto'
import { lstatSync, mkdirSync, readdirSync, unlinkSync } from 'node:fs'
import { open, statfs, unlink, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { type Get, Miss } from './fetch.ts'
import { working } from './locks.ts'
import { longestList, readRelease, type Release } from './release.ts'
import { read, renameWhenFree } from './save.ts'
import { LIST, type Source } from './source.ts'
import { newer } from './version.ts'

export type Ready = { release: Release; file: string }

export function folderAt(path: string) {
  mkdirSync(path, { recursive: true, mode: 0o700 })
  if (!lstatSync(path).isDirectory()) throw new Miss('save')
}

export function tidy(folder: string, keep?: string) {
  try {
    if (!lstatSync(folder).isDirectory()) return
    for (const name of readdirSync(folder)) {
      // Even an unreadable marker may belong to an interrupted setup. Keep its copy until both folders are gone.
      if (name === 'mend.exe' && process.platform === 'win32') {
        const target = dirname(process.execPath)
        if (['.jetto-new', '.jetto-old'].some(dir => lstatSync(join(target, dir), { throwIfNoEntry: false }))) continue
      }
      // Without its lock a helper is invisible, and the next start would open the copy that it is about to replace.
      if (name === 'state.json' || name === working || (keep && (name === keep || name === 'ready.txt'))) continue
      try { unlinkSync(join(folder, name)) } catch { /* It may be in use. */ }
    }
  } catch { /* No downloads here. */ }
}

export async function free(folder: string) {
  try {
    const { bsize, bavail } = await statfs(folder)
    return bsize * bavail
  } catch { return }
}

// The installer may unpack on a different drive. If a drive cannot say, let the write itself decide.
export async function shortOnSpace(download: string, program: string | undefined, size: number, space = free) {
  for (const path of [download, program]) {
    if (!path) continue
    const bytes = await space(path)
    if (bytes !== undefined && bytes < size * 6) return true
  }
  return false
}

export async function whole({ release, file }: Ready) {
  try {
    const entry = lstatSync(file, { bigint: true })
    if (!entry.isFile() || entry.nlink !== 1n || entry.size !== BigInt(release.size)) return false
    const opened = await open(file, 'r')
    try {
      const info = await opened.stat({ bigint: true })
      if (info.dev !== entry.dev || info.ino !== entry.ino || info.size !== entry.size) return false
      const hash = createHash('sha256'), block = Buffer.allocUnsafe(128 * 1024)
      for (;;) {
        const { bytesRead } = await opened.read(block)
        if (!bytesRead) break
        hash.update(block.subarray(0, bytesRead))
      }
      const last = lstatSync(file, { bigint: true })
      return last.dev === info.dev && last.ino === info.ino && last.size === info.size && hash.digest('hex') === release.sha256
    } finally { await opened.close() }
  } catch { return false }
}

export function savedRelease(folder: string, source: Source, mine: string) {
  const path = join(folder, 'ready.txt')
  let list: Buffer | undefined
  try {
    if (!lstatSync(folder).isDirectory()) return
    const entry = lstatSync(path)
    if (entry.isFile() && entry.nlink === 1 && entry.size <= longestList) list = read(path, entry.size)
  } catch { return }
  const release = list && readRelease(list, source.platform, source.keys)
  if (!release || !newer(release.version, mine)) return
  return { release, list: list!, file: join(folder, release.file) }
}

export async function onDisk(folder: string, source: Source, mine: string) {
  const saved = savedRelease(folder, source, mine)
  if (!saved) return
  const ready = { release: saved.release, file: saved.file }
  if (await whole(ready)) return ready
}

export async function newest(source: Source, get: Get, signal: AbortSignal) {
  const buffer = Buffer.allocUnsafe(longestList)
  let size = 0
  await get(source.at + source.platform + LIST, bytes => {
    if (size + bytes.length > longestList) throw new Miss('unsigned')
    size += bytes.copy(buffer, size)
  }, signal)
  const list = buffer.subarray(0, size), release = readRelease(list, source.platform, source.keys)
  if (!release) throw new Miss('unsigned')
  return { release, list }
}

async function saveList(file: string, list: Buffer, signal: AbortSignal) {
  const next = file + '.' + randomUUID()
  try {
    await writeFile(next, list, { mode: 0o600, flag: 'wx', flush: true })
    if (signal.aborted) throw new Miss('broken')
    await renameWhenFree(next, file, signal)
  } catch (error) {
    try { await unlink(next) } catch { /* A later start will tidy up. */ }
    throw error
  }
}

export async function download(folder: string, source: Source, release: Release, list: Buffer,
    get: Get, signal: AbortSignal, progress: (percent: number) => void) {
  const part = join(folder, 'coming.part'), file = join(folder, release.file)
  const hash = createHash('sha256')
  let size = 0, told = 0, moved = false
  const to = await open(part, 'wx', 0o600)
  try {
    try {
      await get(source.at + release.file, async bytes => {
        size += bytes.length
        if (signal.aborted || size > release.size) throw new Miss('broken')
        hash.update(bytes)
        for (let at = 0; at < bytes.length;) {
          const { bytesWritten } = await to.write(bytes, at, bytes.length - at)
          if (!bytesWritten) throw new Miss('save')
          if (signal.aborted) throw new Miss('broken')
          at += bytesWritten
        }
        const percent = Math.floor(size * 100 / Math.max(1, release.size))
        if (percent >= told + 5) progress(told = percent)
      }, signal)
      if (size !== release.size || signal.aborted) throw new Miss('broken')
      if (hash.digest('hex') !== release.sha256) throw new Miss('unsigned')
      await to.sync()
    } finally { await to.close() }
    if (signal.aborted) throw new Miss('broken')
    await renameWhenFree(part, file, signal)
    moved = true
    const ready = { release, file }
    if (!await whole(ready)) throw new Miss('unsigned')
    if (signal.aborted) throw new Miss('broken')
    await saveList(join(folder, 'ready.txt'), list, signal)
    tidy(folder, release.file)
    return ready
  } catch (error) {
    try { await unlink(moved ? file : part) } catch { /* A later start will tidy up. */ }
    if (signal.aborted || (error instanceof Miss && error.kind === 'offline')) throw new Miss('broken')
    throw error
  }
}
