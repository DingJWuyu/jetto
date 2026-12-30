// crates/engine/src/format.rs writes the start time and, on the next line, the two file counts.
import { readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { BackingUp } from '../../../ui/src/backing-up.ts'
import { StartupError } from './data.ts'

export class FolderError extends StartupError {}

export function backingUp(data: string, now = Date.now()) {
  try {
    const age = now - Math.floor(statSync(join(data, 'backing-up.txt')).mtimeMs)
    return age >= 0 && age < 20_000
  } catch { return false }
}

export function progress(data: string): BackingUp['done'] {
  try {
    const line = readFileSync(join(data, 'backing-up.txt'), 'utf8').split('\n', 2)[1]?.trim()
    if (line && /^\d+ \d+$/.test(line)) {
      const [done, of] = line.split(' ').map(Number)
      if (Number.isSafeInteger(done) && Number.isSafeInteger(of) && of > 0) return [Math.min(done, of), of]
    }
  } catch { /* The copy may already have ended. */ }
  return null
}

// A failure left from a previous launch is not a reason to refuse another try.
// Compare with the file before starting. The file system and Date.now() need not round the same way.
export type Failure = () => string | undefined
export function watchFailure(data: string): Failure {
  const file = join(data, 'backup-needed.txt')
  const stamp = () => {
    try {
      const { ino, mtimeNs, ctimeNs } = statSync(file, { bigint: true })
      return `${ino} ${mtimeNs} ${ctimeNs}`
    } catch { return undefined }
  }
  const before = stamp()
  return () => {
    const now = stamp()
    if (!now || now === before) return
    try {
      const why = readFileSync(file, 'utf8')
      if (why.trim()) return why
    } catch { /* The engine removes the note after a successful backup. */ }
  }
}

export class Backup {
  private quiet: number
  private shown?: number

  constructor(now: number) { this.quiet = now }

  next(now: number, busy: boolean, read: () => BackingUp['done']): BackingUp | undefined {
    if (!busy) {
      if (this.shown === undefined) return
      this.shown = undefined
      return { on: false, done: null }
    }
    this.quiet = now
    if (this.shown !== undefined && now - this.shown < 500) return
    this.shown = now
    return { on: true, done: read() }
  }

  slow(now: number) { return this.shown === undefined && now - this.quiet > 20_000 }
}
