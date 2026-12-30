// The normal archive is built without this switch. A test keeps only its own process ids and milestones, never a message.
import type { NativeImage } from 'electron'
import { dirname, join } from 'node:path'
import { appendFileSync, writeFileSync } from 'node:fs'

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
  let pending = ''
  process.stdin.setEncoding('utf8').on('data', part => {
    const lines = (pending + part).split('\n')
    pending = lines.pop()!
    for (const line of lines) take(line)
  })
}
