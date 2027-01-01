// These modes finish before a profile, a setting or a display is needed.
import './helper.ts'
import { app, BrowserWindow, dialog, nativeTheme, protocol, screen, session, shell, systemPreferences } from 'electron'
import { closeSync, existsSync, writeSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { appearance } from './appearance.ts'
import { FolderError } from './backup.ts'
import { bridge } from './bridge.ts'
import { clock } from './clock.ts'
import { controls } from './controls.ts'
import { dataFolder, noAccess, profile, StartupError, windowsData } from './data.ts'
import { dialogs } from './dialogs.ts'
import { fileActions } from './file-actions.ts'
import { icons, lightTaskbar } from './icons.ts'
import { waitForUpdate } from './install.ts'
import { lifetime } from './lifetime.ts'
import { Link } from './link.ts'
import { WindowInUse, turn, windowLock } from './locks.ts'
import { logError } from './log.ts'
import { appId, setActivator } from './notify-win.ts'
import { recover } from './recover.ts'
import { picked } from './picked.ts'
import { sandbox } from './sandbox.ts'
import { read, replace } from './save.ts'
import { placement } from './screen.ts'
import { shared, spelling } from './session.ts'
import { finishSetup } from './setup.ts'
import { dictionaries } from './spelling.ts'
import { speech } from './speech.ts'
import { portable, startup } from './startup.ts'
import { drive, fakeMedia, trace } from './test.ts'
import { firstScreen, make } from './window.ts'
import { type One, type Own, windows } from './windows.ts'

const position = /^(-?\d+),(-?\d+)$/.exec(process.env.JETTO_POS ?? '')

// The uninstaller can run without a display, even while the window holds the profile lock.
if (process.argv.includes('--uninstall')) {
  try { startup(dataFolder(process.env)).uninstall() }
  catch { /* A foreign or inaccessible entry stays untouched. */ }
  process.exit(0)
}

// Only a test archive can ask Chromium for a debugging port, even if someone supplies the switches at launch.
for (const name of ['remote-debugging-port', 'remote-debugging-pipe', 'remote-debugging-address']) app.commandLine.removeSwitch(name)
// Chromium writes local storage at most once a minute when it changes often. A Wayland session, the power or this program
// can end without a word, and then the last sentences of a draft are gone. With this it writes a second after a change.
app.commandLine.appendSwitch('enable-aggressive-domstorage-flushing')
// enableSandbox removes --no-sandbox. Only the two portable launchers may ask to start without it.
const blocked = process.platform === 'linux' && process.env.JETTO_SANDBOX === 'blocked' && app.commandLine.hasSwitch('no-sandbox')
  ? portable(process.execPath, process.env) : undefined
if (!blocked) app.enableSandbox()
const privileges = { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true }
protocol.registerSchemesAsPrivileged([
  { scheme: 'jetto', privileges },
  ...['pic', 'doc', 'run'].map(scheme => ({ scheme, privileges: { ...privileges, stream: true } })),
])

function report(text: string) {
  // An unsafe folder cannot even be used for outside.txt.
  if (position) {
    trace(text)
    try { writeSync(2, text + '\n') } catch { /* There is no terminal. */ }
  } else dialog.showErrorBox('Jetto', text)
}

// Before the first list there is only the bar to draw. With a message that is enough, or nothing would be there to close.
let appear: (() => Promise<void>) | undefined
// The engine can still answer while this is open, so the window goes on meanwhile. On a Mac that takes a window to hang it on.
function problem(text: string) {
  void appear?.()
  if (position) return report(text)
  trace(text)
  const message = { type: 'error', title: 'Jetto', message: text } as const
  void app.whenReady().then(() => {
    const [win] = BrowserWindow.getAllWindows()
    return process.platform === 'darwin' && win?.isVisible() ? dialog.showMessageBox(win, message) : dialog.showMessageBox(message)
  })
}

let shown = false, ending = false, log: string | undefined
function failed(text: string) {
  if (ending) return
  ending = true
  // Only a Linux dialog needs the event loop. An invalid folder must not initialise a default Chromium profile.
  const stop = () => { report(text); app.exit(1) }
  if (process.platform === 'linux' && !position && !app.isReady()) void app.whenReady().then(stop)
  else stop()
}

async function offerFolder(data: string, text: string) {
  if (ending) return
  ending = true
  const buttons = ['Open data folder', 'Close']
  try {
    if (position) report([text.replaceAll(data, '<data>'), ...buttons].join('\n'))
    else {
      await app.whenReady()
      const { response } = await dialog.showMessageBox({ type: 'error', title: 'Jetto', message: text, buttons, cancelId: 1 })
      if (response === 0) await shell.openPath(data)
    }
  } finally { app.exit(1) }
}

function unexpected() {
  if (ending) return
  if (!shown) return failed("The window can't open. Close Jetto and try again.")
  if (log) logError(log)
}

function show(data: string, link: Link, theme: ReturnType<typeof appearance>, login: ReturnType<typeof startup>, pale: boolean, visible: boolean) {
  if (drive && (process.env.JETTO_TEST_THEME === 'dark' || process.env.JETTO_TEST_THEME === 'light')) nativeTheme.themeSource = process.env.JETTO_TEST_THEME
  const wayland = process.platform === 'linux' && app.commandLine.getSwitchValue('ozone-platform') === 'wayland'
  const test = position ? { x: +position[1], y: +position[2] } : undefined
  const file = join(data, 'window.json'), last = picked(data)
  const dark = () => theme.dark(nativeTheme.shouldUseDarkColors)
  const main = make(link, placement(read(file)), wayland, test, dark())
  const { win, start } = main
  const canBrowse = !app.commandLine.hasSwitch('no-sandbox')
  let tabs: typeof import('./tab/tab.ts') | undefined
  const chats = windows({
    data, wayland, offscreen: !!test, main,
    make: chat => make(link, chat.saved.kept ?? undefined, wayland, test, dark(), chat),
    load, front: where => life.front(where), changed: () => life.menus(),
    home: (task, one) => tabs?.home(task, one.win, one.link.folders),
  })
  const speaking = speech(data, () => chats.all.values())
  const { protect, see } = shared(link.folders, page => chats.all.get(page.id)?.page === page, speaking.pressed)
  const life = lifetime(win, data, link, chats, !!test, visible, () => {
    const save = start.remember(win, kept => replace(file, JSON.stringify(kept)))
    if (start.large) win.maximize()
    return save
  }, () => {
    // A last word from a page must not hold an application that has no window left.
    ending = true
    speaking.quit()
    if (drive && process.env.JETTO_TEST_ERROR === 'end') process.nextTick(() => { throw new Error('Test while ending') })
    return tabs?.quitDownloads()
  })
  const permission = blocked && sandbox(app.getPath('userData'), blocked, life.ask, life.restart)
  const icon = icons(win, data, pale, () => [...chats.all.values()].map(w => w.win), life.colour)

  function remember(choice: Parameters<typeof theme.remember>[0]) {
    const system = theme.remember(choice)
    if (system && nativeTheme.shouldUseDarkColors !== (system === 'dark')) nativeTheme.themeSource = system
  }
  function load(one: One | Own) {
    const { win, page, link, start } = one
    const own = 'chat' in one ? one : undefined
    if (own) icon.dress(win)
    if (permission) win.once('show', () => { void permission.first() })
    life.number(win)
    protect(page)
    const fail = own ? () => chats.failed(own) : failed
    const present = firstScreen(one, wayland, !!own, () => ending, () => {
      if (own) chats.ready(own)
      else { shown = true; life.ready() }
    })
    if (!own) appear = present
    const recovery = recover(win, link, present, fail, !!test, own?.chat.saved.task)
    const choices = dialogs(win, link.folders, !!test, last)
    // The newest connection gets the request, even when another window has the chat.
    if (canBrowse) link.page = async (question, signal) => {
      tabs ??= await import('./tab/tab.ts')
      return tabs.agent(link.folders, !!test, question, signal, () => chats.owner(question.task))
    }
    bridge(win, data, link, own ? 'chat' : 'main', {
      came_back: recovery.came_back, updates: args => life.updates(page, args),
      windows: args => chats.handle(one, args), startup: login.on,
      allow_sandbox: permission?.allow,
      notification_sounds: life.notification_sounds, news_sound: life.news_sound,
      set_startup(args) {
        if (!args || typeof args !== 'object' || !('on' in args) || typeof args.on !== 'boolean') throw new Error()
        return login.set(args.on)
      },
      ...speaking.attach(page),
      ...choices,
      ...fileActions(page, link.folders, !!test),
      see_file: args => see.see_file(args, link.folders), see_page: args => see.see_page(args, link.folders),
      browser: !canBrowse ? undefined :
        async args => {
          tabs ??= await import('./tab/tab.ts')
          return tabs.browser(win, link.folders, !!test, args, choices.save_as, task => chats.owns(one, task))
        },
      ...controls(win, remember, () => screen.getCursorScreenPoint(), start.size),
      clock_hours: () => clock(systemPreferences), app_icon: icon.app_icon,
    })
    page.on('preload-error', () => { if (!win.isDestroyed()) fail("Jetto can't open its page.") })
    void recovery.start().catch(unexpected)
  }
  if (drive) {
    win.on('minimize', () => trace('Minimised.'))
    win.on('restore', () => trace('Restored.'))
    if (process.platform === 'darwin') {
      const action = systemPreferences.getUserDefault('AppleActionOnDoubleClick', 'string')
      if (['None', 'Minimize', 'Maximize', 'Fill'].includes(action)) trace('Double click ' + action + '.')
    }
  }
  if (drive) win.once('show', () => {
    if (process.platform === 'win32') trace('Window handle ' + win.getNativeWindowHandle().readBigUInt64LE() + '.')
    trace('Window shown.')
    if (process.env.JETTO_TEST_ERROR === '1') setImmediate(() => { throw new Error('Test after show') })
  })
  load(main)
  return life.front
}

function begin() {
  const data = dataFolder(process.env)
  const pending = process.platform === 'win32' ? finishSetup(windowsData(process.env), dirname(process.execPath), data) : waitForUpdate(data)
  if (pending === true) process.exit(0)
  const login = startup(data)
  login.follow()
  const here = profile(data)
  app.setPath('userData', here)
  app.setPath('sessionData', here)
  app.setAppUserModelId(appId)
  if (process.platform === 'win32') {
    setActivator(app, existsSync(join(dirname(process.execPath), 'uninstall.exe')))
  }
  if (process.platform === 'linux') app.setDesktopName(appId)
  let lock: number
  const done = turn(dirname(here))
  try {
    // Chromium also says no when it cannot create its own lock. A running Jetto holds both.
    const primary = app.requestSingleInstanceLock()
    // A window in the tray can still have cleanup pending. Only the first instance needs to start repair.
    if (primary && pending) {
      app.releaseSingleInstanceLock()
      pending()
      process.exit(0)
    }
    try { lock = windowLock(data) }
    catch (e) {
      if (!primary && e instanceof WindowInUse) return app.quit()
      throw e
    }
    if (!primary) {
      closeSync(lock)
      throw new StartupError("Jetto can't open its window profile. Check that its lock file can be created.")
    }
  } finally { done() }
  if (drive) {
    trace('Started window ' + process.pid + '.')
    app.commandLine.appendSwitch('remote-debugging-port', '0')
  }
  const microphone = drive && process.env.JETTO_TEST_MICROPHONE === '1'
  if (microphone || fakeMedia) app.commandLine.appendSwitch('use-fake-device-for-media-stream')
  if (microphone) app.commandLine.appendSwitch('mute-audio')
  const words = process.platform === 'darwin' || dictionaries(here, process.resourcesPath)
  log = join(data, 'webview', 'window.log')
  const theme = appearance(here)
  // The user can choose X11 in a Wayland session too.
  const system = app.commandLine.getSwitchValue('ozone-platform')
  if (process.platform === 'linux' && process.env.DISPLAY && (system === 'x11' || (system !== 'wayland' && !process.env.WAYLAND_DISPLAY))) {
    const restore = theme.gtk()
    if (restore) app.once('ready', restore)
  }
  // After this nothing looks for the engine anymore, so the window ends too. A draft typed a moment ago is kept.
  const link = new Link(data, app.getVersion(), problem, error => {
    if (shown) session.defaultSession.flushStorageData()
    if (error instanceof FolderError) void offerFolder(data, error.message)
    else failed(error.message)
  })
  // Another start may arrive before Windows has told us the taskbar colour or before the first paint.
  let visible = !process.argv.includes('--tray'), front: (() => void) | undefined
  app.on('second-instance', (_, args) => {
    if (args.includes('--tray')) { trace('Quiet second start.'); return }
    visible = true
    front?.()
  })
  app.once('quit', () => { link.close(); closeSync(lock) })
  app.on('window-all-closed', () => app.quit())
  // Windows needs its taskbar colour for the saved icon. Ask while Electron is starting.
  void Promise.all([app.whenReady(), lightTaskbar()]).then(([, pale]) => {
    if (ending) return
    spelling(words)
    front = show(data, link, theme, login, pale, visible)
    // While Windows makes the window it can already hand over another start.
    if (visible) front()
  }).catch(unexpected)
}

process.on('uncaughtException', unexpected)
process.on('unhandledRejection', unexpected)
try { begin() }
catch (e) { failed(e instanceof StartupError ? e.message : noAccess) }
