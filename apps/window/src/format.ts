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

function marker(file: string) {
  try {
    const value = JSON.parse(readFileSync(file, 'utf8'))
    return {
      format: Number.isInteger(value?.format) && value.format > 0 ? Number(value.format) : 0,
      by: typeof value?.by === 'string' ? String(value.by) : undefined,
    }
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return
    return e instanceof SyntaxError ? 'broken' : 'unreadable'
  }
}

export function savedBy(data: string) {
  const kept = marker(join(data, 'format.json'))
  return typeof kept === 'object' ? kept.by : undefined
}

// Only a cut-off marker and a copy claiming format 1 need this check. A copy that says 2
// can account for everything in the list, and without a copy the engine can infer either format.
function needsTwo(line: string) {
  const any = (list: unknown) => Array.isArray(list) && list.length > 0
  const scheduled = (queue: unknown) => Array.isArray(queue) && queue.some(q => q?.schedule != null)
  try {
    const row = JSON.parse(line), item = row?.task, task = item?.task, extra = item?.extra
    return row?.placed != null || any(item?.scheduled) || task?.send != null || task?.subagent_model != null ||
      extra?.interrupted_chat != null || extra?.pending_handoff != null || any(extra?.removing) ||
      scheduled(task?.queue) || (Array.isArray(extra?.kept) && extra.kept.some((k: { queue?: unknown }) => scheduled(k?.queue)))
  } catch {
    return /"(placed|scheduled|send|subagent_model|removing|interrupted_chat|pending_handoff)":/.test(line)
  }
}

export function checkFormat(data: string, version: string) {
  const copy = marker(join(data, 'format-copy.json')), main = marker(join(data, 'format.json'))
  const newer = (by?: string) => new StartupError(
    `Your chats were last used by Jetto ${by ?? 'a newer version'}, and this is the older version ${version}. It doesn't understand everything ` +
    "that the newer one keeps, so it doesn't open them. Nothing was changed.\n\nInstall the newer version again and all your chats are there.")
  // The engine replaces the copy first. A power cut may have left the old main marker in place.
  if (typeof copy === 'object' && copy.format > format) throw newer(copy.by)
  if (main === 'unreadable') throw new StartupError("Jetto couldn't read the version of your saved chats.")
  if (typeof main === 'object') {
    if (main.format > format) throw newer(main.by)
    if (main.format > 0) return
  }
  if (!['list.jsonl', 'chats', 'aside'].some(name => existsSync(join(data, name)))) return
  if (typeof main === 'object' || typeof copy === 'string' || copy?.format === 0) throw new FolderError(damaged)
  if (main === 'broken' && copy?.format === 1) {
    let text: string
    try { text = readFileSync(join(data, 'list.jsonl'), 'utf8') }
    catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return
      throw new FolderError(damaged)
    }
    if (text.split('\n').some(needsTwo)) throw new FolderError(damaged)
  }
}
