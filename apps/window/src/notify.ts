import timers from 'node:timers/promises'
import { start } from './process.ts'
import { drive, trace } from './test.ts'
import { type Card, notAnOption, withoutButtons } from './words.ts'

export interface Notifications {
  show(card: Card, loud: boolean): void
  take(tag: string): void
  clear(): void | Promise<void>
}

export type Act = (what: string) => void
export type Native = typeof Electron.Notification

// A missing desktop or a stalled service must not hold up the end of a session.
export async function withdraw(desktop?: Notifications) {
  try {
    const cleared = desktop?.clear()
    if (cleared) await Promise.race([cleared, timers.setTimeout(1000)])
  } catch { /* The desktop may already be gone. */ }
}

// Only a copy outside a Mac bundle or a Linux desktop without a service comes here.
// A title from a stranger is data, even when it starts with an option of the program.
export function plainly(sound: () => void): Notifications['show'] {
  const mac = process.platform === 'darwin'
  const program = mac ? (drive ? 'osascript' : '/usr/bin/osascript') : 'notify-send'
  const options = mac
    ? ['-e', 'on run argv', '-e', 'display notification (item 2 of argv) with title (item 1 of argv)', '-e', 'end run']
    : ['--app-name=Jetto', '--']
  return (card, loud) => {
    const { title, body } = withoutButtons(card)
    const args = [...options, ...[title, body].map(text => notAnOption(text.replaceAll('\0', '')))]
    let child
    try { child = start(program, args, { stdio: 'ignore' }) }
    catch { return } // The system can refuse the arguments before it starts a process.
    child.once('error', () => { /* The program is optional. */ })
    child.once('spawn', () => {
      if (drive) trace('Plain notification via ' + program + '.')
      if (loud) sound()
    })
  }
}
