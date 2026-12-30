// The window must also check when another version's engine is already running.
// Keep the checks and the words in step with crates/engine/src/format.rs. Only the engine repairs a marker.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { FolderError } from './backup.ts'
import { StartupError } from './data.ts'

const format = 2
const damaged = "Jetto can't open your chats. The file format.json in its data folder is damaged, and " +
  "Jetto can't tell for sure which version saved the chats last. Nothing was changed.\n\nTo fix it, put back " +
  "format.json from a backup of the data folder. If no newer Jetto used these chats, you can also delete format.json " +
  "and format-copy.json: Jetto then backs up the chats before it opens them."

// The engine takes a byte that isn't UTF-8 for damage. By default it would become a replacement character here.
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })

type Marker = { format: number; by?: string }

// 'broken' is a file that isn't a marker at all. An Error says why the file can't be read.
function marker(file: string): Marker | 'broken' | Error | undefined {
  let bytes: Buffer
  try { bytes = readFileSync(file) }
  catch (e) { return (e as NodeJS.ErrnoException).code === 'ENOENT' ? undefined : e as Error }
  try {
    const value = JSON.parse(utf8.decode(bytes))
    return {
      format: Number.isInteger(value?.format) && value.format > 0 ? Number(value.format) : 0,
      by: typeof value?.by === 'string' ? String(value.by) : undefined,
    }
  } catch { return 'broken' }
}
const says = (kept: ReturnType<typeof marker>) => typeof kept === 'object' && !(kept instanceof Error) ? kept : undefined

export function savedBy(data: string) {
  return says(marker(join(data, 'format.json')))?.by
}

// Something in a line of the list of tasks that only format 2 writes.
function needsTwo(line: Buffer) {
  const any = (list: unknown) => Array.isArray(list) && list.length > 0
  const scheduled = (queue: unknown) => Array.isArray(queue) && queue.some(q => q?.schedule != null)
  try {
    const row = JSON.parse(utf8.decode(line)), item = row?.task, task = item?.task, extra = item?.extra
    return row?.placed != null || any(item?.scheduled) || task?.send != null || task?.subagent_model != null ||
      extra?.interrupted_chat != null || extra?.pending_handoff != null || any(extra?.removing) ||
      scheduled(task?.queue) || (Array.isArray(extra?.kept) && extra.kept.some((k: { queue?: unknown }) => scheduled(k?.queue)))
  } catch {
    return /"(placed|scheduled|send|subagent_model|removing|interrupted_chat|pending_handoff)":/.test(line.toString('latin1'))
  }
}

function* lines(bytes: Buffer) {
  for (let from = 0, to; from < bytes.length; from = to + 1) {
    to = bytes.indexOf(10, from)
    if (to < 0) to = bytes.length
    yield bytes.subarray(from, to)
  }
}

export function checkFormat(data: string, version: string) {
  const copy = marker(join(data, 'format-copy.json')), main = marker(join(data, 'format.json'))
  const newer = (by?: string) => new StartupError(
    `Your chats were last used by Jetto ${by ?? 'a newer version'}, and this is the older version ${version}. It doesn't understand everything ` +
    "that the newer one keeps, so it doesn't open them. Nothing was changed.\n\nInstall the newer version again and all your chats are there.")
  const first = says(main), second = says(copy)
  // The engine replaces the copy first. A power cut may have left the old main marker in place.
  if (second && second.format > format) throw newer(second.by)
  if (main instanceof Error) throw new StartupError("Jetto couldn't read the version of your saved chats. " + main.message)
  if (first && first.format > format) throw newer(first.by)
  if (first?.format) return
  if (!['list.jsonl', 'chats', 'aside'].some(name => existsSync(join(data, name)))) return
  if (first || (copy && !second?.format)) throw new FolderError(damaged)
  if (main !== 'broken') return
  // The engine works out the format from the list of tasks, so it has to be readable whatever the copy says.
  let list: Buffer
  try { list = readFileSync(join(data, 'list.jsonl')) }
  catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return
    throw new FolderError(damaged)
  }
  // A copy that says 2 accounts for everything in there, and without a copy either format will do.
  if (second?.format === 1) for (const line of lines(list)) if (needsTwo(line)) throw new FolderError(damaged)
}
