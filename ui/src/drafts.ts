import { maxDraftName } from './bridge'
import { base } from './kit/more'
import { shownName } from './shown'
import { Signal, world } from './store'
import type { Id, TextForm } from './types'

/// Text of files that isn't saved yet. It's kept in the browser's own database, which has room for large files, so it's still
/// there after you close the file, the chat or the app.
export type Draft = {
  task: Id; path: string; text: string
  /// What was in the file when you began. Null: there was no file anymore.
  state: string | null
  form: TextForm; at: number
}
const all = new Map<string, Draft>(), late = new Map<string, number>()
export const sDrafts = new Signal()
/// Something can't be kept: then only saving keeps it.
export const drafts = { bad: false }
const key = (task: Id, path: string) => `${task} ${path}`
/// What is on its way to the database, or ends there: a new name for a file takes its text along. `lost`: what couldn't be kept.
const busy = new Set<Promise<unknown>>(), lost = new Set<string>()
export function holds<T>(work: Promise<T>) { const end = () => void busy.delete(work); busy.add(work); work.then(end, end); return work }
const LONG = 60 * 24 * 3600_000

let opened: Promise<IDBDatabase> | null = null
const open = () => (opened ??= new Promise((yes, no) => {
  const r = indexedDB.open('unsaved', 1)
  r.onupgradeneeded = () => r.result.createObjectStore('drafts')
  r.onsuccess = () => { r.result.onclose = () => { opened = null }; yes(r.result) }
  r.onerror = r.onblocked = () => { opened = null; no(r.error) }
}))
async function change(f: (s: IDBObjectStore) => void) {
  const db = await open()
  await new Promise<void>((yes, no) => { const t = db.transaction('drafts', 'readwrite'); f(t.objectStore('drafts')); t.oncomplete = () => yes(); t.onerror = t.onabort = () => no(t.error) })
}
const put = (k: string) => holds(write(k))
async function write(k: string) {
  clearTimeout(late.get(k)); late.delete(k)
  const d = all.get(k)
  try {
    await change((s) => (d ? s.put({ ...d }, k) : s.delete(k)))
    lost.delete(k)
    if (drafts.bad && !lost.size) { drafts.bad = false; sDrafts.fire() }
  } catch {
    // Save or Discard can have removed the draft while the write was on its way.
    if (!d || !all.has(k)) return
    lost.add(k)
    if (!drafts.bad) { drafts.bad = true; sDrafts.fire() }
  }
}

const kept = async () => { const db = await open(); return new Promise<Draft[]>((yes, no) => { const r = db.transaction('drafts').objectStore('drafts').getAll(); r.onsuccess = () => yes(r.result as Draft[]); r.onerror = () => no(r.error) }) }
let read: Promise<void> | null = null
/// Reads them once. Those of a task that has been gone for two months go.
export const loadDrafts = () => (read ??= (async () => {
  try {
    const got = await kept()
    for (const d of got) { const k = key(d.task, d.path); if (world.ready && !world.tasks.has(d.task) && Date.now() - d.at > LONG) void put(k); else if (!all.has(k)) all.set(k, d) }
    if (got.length) sDrafts.fire()
  } catch { drafts.bad = true; sDrafts.fire() }
})())

/// This chat comes back from a window of its own, and what was written there is newer than what this one knows. From now on
/// `loadDrafts` waits for it too, so no file of the chat opens with the older text.
export function newer(task: Id) {
  read &&= read.then(async () => {
    try {
      const old = new Map([...all].filter(([, d]) => d.task === task)), got = new Map((await kept()).filter((d) => d.task === task).map((d) => [key(task, d.path), d]))
      // What changed here in the meantime is newer still.
      for (const k of new Set([...old.keys(), ...got.keys()])) if (all.get(k) === old.get(k)) { const d = got.get(k); if (d) all.set(k, d); else all.delete(k) }
    } catch { drafts.bad = true }
    sDrafts.fire()
  })
  return read
}

export const draftOf = (task: Id, path: string) => all.get(key(task, path))
/// The ones of a file, or of everything in a folder. '' is all of them.
export const draftsIn = (task: Id, path = '') => [...all.values()].filter((d) => d.task === task && (!path || d.path === path || d.path.startsWith(path + '/')))
export function keepDraft(d: Draft) {
  const k = key(d.task, d.path), fresh = !all.has(k)
  all.set(k, d)
  if (!late.has(k)) late.set(k, window.setTimeout(() => void put(k), 300))
  if (fresh) sDrafts.fire()
}
export function dropDraft(task: Id, path: string) {
  const k = key(task, path)
  if (all.delete(k)) { lost.delete(k); void put(k); sDrafts.fire() }
}
/// A file or a folder has another name now.
export function moveDrafts(task: Id, from: string, to: string) {
  for (const d of draftsIn(task, from)) { const path = to + d.path.slice(from.length); dropDraft(task, d.path); keepDraft({ ...d, path }) }
}
/// Everything that still waits a moment, at once.
export const flushDrafts = () => Promise.all([...late.keys()].map(put))
async function drain() {
  while (busy.size || late.size) await Promise.allSettled([flushDrafts(), ...busy])
}
/// False if text of this task (or any task when the whole app closes) is still only on this page.
export async function settled(task?: Id) {
  await drain()
  const mine = (k: string) => task === undefined || k.startsWith(`${task} `)
  const retry = [...lost].filter(mine)
  if (!retry.length) return true
  // The store may be working again, even without another edit.
  await Promise.all(retry.map(put))
  await drain()
  return ![...lost].some(mine)
}
/// The chat can be closed or in the trash. Only the name belongs in the question about quitting.
export async function unsavedFile() {
  if (await settled()) return
  for (const k of lost) {
    const d = all.get(k)
    if (d) return shownName(base(d.path)).slice(0, maxDraftName)
  }
}
addEventListener('pagehide', () => void flushDrafts())
document.addEventListener('visibilitychange', () => { if (document.hidden) void flushDrafts() })
