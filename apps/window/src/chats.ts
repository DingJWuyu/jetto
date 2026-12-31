// A saved chat can exist before there is a window for it, for example after starting in the tray.
import { join } from 'node:path'
import type { Events } from '../../../ui/src/bridge.ts'
import type { Then, WinDo } from '../../../ui/src/link.ts'
import { taskId, unavailable } from './contract.ts'
import { read, replace } from './save.ts'
import { type Kept, rectangle } from './screen.ts'

export type Saved = { task: string; kept: Kept | null; top: boolean; wide: number | null }
export const patience = 15_000
type Pending = { attempt: number; then: Then; prompt: boolean }
export type Chat = {
  saved: Saved
  pending?: Pending
  blocked: boolean
  leaving?: Then
}

export class Chats {
  readonly all = new Map<string, Chat>()
  private readonly file: string
  private next = 1

  constructor(data: string) {
    this.file = join(data, 'windows.json')
    const content = read(this.file)
    if (!content) return
    try {
      const saved: Saved[] = JSON.parse(content.toString())
      if (!Array.isArray(saved)) return
      for (const s of saved) {
        if (!s || !taskId(s.task) || this.all.has(s.task)) continue
        const kept = rectangle(s.kept) ?? null
        if ((s.kept != null && !kept) || (s.top !== undefined && typeof s.top !== 'boolean') ||
            (s.wide != null && !Number.isFinite(s.wide))) continue
        this.add({ task: s.task, kept, top: s.top ?? false, wide: s.wide ?? null })
      }
    } catch { /* A partial file opens like a first start. */ }
  }

  add(saved: Saved): Chat {
    const chat = { saved, blocked: false }
    this.all.set(saved.task, chat)
    return chat
  }

  list(canPin = true): Events['chats'] {
    return [...this.all.values()].filter(c => !c.leaving)
      .map(({ saved }) => ({ task: saved.task, top: canPin && saved.top, narrow: saved.wide !== null }))
  }

  save() {
    const contents = JSON.stringify([...this.all.values()].map(c => c.saved))
    if (read(this.file)?.toString() !== contents) replace(this.file, contents, true)
  }

  // The chat keeps its draft, and its place in the list, until the matching save succeeds.
  request(chat: Chat, then: Then) {
    if (chat.pending || chat.leaving) return
    const attempt = this.next++
    chat.pending = { attempt, then, prompt: false }
    return attempt
  }

  cancel(chat: Chat, attempt: number) {
    if (chat.pending?.attempt !== attempt) return false
    chat.pending = undefined
    return true
  }

  approve(chat: Chat, attempt: number, prompt = false) {
    if (chat.pending?.attempt !== attempt || chat.pending.prompt !== prompt) return false
    chat.leaving = chat.pending.then
    chat.pending = undefined
    return true
  }

  // Retire the save before showing a question. Its late reply cannot answer the question.
  blocked(chat: Chat, attempt: number, timedOut: boolean) {
    if (chat.pending?.attempt !== attempt || chat.pending.prompt) return
    const ask = timedOut || chat.blocked, prompt = this.next++
    chat.blocked = true
    chat.pending = { then: chat.pending.then, attempt: prompt, prompt: true }
    return { ask, prompt }
  }

  finish(chat: Chat, draft: Record<string, string> | null): Events['chats-left'] | undefined {
    const { saved: { task }, leaving: then } = chat
    if (!then || this.all.get(task) !== chat) return
    this.all.delete(task)
    this.save()
    const key = 'draft:' + task
    const own = draft && Object.fromEntries(Object.entries(draft).filter(([k]) => k === key || k.startsWith(key + ':')))
    return { task, then, draft: own }
  }
}

const object = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x)
const attempt = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n > 0

// A view for another chat must go to that chat. The other screens belong to the main window.
function destination(to: string | null, go: unknown): go is Events['jetto-go'] {
  if (!object(go)) return false
  if (!go.view) return to ? go.task === to : go.new === true || go.search === true || typeof go.auto === 'string'
  const v = go.view
  if (!object(v)) return false
  if (to) return v.task === to && (v.at === 'chat' || v.at === 'review' || v.at === 'send')
  return !('task' in v) && ['new', 'overview', 'autos', 'auto', 'plugins', 'pulls', 'issues', 'pull', 'settings'].some(at => at === v.at)
}

export function command(args: unknown): WinDo {
  if (!object(args)) throw unavailable
  const { task, then, draft } = args
  switch (args.do) {
    case 'list': return { do: 'list' }
    case 'open':
      if (taskId(task) && (args.mouse === undefined || typeof args.mouse === 'boolean')) return { do: 'open', task, mouse: args.mouse ?? false }
      break
    case 'go':
      if ((task == null || taskId(task)) && destination(task ?? null, args.go)) return { do: 'go', task: task ?? null, go: args.go }
      break
    case 'leave':
      if ((task === undefined || taskId(task)) && (then === 'open' || then === 'beside' || then === 'nothing')) return { do: 'leave', task, then }
      break
    case 'blocked':
      if (attempt(args.attempt)) return { do: 'blocked', attempt: args.attempt }
      break
    case 'done':
      if (attempt(args.attempt) && object(draft) && Object.values(draft).every(v => typeof v === 'string')) {
        return { do: 'done', attempt: args.attempt, draft: draft as Record<string, string> }
      }
      break
    case 'top':
    case 'narrow':
      if (typeof args.on === 'boolean') return { do: args.do, on: args.on }
      break
    case 'title':
      if (typeof args.text === 'string') return { do: 'title', text: [...args.text].slice(0, 200).join('') }
  }
  throw unavailable
}
