// These two lists are checked against the contract at build time and on both sides of IPC at run time.
import { at, type Calls, type Events } from '../../../ui/src/bridge.ts'
import type { Problem } from '../../../ui/src/protocol.ts'
import { maxFrame } from './frames.ts'

export const origin = at.page.slice(0, -1)
export const chatAddress = at.page + '?chat='
export const taskId = (value: unknown): value is string => typeof value === 'string' && /^[a-zA-Z0-9]{1,64}$/.test(value)
export function interfaceUrl(url: string) {
  const address = url.split('#')[0]
  return address === at.page || (address.startsWith(chatAddress) && taskId(address.slice(chatAddress.length)))
}

// The main process assigns the role when it creates the window. The address and arguments cannot change it.
export type Role = 'main' | 'chat'
type Who = Role | 'both'
export const calls = {
  attach: 'both', data_folder: 'both', came_back: 'both',
  pick_folder: 'both', pick_files: 'both', save_as: 'both', save_picture: 'both', save_text: 'both', show_in_folder: 'both',
  editors: 'both', open_in_editor: 'both', open_url: 'both', see_file: 'both', see_page: 'both',
  window: 'both', title_bar: 'both', app_icon: 'main',
  windows: {
    list: 'both', open: 'main', go: 'both', leave: 'both', blocked: 'chat', done: 'chat', top: 'chat', narrow: 'chat', title: 'both',
  },
  clock_hours: 'both', startup: 'main', set_startup: 'main', notification_sounds: 'main', news_sound: 'main', allow_sandbox: 'main',
  dictation: 'both', dictation_listen: 'both', dictation_sound: 'both', browser: 'both',
  updates: { state: 'main', look: 'main', cancel: 'main', seen: 'main', on: 'main', install: 'main', typed: 'both' },
} satisfies { [K in keyof Calls]: K extends 'windows' | 'updates' ? Record<Calls[K]['args']['do'], Who> : Who }

export function allowed(role: Role, name: keyof Calls, args: unknown) {
  const rule = calls[name]
  if (typeof rule === 'string') return rule === 'both' || rule === role
  if (!args || typeof args !== 'object' || !('do' in args) || typeof args.do !== 'string' || !Object.hasOwn(rule, args.do)) return false
  const who = (rule as Record<string, Who>)[args.do]
  return who === 'both' || who === role
}
const events = {
  engine: true, full_screen: true, dropped: true, chats: true, 'chats-left': true, 'jetto-close': true, 'jetto-news': true,
  'jetto-go': true, updates: true, 'updates-typed': true, 'updates-last': true, 'updates-thaw': true,
  'backing-up': true, dictation: true, 'dictation-heard': true,
  browser: true, 'jetto-spelling': true,
} satisfies Record<keyof Events, true>

export const isCall = (name: unknown): name is keyof Calls => typeof name === 'string' && Object.hasOwn(calls, name)
export const isEvent = (name: unknown): name is keyof Events => typeof name === 'string' && Object.hasOwn(events, name)
export const unavailable = 'This is not available in this version of Jetto.'
export const zoom = (n: unknown): n is number => typeof n === 'number' && n >= 0.6 && n <= 2

// Only errors with words intended for the page can cross IPC. Other exceptions may contain private details.
export class PlainRefusal extends Error {}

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
