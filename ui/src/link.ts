import type { BackingUp } from './backing-up'
import { at, type Bridge, type Calls, type Events } from './bridge'
import { address, home } from './pics'
import type { News } from './news'
import type { Push, Request } from './protocol'
import { keep, type Win } from './store'
import { say, type View } from './ui'
import type { UpdateDo, Updates } from './updates'
import type { Do, Heard } from './webpage'
import type { Dictated, DictationDo, Dictation } from './dictation'
import type { SoundChoices, SoundEdit } from './sound-choices'

// Listen before the first message box appears, even while the updates screen is still loading.
let typed = 0
globalThis.addEventListener?.('input', () => { typed = Date.now() }, true)
export const recentInput = () => Date.now() - typed < 60_000

/// WebView2 sends just the list.
export type Spelling = string[] | Events['jetto-spelling']
export type Then = 'nothing' | 'open' | 'beside'
export type WinDo = { do: 'list' } | { do: 'open'; task: string; mouse?: boolean } | { do: 'go'; task: string | null; go: object } | { do: 'leave'; task?: string; then: Then } | { do: 'blocked'; attempt: number } | { do: 'done'; attempt: number; draft: Record<string, string> } | { do: 'top' | 'narrow'; on: boolean } | { do: 'title'; text: string }
export type WinSaid = { is: 'list'; all: Win[] } | { is: 'left'; task: string; draft: Record<string, string> | null; then: Then } | { is: 'close'; attempt: number } | { is: 'news'; news: News } | { is: 'go'; go: { task?: string; auto?: string; new?: boolean; search?: boolean; view?: View } }

/// Everything the interface needs from outside. The two windows and the recording in `npm run dev` each supply one.
export interface Link {
  /// Starts listening. The first message is a snapshot.
  attach(on: (p: Push) => void): void
  send(r: Request): void
  /// None of these are part of the protocol, because only the window can do them.
  pickFolder(): Promise<string | null>
  pickFiles(): Promise<string[]>
  openUrl(url: string, error?: 'inline'): void | Promise<boolean>
  /// Explorer, at the folder of a project or the copy of a task, with `path` in it selected. Refuses with a Problem.
  showFolder(at: { project?: string; task?: string; path?: string }): Promise<void>
  /// The editors that are here, with an id and a name. The first one is used until the user chooses.
  editors?(): Promise<[string, string][]>
  /// A file of the copy of a task, in the user's own editor or else the program Windows opens it with. Refuses with a Problem.
  /** `own`: in the program that belongs to the file, such as the browser for a page. */ openEditor(at: { task: string; path: string; own?: boolean; /** Counted from 1. A window from before 21 December 2026 opens only the file. */ line?: number; column?: number }): Promise<void>
  /// Where the window can load a picture from. Null: it may not. `task`: `file` is a step's file in the copy of that task.
  picture(file: string, task?: string): string | null
  /// Files of a task that aren't text or a picture (`see.rs`). Not there: this window can't show them. `bytes` and `page` refuse with a
  /// Problem. `play`: where a player gets sound and film. `page`: a new address for the frame of a web page, with what the user allows it.
  /// `frame`: the page that draws a PDF. `alone`: a frame has a program of its own, so scripts in one can't hold up the window.
  see?: { bytes(task: string, path: string): Promise<ArrayBuffer>; page(task: string, path: string, scripts: boolean, net: boolean): Promise<string>; play(task: string, path: string): string; frame: string; alone: boolean; streams?: boolean }
  /// `onFullScreen` says whether the window is really full screen (F11), at once and after each change. It gives back
  /// what ends the listening.
  window: { minimise(): void; maximise(): void; close(): void; fullScreen(): void; paste?(): void; drag(): void; zoom(by: number): void; onFullScreen(f: (full: boolean) => void): () => void }
  /// Files that are dropped on the window. `over` is true while they hang above it.
  /// `folder`: only one folder was dropped, and this is its path.
  onDrop(f: (files: string[] | null, over: boolean, folder?: string, at?: [number, number]) => void): void
  notificationSounds?(edit?: SoundEdit): Promise<SoundChoices | null>
  /// The sound of a notification, once, if the user turned it on for one of these.
  newsSound?(kinds: News['kind'][]): void
  /// Whether Jetto starts with Windows, in the tray. Null: this system can't do it.
  startup(): Promise<boolean | null>
  setStartup(on: boolean): Promise<void>
  /// A portable Linux copy without the sandbox can ask for it again in Privacy.
  allowSandbox?(what?: 'state'): Promise<boolean>
  /// How this computer writes a time. Null: not known, then the language decides.
  clockHours?(): Promise<'12' | '24' | null>
  /// The icon of the program in Windows, as pixels in every size (see appicon.ts).
  appIcon?(pixels: Uint8Array): Promise<void>
  /// Windows asks where a file goes and what it's called there, and whether it may replace one. Null: nowhere.
  saveAs(name: string): Promise<string | null>
  /// A picture by the address it shows at, saved where the user picks. Gives the name it got. Null: they changed their mind.
  savePicture?(src: string): Promise<string | null>
  /// A text such as a whole chat, saved where the user picks. `name`: what the window to save starts with. Gives the name it got. Null: they changed their mind.
  saveText?(name: string, text: string): Promise<string | null>
  /// The browser tab of a task: what it should do, and what its page does. Not there: this system has no such tab.
  browser?(task: string, project: string, what: Do): Promise<unknown>
  onBrowser?(f: (h: Heard) => void): void
  /// Said once: the page crashed and was loaded again just now, or the whole window was.
  cameBack?(): Promise<'page' | 'window' | null>
  /// Windows with one chat: what should happen, and what did. Not there: this is the only window. See chats.rs.
  windows?(what: WinDo): Promise<unknown>
  onWindows?(f: (h: WinSaid) => void): void | Promise<void>
  /// New versions appear in main. Every chat window answers typing checks.
  updates?(what: UpdateDo): Promise<Updates | undefined>
  onUpdates?(f: (u: Updates | null, probe?: number) => void): void
  /// While the engine backs up the chats before a new version changes how they are saved. See backing-up.ts.
  onBackup?(f: (b: BackingUp) => void): void
  /// Speaking a message (dictation.rs). Not there: a desktop window from before it.
  dictation?(what: DictationDo, run?: number): Promise<Dictation>
  /// A model is on its way, came or went. Every window hears it.
  onDictation?(f: (d: Dictation) => void): void
  /// Starts the program that writes down one message. Refuses with a word for why. `speaks`: the language, as two or three letters.
  listen?(id: string, speaks: string, hear: (h: Dictated) => void, run: number): Promise<void>
  /// The next part of the sound: 16,000 samples a second, two bytes each. It stays in memory.
  sound?(part: Uint8Array, run: number): Promise<void>
  /// What the spelling check would write instead, after a right click in a box that wasn't taken away from the browser.
  onSpelling?(f: (reply: Spelling) => void): void
}

function electron(b: Bridge): Link {
  let listening: { run: number; hear: (h: Dictated) => void } | undefined
  b.on('dictation-heard', ({ run, heard }) => { if (listening?.run === run) listening.hear(heard) })
  void b.call('data_folder').then(home)
  // Quit can arrive before the first screen has loaded the update controls.
  // A closing chat can still be writing a file. Check it while the restart can still be cancelled.
  const typed = (probe: number) => void Promise.all([import('./updates'), import('./drafts').then(d => d.unsavedFile())])
    .then(([m, file]) => b.call('updates', m.typed(probe, file))).catch(() => {})
  b.on('updates-typed', typed)
  let thaw: (() => void) | undefined
  function freeze() {
    if (thaw) return
    const box = document.activeElement as HTMLElement | null
    const events = ['blur', 'focusout', 'focus', 'focusin'], hush = (e: Event) => e.stopImmediatePropagation()
    // A timeout can send the page back to work even inside a pagehide listener.
    thaw = () => {
      thaw = undefined
      document.documentElement.inert = false
      // Focusing the address box normally selects all of it. Keep the user's selection instead.
      box?.focus({ preventScroll: true })
      for (const event of events) removeEventListener(event, hush, true)
    }
    // Leaving the box ends a composition. Nothing else may hear it, or a half typed name would rename a file.
    for (const event of events) addEventListener(event, hush, true)
    document.documentElement.inert = true
    box?.blur()
    // Jetto ends without closing its pages. Write what the interface still holds back.
    dispatchEvent(new PageTransitionEvent('pagehide'))
  }
  b.on('updates-last', probe => { freeze(); typed(probe) })
  b.on('updates-thaw', () => thaw?.())
  const unavailable = () => say('This is not available in this version of Jetto', { bad: true })
  const action = (what: Calls['window']['args']) => void b.call('window', what).catch(unavailable)
  return {
    attach(on) {
      b.on('engine', text => on(JSON.parse(text)))
      void b.call('attach').catch(() => say('Couldn’t connect to the engine', { bad: true }))
    },
    send: request => b.send(JSON.stringify(request)),
    pickFolder: () => b.call('pick_folder').catch(() => { say('Couldn’t open the folder picker', { bad: true }); return null }),
    pickFiles: () => b.call('pick_files').catch(() => { unavailable(); return [] }),
    saveAs: name => b.call('save_as', { name }).catch(() => { unavailable(); return null }),
    savePicture: src => b.call('save_picture', { src }), saveText: (name, text) => b.call('save_text', { name, text }),
    openUrl: (url, error) => b.call('open_url', { url }).then(() => true, () => { if (error !== 'inline') say('Couldn’t open this link', { bad: true }); return false }),
    showFolder: at => b.call('show_in_folder', at),
    openEditor: at => b.call('open_in_editor', { ...at, with: keep.get<string | null>('editor', null) }),
    editors: () => b.call('editors'),
    picture: (file, task) => address(file, task)?.replace('http://pic.localhost/', at.pictures) ?? null,
    see: {
      bytes: (task, path) => b.call('see_file', { task, path }),
      page: (task, path, scripts, net) => b.call('see_page', { task, path, scripts, net }),
      play: (task, path) => at.files + 'play/' + [task, ...path.split('/')].map(encodeURIComponent).join('/'),
      frame: at.files + 'pdf/frame.html', alone: b.can.scripts, streams: true,
    },
    ...(b.can.browser && {
      browser: (task, project, what) => b.call('browser', { task, project, what }),
      onBrowser: f => b.on('browser', f),
    } satisfies Pick<Link, 'browser' | 'onBrowser'>),
    window: {
      minimise: () => action({ do: 'minimise' }), maximise: () => action({ do: 'maximise' }), close: () => action({ do: 'close' }), paste: () => action({ do: 'paste' }),
      fullScreen: () => action({ do: 'full_screen' }), zoom: to => action({ do: 'zoom', to }), drag: unavailable,
      onFullScreen: f => b.on('full_screen', f),
    },
    // A drop can still reach a frozen page. Clear the drag hint without accepting the files.
    onDrop(f) { b.on('dropped', ({ files, folder }) => thaw ? f(null, false) : f(files, false, folder ?? undefined)) },
    appIcon: pixels => b.call('app_icon', pixels),
    clockHours: () => b.call('clock_hours'), cameBack: () => b.call('came_back'),
    notificationSounds: edit => b.call('notification_sounds', { edit: edit ?? null }),
    newsSound: kinds => void b.call('news_sound', { kinds }).catch(() => {}),
    startup: () => b.call('startup'), setStartup: on => b.call('set_startup', { on }),
    allowSandbox: b.can.browser ? undefined : what => b.call('allow_sandbox', what).catch(() => { unavailable(); return false }),
    windows: what => b.call('windows', what),
    onWindows(f) {
      b.on('chats', all => f({ is: 'list', all }))
      b.on('chats-left', left => f({ ...left, is: 'left' }))
      b.on('jetto-close', attempt => f({ is: 'close', attempt }))
      b.on('jetto-news', news => f({ is: 'news', news }))
      b.on('jetto-go', go => f({ is: 'go', go }))
    },
    updates: what => b.call('updates', what),
    onUpdates(f) { b.on('updates', u => f(u)) },
    onBackup(f) { b.on('backing-up', f) },
    onSpelling: f => b.on('jetto-spelling', f),
    onDictation: f => b.on('dictation', f),
    dictation(what, run) {
      if (what.do === 'cancel' && listening?.run === run) listening = undefined
      return b.call('dictation', { what, run })
    },
    listen(id, speaks, hear, run) { listening = { run, hear }; return b.call('dictation_listen', { id, speaks, run }) },
    sound: (part, run) => b.call('dictation_sound', { part, run }),
  }
}

export const connect = (): Promise<Link> =>
  // The recording is left out of the real app by the build, so it can never show up there.
  import.meta.env.MODE === 'demo' ? import('./demo').then((m) => m.demo()) : window.jetto ? Promise.resolve(electron(window.jetto)) : import('./link-tauri').then((m) => m.tauri())

export function watchWindows(l: Link, load: () => Promise<{ hear: (event: WinSaid) => void }>) {
  // Register before asking. A later broadcast wins even while the screen is loading.
  let live = false, loading: ReturnType<typeof load> | undefined
  const screen = () => loading ??= load()
  const ready = l.onWindows?.(event => {
    if (event.is === 'list') live = true
    void screen().then(m => m.hear(event))
  })
  void Promise.resolve(ready).then(() => l.windows?.({ do: 'list' })).then(all => {
    if (live || !Array.isArray(all)) return
    return screen().then(m => { if (!live) m.hear({ is: 'list', all }) })
  })
}
