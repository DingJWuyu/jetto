// JETTO_POS keeps the system desktop untouched. These are the same lines as the Tauri window wrote.
import { appendFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Events } from '../../../ui/src/bridge.ts'
import { Refusal, taskId } from './contract.ts'
import type { Link } from './link.ts'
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

  // The tray, the Mac menus and a click on a notification all go to the window that has the chat.
  function actions(go: (task: string | null, where?: Events['jetto-go']) => void, answer: Link['answer']) {
    return function act(what: string) {
      if (what === 'open|') return go(null)
      if (what === 'new|') return go(null, { new: true })
      if (what === 'settings|') return go(null, { view: { at: 'settings', page: 'look' } })
      const [verb, task, question] = what.split('|')
      if (verb === 'open' && task && question === undefined) {
        if (task.startsWith('auto:') && taskId(task.slice(5))) go(null, { auto: task.slice(5) })
        else if (taskId(task)) go(task, { task })
      } else if ((verb === 'allow' || verb === 'deny') && taskId(task) && question && buttons.chosen(task, what)) {
        answer(task, question, verb)
      }
    }
  }

  return { seen, note, firstClose, announce, sounds, actions, trayToast }
}
