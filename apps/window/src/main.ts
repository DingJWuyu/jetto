import { app, BrowserWindow, dialog, nativeTheme, protocol, screen, session, shell, systemPreferences, webFrameMain } from 'electron'
import { once } from 'node:events'
import { closeSync, writeSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { appearance } from './appearance.ts'
import { FolderError } from './backup.ts'
import { bridge, ours } from './bridge.ts'
import { clock } from './clock.ts'
import { origin } from './contract.ts'
import { controls } from './controls.ts'
import { dataFolder, noAccess, profile, StartupError } from './data.ts'
import { dialogs } from './dialogs.ts'
import { fileActions } from './file-actions.ts'
import { icons, lightTaskbar } from './icons.ts'
import { lifetime } from './lifetime.ts'
import { Link } from './link.ts'
import { WindowInUse, windowLock } from './locks.ts'
import { logError } from './log.ts'
import { serve } from './page.ts'
import { servePicture } from './pictures.ts'
import { recover } from './recover.ts'
import { place, smallest } from './screen.ts'
import { previews } from './see.ts'
import { startup } from './startup.ts'
import { drive, trace } from './test.ts'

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
app.enableSandbox()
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
  const ses = session.defaultSession
  ses.setSpellCheckerEnabled(false)
  ses.on('will-download', event => event.preventDefault())
  const see = previews(link.folders, app.getAppPath(), !app.commandLine.hasSwitch('no-sandbox'))
  // Only a web page with permission can ask for parts from the internet. It cannot go there itself.
  ses.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] }, (request, done) => {
    const allowed = request.resourceType !== 'mainFrame' && request.resourceType !== 'subFrame' &&
      /^(https|wss):/.test(request.url) && see.internet(request.frame?.url ?? '')
    done({ cancel: !allowed })
  })
  const root = join(app.getAppPath(), 'ui')
  ses.protocol.handle('pic', request => servePicture(link.folders, request))
  ses.protocol.handle('doc', see.serve)
  ses.protocol.handle('run', see.serve)
  ses.protocol.handle('jetto', request => {
    if (drive) {
      // Chromium leaves local protocol requests out of the page's resource timing entries.
      const part = /^jetto:\/\/app\/assets\/(overview|pulls|issues|task-title)-[a-z0-9_-]+\.js$/i.exec(request.url)
      if (part) trace('Read ' + part[1] + '.')
    }
    return serve(root, request)
  })
  const wayland = process.platform === 'linux' && app.commandLine.getSwitchValue('ozone-platform') === 'wayland'
  const atStart = place(data, screen, wayland, position ? { x: +position[1], y: +position[2] } : undefined)
  const win = new BrowserWindow({
    title: 'Jetto', ...atStart.bounds, ...smallest, skipTaskbar: !!position,
    icon: join(app.getAppPath(), process.platform === 'win32' ? 'icon.ico' : 'icon.png'),
    show: false, backgroundColor: theme.dark(nativeTheme.shouldUseDarkColors) ? '#131416' : '#ffffff', titleBarStyle: 'hidden',
    ...(process.platform === 'darwin' ? { trafficLightPosition: { x: 13, y: 12 } } : { frame: false }),
    ...(process.platform === 'win32' && { titleBarOverlay: { color: '#00000000', symbolColor: '#cdd0d6', height: 40 } }),
    webPreferences: {
      preload: join(app.getAppPath(), 'preload.js'), sandbox: true, contextIsolation: true,
      nodeIntegration: false, spellcheck: false, devTools: drive,
    },
  })
  // The native frame is measured during creation. At a fractional display scale, centring it
  // and then moving it can add a few pixels. Apply the corner and size together once it exists.
  if (!wayland && process.platform !== 'darwin') {
    const bounds = win.getBounds(), wanted = atStart.bounds
    if (drive) trace('Requested ' + JSON.stringify(wanted) + ', created ' + JSON.stringify(bounds) + '.')
    if (bounds.width !== wanted.width || bounds.height !== wanted.height) win.setBounds(wanted)
  }
  // The interface can copy a picture. Pasting is a user action and needs no clipboard read permission.
  const copy = (page: Electron.WebContents | null, permission: string, main: boolean) =>
    permission === 'clipboard-sanitized-write' && main && page === win.webContents && page.mainFrame.origin === origin
  ses.setPermissionRequestHandler((page, permission, answer, details) => answer(copy(page, permission, details.isMainFrame)))
  ses.setPermissionCheckHandler((page, permission, _, details) => copy(page, permission, details.isMainFrame))
  win.webContents.on('will-attach-webview', event => event.preventDefault())
  win.webContents.on('will-frame-navigate', event => {
    if (!event.isMainFrame && !see.frame(event.url, event.initiator?.url ?? '')) event.preventDefault()
  })
  if (drive) win.webContents.on('did-frame-navigate', (_, url, _code, _status, main, processId, routingId) => {
    if (main || !url.startsWith('run://')) return
    const frame = webFrameMain.fromId(processId, routingId)
    if (frame) trace('Scripted preview in ' + frame.osProcessId + '.')
  })
  const life = lifetime(win, data, link, !!position, visible, () => {
    const save = atStart.remember(win)
    if (atStart.large) win.maximize()
    return save
  }, () => {
    // The page can still send a word while its window is taken down. Nothing that goes wrong from here on is worth a message:
    // it would keep a Jetto without a window waiting for someone to close it.
    ending = true
    if (drive && process.env.JETTO_TEST_ERROR === 'end') process.nextTick(() => { throw new Error('Test while ending') })
  })
  const page = recover(win, link, present, failed, !!position)
  function remember(choice: Parameters<typeof theme.remember>[0]) {
    const system = theme.remember(choice)
    if (system && nativeTheme.shouldUseDarkColors !== (system === 'dark')) nativeTheme.themeSource = system
  }
  bridge(win, data, link, {
    came_back: page.came_back, updates: life.updates, startup: login.on,
    set_startup(args) {
      if (!args || typeof args !== 'object' || !('on' in args) || typeof args.on !== 'boolean') throw new Error()
      return login.set(args.on)
    },
    ...dialogs(win, link.folders, !!position),
    ...fileActions(win.webContents, link.folders, !!position),
    see_file: see.see_file, see_page: see.see_page,
    browser: app.commandLine.hasSwitch('no-sandbox') ? undefined :
      args => import('./tab/tab.ts').then(m => m.browser(win, link.folders, !!position, args)),
    ...controls(win, remember, () => screen.getCursorScreenPoint(), atStart.size),
    clock_hours: () => clock(systemPreferences), app_icon: icons(win, data, pale, life.colour),
  })
  const firstPaint = once(win, 'ready-to-show').then(() => trace('First paint.'))
  win.webContents.ipc.on('screen', async (event, composer: unknown, corner: unknown) => {
    if (shown || ending || !ours(win.webContents, event)) return
    if (drive && typeof composer === 'number') trace('Composer ready at ' + composer + ' ms.')
    atStart.align(win, corner)
    if (drive && corner) trace('Outer corner ' + JSON.stringify(corner) + ', aligned ' + JSON.stringify(win.getBounds()) + '.')
    await present()
  })
  let crashed = false
  appear = present
  async function present() {
    if (shown || ending || win.isDestroyed()) return
    // Ask the compositor for a frame after the first screen has arrived. Animation frames can take
    // a second each in a hidden window. One pixel is enough and nothing from the picture is kept.
    // On Wayland there is no surface to capture until the compositor configures the shown window.
    if (!wayland) {
      await firstPaint
      const page = win.webContents, pid = page.getOSProcessId()
      try {
        // Chromium rejects the picture of a page that stops only now and then, so the test does both.
        if (drive && process.env.JETTO_TEST_CRASH === 'paint' && !crashed) {
          crashed = true
          process.kill(pid, 'SIGKILL')
          throw new Error('The page stopped.')
        }
        await page.capturePage({ x: 0, y: 0, width: 1, height: 1 })
      } catch {
        // The page can stop while it is drawn. Then the next one shows the window, and it needs a moment to be heard of.
        await wait(1000)
        if (win.isDestroyed() || page.isCrashed() || page.getOSProcessId() !== pid) return
      }
    }
    if (shown || ending || win.isDestroyed()) return
    trace(wayland ? 'Page ready for Wayland.' : 'Page painted.')
    shown = true
    life.ready()
  }
  win.webContents.on('preload-error', () => failed("Jetto can't open its page."))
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
  void page.start()
  return life.front
}

function begin() {
  const data = dataFolder(process.env), login = startup(data)
  login.follow()
  const here = profile(data)
  app.setPath('userData', here)
  app.setPath('sessionData', here)
  app.setAppUserModelId('dev.jetto.desktop')
  if (process.platform === 'linux') app.setDesktopName('dev.jetto.desktop')
  // Chromium also says no when it cannot create its own lock. A running Jetto holds both.
  const primary = app.requestSingleInstanceLock()
  let lock: number
  try { lock = windowLock(data) }
  catch (e) {
    if (!primary && e instanceof WindowInUse) return app.quit()
    throw e
  }
  if (!primary) {
    closeSync(lock)
    throw new StartupError("Jetto can't open its window profile. Check that its lock file can be created.")
  }
  if (drive) app.commandLine.appendSwitch('remote-debugging-port', '0')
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
    if (!ending) front = show(data, link, theme, login, pale, visible)
  }).catch(unexpected)
}

process.on('uncaughtException', unexpected)
process.on('unhandledRejection', unexpected)
try { begin() }
catch (e) { failed(e instanceof StartupError ? e.message : noAccess) }
