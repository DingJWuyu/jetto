// The names in update/state.json are shared with the Tauri window.
import { lstatSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import type { Kind, New } from '../../../ui/src/updates.ts'
import { read } from './save.ts'
import { version } from './version.ts'

export const day = 86_400_000, hour = 3_600_000

export type Kept = {
  off: boolean
  looked: number | null
  seen: number | null
  tried: { at: number; new: New } | null
  done: New | null
}

function news(value: unknown): New | null {
  if (!value || typeof value !== 'object' || !('version' in value) || typeof value.version !== 'string' || !version(value.version) ||
      !('news' in value) || !Array.isArray(value.news) || !value.news.every(line => typeof line === 'string')) return null
  return { version: value.version, news: value.news }
}

function time(value: unknown) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= 8.64e15 ? value : null
}

export function load(folder: string): Kept {
  const kept: Kept = { off: false, looked: null, seen: null, tried: null, done: null }
  try {
    if (!lstatSync(folder).isDirectory()) return kept
    const text = read(join(folder, 'state.json'))
    if (!text) return kept
    const saved = JSON.parse(text.toString())
    kept.off = saved.off === true
    kept.looked = time(saved.looked)
    kept.seen = time(saved.seen)
    const at = time(saved.tried?.at), last = news(saved.tried?.new)
    if (at !== null && last) kept.tried = { at, new: last }
    kept.done = news(saved.done)
  } catch { /* The first start or an unreadable preference. */ }
  return kept
}

// A clock that was put back must not turn automatic checks off.
export function dailyWait(now: number, looked: number | null) {
  return looked !== null && looked <= now ? Math.max(0, looked + day - now) : 0
}

const reasons = {
  unlisted: 'Jetto couldn’t check for updates right now. Try again later.',
  offline: 'There is no connection to the list of versions now. Jetto tries it again later.',
  pending: 'The installer isn’t available yet. Jetto will try again later.',
  broken: 'The new version didn’t come in whole, so it was thrown away. Jetto tries it again tomorrow.',
  unsigned: 'What came in wasn’t signed by the makers of Jetto, so it was thrown away. Nothing of it ran.',
  room: 'There is not enough room on this disk for the new version.',
  save: 'The new version couldn’t be saved. Check that Jetto can write in its data folder.',
}
export type Result = keyof typeof reasons | 'current' | { manual: string }
export type Problem = { kind: Kind | null; problem: string | null }
export const clear: Problem = { kind: null, problem: null }

// Looking without finding a list counts for the daily limit, but it cannot say this copy is current.
export function checked(kept: Kept, result: Result, asked: boolean, stopped: boolean, now: number) {
  // Called off, it has found out nothing. The next one is due when it was before.
  if (stopped) return { why: clear, retry: false }
  const retry = result === 'offline' || result === 'pending'
  if (!retry) {
    kept.looked = now
    if (result !== 'unlisted') kept.seen = now
  }
  let why: Problem = clear
  if (typeof result === 'object') {
    why = { kind: 'manual', problem: `Jetto ${result.manual} is out. This copy can’t replace itself, so download the new version from GitHub and install it.` }
  } else if (result !== 'current' && (asked || (!retry && result !== 'unlisted'))) {
    why = { kind: result, problem: reasons[result] }
  }
  return { why, retry }
}

// Windows setup writes a single word. The page still reads the reason between these sentences.
export function refused(folder: string, tried: string, current: string): Problem {
  const reasons: Record<string, string> = {
    older: 'this computer has a newer version already',
    windows: 'it needs Windows 10 version 1809 or newer',
    busy: 'Jetto was still working',
    locked: 'another program was using Jetto’s files',
    files: 'the new files couldn’t be written. The disk may be full, or a virus scanner was using them',
    folder: 'Jetto’s folder has something in it that setup doesn’t know or that another program is using',
  }
  const path = join(folder, 'refused.txt')
  const word = read(path)?.toString().trim()
  try { unlinkSync(path) } catch { /* Setup need not leave a reason. */ }
  const why = word && Object.hasOwn(reasons, word) ? ', because ' + reasons[word] : ''
  return { kind: 'install', problem: `Jetto ${tried} couldn’t be installed${why}. You still have ${current}, and nothing changed.` }
}
