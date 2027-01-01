// The normal archive is built without this switch. A test keeps only its own process ids and milestones, never a message.
import type { KeyboardInputEvent, NativeImage, WebContents } from 'electron'
import { dirname, join } from 'node:path'
import { appendFileSync, readFileSync, watch, writeFileSync } from 'node:fs'
import { start } from './process.ts'

declare const TEST_BUILD: boolean
// The hosted sign-in test needs the system's entry, so its private data is under a disposable home instead.
function loginTest() {
  const env = process.env
  if (env.JETTO_TEST_LOGIN !== '1' || env.GITHUB_ACTIONS !== 'true' || env.RUNNER_ENVIRONMENT !== 'github-hosted' || !env.JETTO_TEST_LOG) return false
  const home = join(dirname(env.JETTO_TEST_LOG), 'home')
  return env.HOME === home && (process.platform !== 'win32' || env.LOCALAPPDATA === home)
}

export const drive = typeof TEST_BUILD !== 'undefined' && TEST_BUILD && process.geteuid?.() !== 0 &&
  process.argv.includes('--fake') && (!!process.env.JETTO_DATA || loginTest())
export const fakeMedia = drive && process.env.JETTO_TEST_MEDIA === '1'
export function trace(line: string) {
  if (drive && process.env.JETTO_TEST_LOG) appendFileSync(process.env.JETTO_TEST_LOG, line + '\n')
}

// The Dock and taskbar have no API for reading these icons back. Keep the very images passed to them.
export function keepPicture(name: 'dock' | 'tray' | 'overlay', image: NativeImage | null) {
  if (drive && process.env.JETTO_TEST_LOG) writeFileSync(join(dirname(process.env.JETTO_TEST_LOG), name + '.png'), image?.toPNG() ?? '')
}

// DevTools sends keys straight to the document. sendInputEvent takes the window's shortcut path first.
const targets = new Map<number, WebContents>()
export function driveKeys(page: WebContents) {
  const id = page.id
  targets.set(id, page)
  page.on('did-finish-load', () => {
    if (!page.isDestroyed() && page.getURL() !== 'about:blank') trace('Tab loaded in ' + page.getOSProcessId() + '.')
  })
  page.once('destroyed', () => targets.delete(id))
}

function press(command: string) {
  const { url, keyCode, modifiers } = JSON.parse(command) as KeyboardInputEvent & { url: string }
  const page = [...targets.values()].find(p => !p.isDestroyed() && p.getURL() === url)
  if (!page) return
  page.focus()
  if (page.isDestroyed()) return
  if (keyCode === 'WheelUp' || keyCode === 'WheelDown') {
    const wheelTicksY = keyCode === 'WheelUp' ? 1 : -1
    page.sendInputEvent({ type: 'mouseWheel', modifiers, x: 35, y: 60, deltaY: wheelTicksY * 120, canScroll: true, wheelTicksY })
    return
  }
  for (const type of ['keyDown', 'keyUp'] as const) if (!page.isDestroyed()) page.sendInputEvent({ type, keyCode, modifiers })
}

// The test driver can use Quit even when the renderer is hung. There is no command channel on the page.
export function commands(take: (command: string) => void) {
  if (!drive || !process.env.JETTO_TEST_LOG) return
  // A Windows GUI process can lose its standard input. A single write notice may cover several commands.
  const path = process.env.JETTO_TEST_LOG + '.commands'
  writeFileSync(path, '', { mode: 0o600 })
  let read = 0
  const next = () => {
    const text = readFileSync(path, 'utf8'), end = text.lastIndexOf('\n') + 1
    if (end <= read) return
    const lines = text.slice(read, end - 1).split('\n')
    read = end
    for (const line of lines) {
      if (line.startsWith('key ')) press(line.slice(4))
      else take(line)
    }
  }
  // A Mac can keep quiet about a command that is written while it still tells of the one before.
  watch(path, () => { next(); setTimeout(next, 200) })
}

// The script is a stand-in for the helper. The download is an argument, never a program that this test runs.
export function testHelper(file: string, how: string[]) {
  const script = drive && process.env.JETTO_POS && process.env.JETTO_DATA && process.env.JETTO_TEST_HELPER
  if (script) return start('node', [script, file, ...how], { detached: true, stdio: ['pipe', 'pipe', 'ignore'] })
}
