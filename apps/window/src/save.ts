import { randomUUID } from 'node:crypto'
import { lstatSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'

export function read(file: string, bytes?: number) {
  try {
    const info = lstatSync(file)
    if (info.isFile() && info.nlink === 1 && (bytes === undefined || info.size === bytes)) return readFileSync(file)
  } catch { /* First start, or the file has gone. */ }
}

// These are preferences. If the disk is full, keep the last complete file.
export function replace(file: string, content: string | Uint8Array) {
  const next = file + '.' + randomUUID()
  try {
    writeFileSync(next, content, { mode: 0o600, flag: 'wx' })
    renameSync(next, file)
  } catch {
    try { rmSync(next, { force: true }) } catch { /* The folder is not writable. */ }
  }
}
