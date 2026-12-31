import { randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { basename, dirname, join, parse } from 'node:path'
import { copyFile, link, rename, unlink } from '../disk.ts'

export async function moveDownload(file: string, to: string, replace: boolean, cancelled: () => boolean, hardLink = link) {
  // Some disks have no hard links. Both operations fail if the name has been taken.
  async function add(from: string, path: string) {
    try { await hardLink(from, path) }
    catch (error) {
      const { code } = error as NodeJS.ErrnoException
      if (code === 'EEXIST' || (from === file && code === 'EXDEV')) throw error
      if (cancelled()) return
      await copyFile(from, path, constants.COPYFILE_EXCL)
    }
  }

  // A free name in the dialog can belong to someone else by the time the last byte arrives.
  async function put(from: string) {
    if (replace) { await rename(from, to); return basename(to) }
    const { dir, name, ext } = parse(to)
    for (let n = 0; !cancelled(); n++) {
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
    if (cancelled() || (error as NodeJS.ErrnoException).code !== 'EXDEV') throw error
    // Copying across disks can stop halfway. Publish only the complete copy.
    const half = join(dirname(to), '.jetto-' + randomUUID() + '.part')
    await copyFile(file, half, constants.COPYFILE_EXCL)
    try { if (!cancelled()) return await put(half) }
    finally { await unlink(half).catch(() => {}) }
  }
}
