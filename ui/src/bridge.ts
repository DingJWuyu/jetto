/// What the page and the window program can say to each other. The preload script puts exactly this on `window.jetto`, and nothing else
/// of Electron or Node reaches the page. `link.ts` is its only user in the interface, the main process its only other end.
///
/// What the types can't say stands in design.md, "The bridge".
import type { BackingUp } from './backing-up'
import type { Dictated, Dictation, DictationDo } from './dictation'
import type { Then, WinDo } from './link'
import type { News } from './news'
import type { SoundChoices, SoundEdit } from './sound-choices'
import type { Win } from './store'
import type { View } from './ui'
import type { UpdateDo, Updates } from './updates'
import type { Do as PageDo, Heard } from './webpage'

/// Refusals. A call that can fail rejects with the same value as before: a Problem of protocol.ts, a word or a sentence. Electron turns what
/// is thrown across processes into a plain Error, so the main process answers with `Answer` and the preload script rejects with `no`.
export type Answer<T> = { yes: T } | { no: unknown }
export const maxDraftName = 255
type Call<Args, Gives = void> = { args: Args; gives: Gives }

/// Asked by the page, answered once.
export interface Calls {
  // The connection with the engine
  /// Starts, or starts again after the page was loaded again. The first message is a snapshot.
  attach: Call<void>
  data_folder: Call<void, string>
  /// Said once: what came back after a crash.
  came_back: Call<void, 'page' | 'window' | null>

  // Files and folders. Every path of the page is checked again by the main process.
  pick_folder: Call<void, string | null>
  pick_files: Call<void, string[]>
  save_as: Call<{ name: string }, string | null>
  save_picture: Call<{ src: string }, string | null>
  save_text: Call<{ name: string; text: string }, string | null>
  show_in_folder: Call<{ project?: string; task?: string; path?: string }>
  editors: Call<void, [id: string, name: string][]>
  open_in_editor: Call<{ task: string; path: string; own?: boolean; line?: number; column?: number; with: string | null }>
  open_url: Call<{ url: string }>
  see_file: Call<{ task: string; path: string }, ArrayBuffer>
  /// Gives a new address that nobody can guess, for one frame.
  see_page: Call<{ task: string; path: string; scripts: boolean; net: boolean }, string>

  // The window
  /// `drag`: the pointer holds the name of a chat, and the window follows it. `first` is the press, which moves nothing.
  /// `paste`: what the keys would paste, into the box with the focus. The page itself sees a copied file only as its path, or not at all.
  window: Call<{ do: 'minimise' | 'maximise' | 'close' | 'full_screen' | 'paste' } | { do: 'zoom'; to: number } | { do: 'drag'; first: boolean }>
  /// How high our title bar is now, in pixels of the page, and its colours: the buttons that the system draws follow it.
  title_bar: Call<{ height: number; back: string; sign: string; theme: 'system' | 'light' | 'dark' }>
  /// The pixels of the icon in the user's colour, both sets (`appicon.ts`).
  app_icon: Call<Uint8Array>
  windows: Call<WinDo, unknown>

  // The system
  clock_hours: Call<void, '12' | '24' | null>
  startup: Call<void, boolean | null>
  set_startup: Call<{ on: boolean }>
  notification_sounds: Call<{ edit: SoundEdit | null }, SoundChoices | null>
  news_sound: Call<{ kinds: News['kind'][] }>

  /// Only where `can` says false. Without an argument, ask again. `state` reads the answer without asking.
  /// True means permission was granted and protection will turn on at the next start.
  allow_sandbox: Call<'state' | void, boolean>

  // Speaking a message
  /// `run`: a new number for each message that is spoken, chosen by the page. `id` in here is only the model. What belongs to another run,
  /// or to a run of a page that was loaded again, is thrown away.
  dictation: Call<{ what: DictationDo; run?: number }, Dictation>
  dictation_listen: Call<{ run: number; id: string; speaks: string }>
  dictation_sound: Call<{ run: number; part: Uint8Array }>

  // The browser tab, and Jetto's own updates
  /// PageDo includes the search text and direction. The tab answers with the current match and total.
  /// Matching HTTP challenges share one answer. Clear cookies also clears the project’s HTTP sign-ins.
  /// The window asks where to save a download. Only the Tauri window accepts a path in an answer.
  /// Closing Find can return focus to the visible page. Hiding the tab only clears the matches.
  browser: Call<{ task: string; project: string; what: PageDo }, unknown>
  /// Every window answers `typed`. Only the main window gets the state back and can make the other calls.
  updates: Call<UpdateDo, Updates | undefined>
}

/// Said by the window program. Only the window that it is for hears it.
export interface Events {
  /// One message of the engine, as the JSON text that came in. The page reads it, so a long chat costs the main process nothing.
  engine: string
  /// Said at once to whoever begins to listen, and after each change.
  full_screen: boolean
  /// Files over the window, in pixels of the page. The page hears the end from its own `drop`.
  dropped: { files: string[]; folder: string | null }
  chats: Win[]
  'chats-left': { task: string; draft: Record<string, string> | null; then: Then }
  'jetto-close': number
  'jetto-news': News
  'jetto-go': { task?: string; auto?: string; new?: boolean; search?: boolean; view?: View }
  updates: Updates
  'updates-typed': number
  /// Stop taking input before answering. Start again if Jetto stays open.
  'updates-last': number
  'updates-thaw': null
  'backing-up': BackingUp
  dictation: Dictation
  'dictation-heard': { run: number; heard: Dictated }
  browser: Heard
  /// The click in page coordinates, the misspelt word and up to five suggestions.
  'jetto-spelling': { x: number; y: number; word: string; suggestions: string[] }
}

export interface Bridge {
  /// What this copy can do, known before the first drawing. False where a Linux runs Jetto without the sandbox (design.md).
  readonly can: { browser: boolean; scripts: boolean }
  call<K extends keyof Calls>(name: K, ...args: Calls[K]['args'] extends void ? [] : [Calls[K]['args']]): Promise<Calls[K]['gives']>
  /// One request to the engine, as JSON text. Nothing comes back here: the answer is an `engine` event with the same id.
  send(request: string): void
  /// Gives back what ends the listening.
  on<K extends keyof Events>(name: K, hear: (said: Events[K]) => void): () => void
  /// Files that the user really dropped. The preload script reads their paths from the files themselves, so the page can't name one.
  /// An array, because a FileList loses its files on the way through the bridge.
  drop(files: File[]): void
}

/// Where things of the app stand. None of these reaches the network. A part of the contract, because what the page keeps
/// (`localStorage`: drafts and settings) belongs to `page`: another address there loses it.
export const at = {
  /// The interface itself.
  page: 'jetto://app/',
  /// Pictures: `files/<id>/<name>` and `copies/<task>/<path>`.
  pictures: 'pic://localhost/',
  /// The frame of a PDF, web pages without scripts, sound and film.
  files: 'doc://localhost/',
  /// Web pages whose scripts run. Each visit gets its own subdomain.
  scripts: 'run://localhost/',
  /// A project's own html files in the browser tab: `http://<task>.files.localhost/`. The engine reads this form (crates/agents/src/page.rs).
  site: '.files.localhost',
} as const

declare global {
  interface Window { jetto?: Bridge }
}
