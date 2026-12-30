// JETTO_POS keeps the system desktop untouched. These are the same lines as the Tauri window wrote.
import { appendFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Refusal } from './contract.ts'
import type { Notice } from './news.ts'
import { Sounds } from './sounds.ts'
import { card, Cards, stillHere, tag, toast, words } from './words.ts'

export function outside(data: string, offscreen: boolean) {
  function seen(line: string) {
    if (!offscreen) return false
    try { appendFileSync(join(data, 'outside.txt'), line + '\n', { mode: 0o600 }) }
    catch (e) { throw new Refusal("Jetto can't write in its own folder.", e) }
    return true
  }

  function note(line: string) {
    try { seen(line) } catch { /* The data folder is no longer writable. */ }
  }

  const sounds = new Sounds(data)
  const buttons = new Cards<string>()
  const trayToast = () => toast(stillHere(false), sounds.wanted('tray'))

  function firstClose() {
    try { writeFileSync(join(data, 'closed.once'), '', { flag: 'wx', mode: 0o600 }) }
    catch { return }
    note('still here')
    if (offscreen && process.platform === 'win32') note('tray ' + trayToast())
  }

  function announce(n: Notice) {
    if (!offscreen) return
    if (n.kind === 'over') {
      buttons.takeBack(tag(n.task))
      note('take back ' + n.task)
      return
    }
    const w = words(n)
    if (!w) return
    if (w.buttons.length) buttons.put(n.task, card(w))
    note('tell ' + toast(w, sounds.wanted(n.kind, n.first)))
  }

  return { seen, note, firstClose, announce, sounds, buttons, trayToast }
}
