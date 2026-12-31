import { randomUUID } from 'node:crypto'
import { readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { rename } from 'node:fs/promises'
import { setTimeout as wait } from 'node:timers/promises'

const pause = new Int32Array(new SharedArrayBuffer(4))
const patience = 2000, interval = 20

// Windows neither opens nor replaces a file that another program holds. A virus scanner or a backup has each new file open
// for a moment, so this tries again for up to 2 seconds, like crates/computer/src/files.rs.
function retry(error: unknown, end: number) {
  return process.platform === 'win32' && performance.now() < end &&
    ['EPERM', 'EACCES', 'EBUSY'].includes((error as NodeJS.ErrnoException).code ?? '')
}

function patient<T>(work: () => T) {
  for (const end = performance.now() + patience;;) {
    try { return work() } catch (error) {
      if (!retry(error, end)) throw error
      Atomics.wait(pause, 0, 0, interval)
    }
  }
}

export async function renameWhenFree(from: string, to: string, signal: AbortSignal) {
  for (const end = performance.now() + patience;;) {
    try { return await rename(from, to) } catch (error) {
      if (!retry(error, end)) throw error
      await wait(interval, undefined, { signal })
    }
  }
}

export function read(file: string, bytes?: number) {
  try {
    const info = statSync(file)
    if (info.isFile() && (bytes === undefined || info.size === bytes)) return patient(() => readFileSync(file))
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
    patient(() => renameSync(next, file))
    return true
  } catch (error) {
    try { rmSync(next, { force: true }) } catch { /* The folder is not writable. */ }
    throw error
  }
}
