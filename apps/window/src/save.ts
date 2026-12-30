import { randomUUID } from 'node:crypto'
import { lstatSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'

export function read(file: string, bytes?: number) {
  try {
    const info = lstatSync(file)
    if (info.isFile() && info.nlink === 1 && (bytes === undefined || info.size === bytes)) return readFileSync(file)
  } catch { /* First start, or the file has gone. */ }
}

// Preferences only need to know whether the last complete file was replaced.
export function replace(file: string, content: string | Uint8Array, flush = false) {
  try { replaceOrThrow(file, content, flush); return true }
  catch { return false }
}

export function replaceOrThrow(file: string, content: string | Uint8Array, flush: boolean) {
  const next = file + '.' + randomUUID()
  try {
    writeFileSync(next, content, { mode: 0o600, flag: 'wx', flush })
    renameSync(next, file)
  } catch (error) {
    try { rmSync(next, { force: true }) } catch { /* The folder is not writable. */ }
    throw error
  }
}
