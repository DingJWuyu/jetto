// JETTO_POS keeps the system desktop untouched. These are the same lines as the Tauri window wrote.
import { appendFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { read } from './save.ts'

export function outside(data: string, offscreen: boolean) {
  function note(line: string) {
    if (!offscreen) return
    try { appendFileSync(join(data, 'outside.txt'), line + '\n', { mode: 0o600 }) }
    catch { /* The data folder is no longer writable. */ }
  }

  function firstClose() {
    try { writeFileSync(join(data, 'closed.once'), '', { flag: 'wx', mode: 0o600 }) }
    catch { return }
    note('still here')
    if (offscreen && process.platform === 'win32') {
      let sound = false
      try {
        const choices = JSON.parse(read(join(data, 'notification-sounds'))!.toString())
        sound = choices.enabled === true && choices.tray === true
      } catch { /* Sounds start off. */ }
      const line = 'Jetto keeps running in the tray, so agents can go on. To end it, choose Quit there.'
      const audio = sound ? '' : '<audio silent="true"/>'
      note('tray <toast launch="open|"><visual><binding template="ToastGeneric"><text>Jetto</text><text>' +
        line + '</text></binding></visual>' + audio + '</toast>')
    }
  }

  return { note, firstClose }
}
