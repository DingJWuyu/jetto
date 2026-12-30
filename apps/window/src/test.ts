// The normal archive is built without this switch. A test keeps only its own process ids and milestones, never a message.
import type { NativeImage } from 'electron'
import { dirname, join } from 'node:path'
import { appendFileSync, readFileSync, watch, writeFileSync } from 'node:fs'

declare const TEST_BUILD: boolean
export const drive = typeof TEST_BUILD !== 'undefined' && TEST_BUILD && !!process.env.JETTO_DATA && process.argv.includes('--fake')
export function trace(line: string) {
  if (drive && process.env.JETTO_TEST_LOG) appendFileSync(process.env.JETTO_TEST_LOG, line + '\n')
}

// The Dock has no API for reading a custom icon back. Keep the very image passed to it.
export function dockPicture(image: NativeImage) {
  if (drive && process.env.JETTO_TEST_LOG) writeFileSync(join(dirname(process.env.JETTO_TEST_LOG), 'dock.png'), image.toPNG())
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
    for (const line of lines) take(line)
  }
  // A Mac can keep quiet about a command that is written while it still tells of the one before.
  watch(path, () => { next(); setTimeout(next, 200) })
}
