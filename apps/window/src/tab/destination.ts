import { randomUUID } from 'node:crypto'
import { basename, dirname, join, parse } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { createReadStream, link, open, rename, unlink } from '../disk.ts'

// A large copy can take minutes. Quit must be able to stop it and close both handles before removing the file.
async function copyNew(from: string, path: string, signal: AbortSignal) {
  const output = await open(path, 'wx')
  try {
    await pipeline(createReadStream(from), output.createWriteStream(), { signal })
  } catch (error) {
    await output.close()
    await unlink(path).catch(() => {})
    throw error
  }
}

export async function moveDownload(file: string, to: string, replace: boolean, signal: AbortSignal,
    hardLink = link, copy = copyNew) {
  // Some disks have no hard links. Both operations fail if the name has been taken.
  async function add(from: string, path: string) {
    try { await hardLink(from, path) }
    catch (error) {
      const { code } = error as NodeJS.ErrnoException
      if (code === 'EEXIST' || (from === file && code === 'EXDEV')) throw error
      if (signal.aborted) return
      await copy(from, path, signal)
    }
  }

  // A free name in the dialog can belong to someone else by the time the last byte arrives.
  async function put(from: string) {
    if (replace) { await rename(from, to); return basename(to) }
    const { dir, name, ext } = parse(to)
    for (let n = 0; !signal.aborted; n++) {
      const path = n ? join(dir, name + ' (' + n + ')' + ext) : to
      try {
        await add(from, path)
        return basename(path)
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
      }
    }
  }
  try { return await put(file) }
  catch (error) {
    if (signal.aborted || (error as NodeJS.ErrnoException).code !== 'EXDEV') throw error
    // Copying across disks can stop halfway. Publish only the complete copy.
    const half = join(dirname(to), '.jetto-' + randomUUID() + '.part')
    await copy(file, half, signal)
    try { if (!signal.aborted) return await put(half) }
    finally { await unlink(half).catch(() => {}) }
  }
}
