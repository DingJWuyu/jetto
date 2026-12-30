// These two lists are checked against the contract at build time and on both sides of IPC at run time.
import { at, type Calls, type Events } from '../../../ui/src/bridge.ts'
import type { Problem } from '../../../ui/src/protocol.ts'
import { maxFrame } from './frames.ts'

export const origin = at.page.slice(0, -1)
const calls = {
  attach: true, data_folder: true, came_back: true,
  pick_folder: true, pick_files: true, save_as: true, save_picture: true, save_text: true, show_in_folder: true,
  editors: true, open_in_editor: true, open_url: true, see_file: true, see_page: true,
  window: true, title_bar: true, app_icon: true, windows: true,
  clock_hours: true, startup: true, set_startup: true, notification_sounds: true, news_sound: true, allow_sandbox: true,
  dictation: true, dictation_listen: true, dictation_sound: true, browser: true, updates: true,
} satisfies Record<keyof Calls, true>
const events = {
  engine: true, full_screen: true, dropped: true, chats: true, 'chats-left': true, 'jetto-close': true, 'jetto-news': true,
  'jetto-go': true, updates: true, 'updates-typed': true, 'backing-up': true, dictation: true, 'dictation-heard': true,
  browser: true, 'jetto-spelling': true,
} satisfies Record<keyof Events, true>

export const isCall = (name: unknown): name is keyof Calls => typeof name === 'string' && Object.hasOwn(calls, name)
export const isEvent = (name: unknown): name is keyof Events => typeof name === 'string' && Object.hasOwn(events, name)
export const unavailable = 'This is not available in this version of Jetto.'
export const zoom = (n: unknown): n is number => typeof n === 'number' && n >= 0.6 && n <= 2

// Only errors with words intended for the page can cross IPC. Other exceptions may contain private details.
export class Refusal {
  readonly problem: Problem
  constructor(text: string, cause?: unknown) {
    this.problem = { kind: 'other', text, detail: cause === undefined ? null : String(cause) }
  }
}

// Zero is the hello. The window counts from here, leaving the last number for page.done.
export const ours = 2 ** 50, pageAck = Number.MAX_SAFE_INTEGER
export type PageRequest = { id: number; cmd: string; text: string }
export function fromPage(text: unknown): PageRequest | undefined {
  if (typeof text !== 'string' || text.length > maxFrame) return
  // At most three UTF-8 bytes per UTF-16 unit. The sandbox has TextEncoder but no Node Buffer.
  if (text.length > maxFrame / 3 && new TextEncoder().encode(text).length > maxFrame) return
  try {
    const { id, cmd } = JSON.parse(text)
    if (Number.isSafeInteger(id) && id > 0 && id < ours && typeof cmd === 'string' && cmd !== 'hello' && cmd !== 'page.done') {
      return { id, cmd, text }
    }
  } catch { /* Only JSON requests can go to the engine. */ }
}
