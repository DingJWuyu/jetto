// One set of words and actions for Windows XML and for systems that take the parts separately.
import type { Notice } from './news.ts'

type Button = { label: string; args: string }
type Words = { tag: string; shown: string; open: string; title: string; lines: string[]; buttons: Button[] }
export type Card = Omit<Words, 'lines'> & { body: string }
const answerHere = 'Open Jetto to answer.'

// Windows takes up to 64 characters. Task ids have 26.
export const tag = (task: string) => [...task].slice(0, 64).join('')

export function words(n: Notice): Words | undefined {
  if (n.kind === 'over') return
  const { task, title } = n
  const result: Words = { tag: tag(task), shown: task, open: 'open|' + task, title, lines: [], buttons: [] }
  switch (n.kind) {
    case 'asked': {
      const { parts, step, id } = n.question
      if (!parts.length) return
      result.lines.push(parts[0].title)
      if (n.answers && step) {
        result.lines.push(step.title)
        result.shown = task + '|' + id
        result.buttons = [{ label: 'Allow', args: 'allow|' + result.shown }, { label: 'Decline', args: 'deny|' + result.shown }]
      } else result.lines.push(answerHere)
      break
    }
    case 'done': {
      const { files, added, removed } = n.lines
      const how = n.merges ? 'Ready to merge' : 'Done'
      result.lines.push(files ? `${how}: ${files} ${files === 1 ? 'file' : 'files'}, +${added} -${removed}` : n.by + ' answered')
      break
    }
    case 'failed': result.lines.push('Stopped: ' + n.text); break
    case 'automation': result.lines.push(n.text)
  }
  return result
}

export function stillHere(menuBar: boolean): Words {
  const place = menuBar ? 'menu bar' : 'tray'
  const line = `Jetto keeps running in the ${place}, so agents can go on. To end it, choose Quit there.`
  return { tag: 'closed', shown: 'closed', open: 'open|', title: 'Jetto', lines: [line], buttons: [] }
}

const entities: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }
function xml(text: string) {
  return text.replace(/[&<>"'\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, c => entities[c] ?? '')
}

export function toast(w: Words, loud: boolean) {
  const text = [w.title, ...w.lines].map(line => `<text>${xml(line)}</text>`).join('')
  const actions = w.buttons.map(b =>
    `<action content="${xml(b.label)}" arguments="${xml(b.args)}" activationType="foreground"/>`).join('')
  const audio = loud ? '' : '<audio silent="true"/>'
  return `<toast launch="${xml(w.open)}"><visual><binding template="ToastGeneric">${text}</binding></visual>` +
    (actions ? `<actions>${actions}</actions>` : '') + audio + '</toast>'
}

export function card({ lines, ...rest }: Words): Card {
  return { ...rest, body: lines.join('\n') }
}

export function withoutButtons(c: Card): Card {
  return c.buttons.length ? { ...c, buttons: [], body: c.body + '\n' + answerHere } : c
}

// A title can come from an issue written by anybody. Keep a leading dash out of the options of osascript.
export function notAnOption(text: string) {
  return text.startsWith('-') ? '\u2060' + text : text
}

export function chosen(c: Card, action: string) {
  if (action === 'default') return c.open
  return c.buttons.find(b => b.args === action)?.args
}

// The system may replace a notification, reuse its number or report a late click. Only the current card counts.
export class Cards<Id> {
  private readonly shown = new Map<Id, Card>()

  put(id: Id, c: Card) {
    this.takeBack(c.tag)
    this.shown.set(id, c)
  }

  of(tag: string) {
    for (const [id, c] of this.shown) if (c.tag === tag) return id
  }

  tags() { return [...this.shown.values()].map(c => c.tag) }

  takeBack(tag: string) {
    const id = this.of(tag)
    if (id !== undefined) this.gone(id)
    return id
  }

  gone(id: Id) { this.shown.delete(id) }

  chosen(id: Id, action: string) {
    const current = this.shown.get(id)
    if (!current) return
    const args = chosen(current, action)
    if (args && action !== 'default') this.gone(id)
    return args
  }
}
