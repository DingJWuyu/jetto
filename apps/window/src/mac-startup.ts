// launchd reads the file at the next sign-in. AbandonProcessGroup lets the engine and agents outlive the window.
import { lstatSync, mkdirSync, readFileSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { replace } from './save.ts'
import type { Entry } from './startup.ts'

const head = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>Label</key>
	<string>dev.jetto.desktop</string>
	<key>AssociatedBundleIdentifiers</key>
	<string>dev.jetto.desktop</string>
	<key>ProgramArguments</key>
	<array>
		<string>`
const tail = `</string>
		<string>--tray</string>
	</array>
	<key>RunAtLoad</key>
	<true/>
	<key>ProcessType</key>
	<string>Interactive</string>
	<key>LimitLoadToSessionType</key>
	<string>Aqua</string>
	<key>AbandonProcessGroup</key>
	<true/>
</dict>
</plist>
`

const escape = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
const plain = (text: string) => text.replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&')
const program = (line: string) => /^"(\/[^"\p{Cc}]*)" --tray$/u.exec(line)?.[1]

// A disk image and the temporary folder that macOS gives a downloaded app can both disappear.
export function stays(exe: string) {
  return !exe.startsWith('/Volumes/') && !exe.split('/').includes('AppTranslocation')
}

export function launchAgent(home: string): Entry {
  const folder = join(home, 'Library/LaunchAgents'), file = join(folder, 'dev.jetto.desktop.plist')
  function read() {
    const info = lstatSync(file, { throwIfNoEntry: false })
    if (!info?.isFile()) return
    const text = readFileSync(file, 'utf8')
    if (!text.startsWith(head) || !text.endsWith(tail)) return
    const path = plain(text.slice(head.length, -tail.length))
    const line = `"${path}" --tray`
    if (program(line) && head + escape(path) + tail === text) return line
  }
  function keep(line?: string) {
    const old = read()
    if (line === undefined) {
      if (old) unlinkSync(file)
      return
    }
    const path = program(line)
    if (!path) throw new Error('The program folder name can’t be used here.')
    if (!old && lstatSync(file, { throwIfNoEntry: false })) throw new Error('Another file with the name of Jetto is already in Library/LaunchAgents.')
    mkdirSync(folder, { recursive: true })
    if (!replace(file, head + escape(path) + tail, true)) throw new Error('Cannot save the launch agent.')
  }
  return { read, keep, follows: true }
}
