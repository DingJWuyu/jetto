// The engine names the task. Only the agent of that task can use these actions.
import type { WebContents } from 'electron'
import { once } from 'node:events'
import { setTimeout as wait } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import type { PageDo, PageSaid } from '../../../../ui/src/protocol.ts'
import { Refusal } from '../contract.ts'
import { known } from '../site.ts'
import type { inspect } from './inspect.ts'
import { files, local, type PageUses } from './rules.ts'
import type { Send, state } from './state.ts'

export async function address(top: string, at: string) {
  at = at.trim()
  const no = 'Only addresses on this computer open here, such as http://localhost:3000, or an html file of the project.'
  if (/^\d{1,5}$/.test(at)) at = 'http://localhost:' + at + '/'
  // A file URL can contain a literal # or ? in its name. Drop the query and fragment before decoding it.
  const parsed = URL.parse(at)
  let file: string | undefined
  if (parsed?.protocol === 'file:' && !parsed.host) {
    try { file = fileURLToPath(parsed) } catch { throw new Refusal(no) }
  }
  const host = at.split(/[/?#:]/, 1)[0]
  const here = host === 'localhost' || host.endsWith('.localhost') || host.startsWith('127.') || host === '0.0.0.0' || at.startsWith('[::1]')
  if (!file && (at.includes('://') || here)) {
    const whole = at.includes('://') ? at : 'http://' + at
    const url = URL.parse(whole.replace('://0.0.0.0', '://localhost'))
    if (!url || !local(url) || files(url)) throw new Refusal(no)
    return { url: url.href }
  }
  // The engine's spelling of the folder can differ from its real path, e.g. /var on a Mac.
  const name = (file ?? at.split(/[?#]/, 1)[0]).replaceAll('\\', '/')
  const prefix = top.replaceAll('\\', '/').replace(/\/?$/, '/')
  const relative = name.startsWith(prefix) ? name.slice(prefix.length) : name
  if (!/\.html?$/i.test(relative)) throw new Refusal(no)
  const path = await known(top, relative.replace(/(^|\/)(?:\.\/)+/g, '$1'), true)
  if (!path) throw new Refusal('There is no such html file in the project.')
  return { path }
}

export const unopened = 'No page is open. Open one first.'

export function no(line: string, text = '', url = ''): PageSaid {
  return { ok: false, line, text, url, picture: null }
}

export type Result = { name?: string; no?: string; page?: string; text?: string } | null

// Only a name can stand in our own line. The engine puts everything else the page says in a fence.
export function done(v: Result) {
  if (v?.no !== undefined) return no(v.no, v.page)
  if (v?.name === undefined) return no("The page doesn't answer. It can show a question that only the user can answer.")
  const name = v.name.trim()
  return name ? '“' + name.replace(/[\p{Cc}<>`“”]/gu, '') + '”' : 'it'
}

export function broken(why: string) {
  switch (why) {
    case 'nobody': return 'Nothing answers at this address. Start the website first.'
    case 'slow': return 'It took too long to answer.'
    case 'cut': return 'The connection was cut off.'
    case 'name': return "This name isn't known on this computer."
    case 'answer': return "What answers there isn't a website."
    default: return 'Something went wrong with this address.'
  }
}

type Place = { url?: string; lineNumber?: number }
type Argument = { value?: unknown; description?: string }
type Message = {
  exceptionDetails?: Place & { text?: string; exception?: Argument }
  entry?: { url?: string; level: string; text: string }
  type?: string; args?: Argument[]; stackTrace?: { callFrames: Place[] }
}

function place({ url, lineNumber }: Place = {}) {
  if (!url) return ''
  return ' (' + url + (lineNumber === undefined ? '' : ':' + (lineNumber + 1)) + ')'
}

function cut(text: string) {
  let end = 0, count = 0
  for (const sign of text) {
    end += sign.length
    if (++count === 1000) break
  }
  return text.slice(0, end)
}

export function console(method: string, v: Message) {
  if (method === 'Runtime.exceptionThrown') {
    const d = v.exceptionDetails, value = d?.exception?.value
    const what = d?.exception?.description ?? (typeof value === 'string' ? value : d?.text ?? 'Something went wrong')
    return 'Error: ' + cut(what) + place(d)
  }
  if (method === 'Runtime.consoleAPICalled' && v.args && ['error', 'warning', 'assert'].includes(v.type ?? '')) {
    const words = v.args.map(({ value, description }) => typeof value === 'string' ? value :
      value == null ? description ?? '' : JSON.stringify(value))
    return (v.type === 'warning' ? 'Warning: ' : 'Error: ') + cut(words.join(' ')) + place(v.stackTrace?.callFrames[0])
  }
  const e = v.entry
  // A missing favicon says little about a site. Chromium asks for one on its own.
  if (method === 'Log.entryAdded' && e && ['error', 'warning'].includes(e.level) && !e.url?.endsWith('/favicon.ico')) {
    return (e.level === 'warning' ? 'Warning: ' : 'Error: ') + cut(e.text) + place(e)
  }
}

const settles = 400, loads = 20_000, keyTime = 70, keysAtOnce = 60, short = 4000
const question = 'The page asks the user something. Only the user can answer that.'
type Now = ReturnType<typeof state>['now']
type View = ReturnType<typeof inspect> & { page: WebContents; uses: PageUses; asks: { untilLogin: AbortSignal }; now: Now; send: Send }

// Both events go to the same document. A sign-in can hold the release until the user answers.
export async function press(signal: AbortSignal, send: (way: 'down' | 'up') => Promise<Result>) {
  const release = () => { void send('up').catch(() => {}) }
  signal.addEventListener('abort', release, { once: true })
  try {
    const down = await send('down')
    if (down?.name === undefined) return down
    await wait(keyTime, undefined, { signal })
  } finally { signal.removeEventListener('abort', release) }
  return send('up')
}

// Wait for the document and its pictures, but still read a page with a picture that never comes.
async function still({ page, now }: View, signal: AbortSignal) {
  const start = performance.now()
  await wait(settles, undefined, { signal })
  while (now().loading) {
    const left = loads - (performance.now() - start)
    if (left <= 0) break
    const clock = new AbortController()
    const timer = setTimeout(() => clock.abort(), left)
    try { await once(page, 'did-stop-loading', { signal: AbortSignal.any([clock.signal, signal]) }) }
    catch { signal.throwIfAborted(); break }
    finally { clearTimeout(timer) }
  }
  if (!now().loading && performance.now() - start > 2 * settles) await wait(settles, undefined, { signal })
  return now()
}

export async function act(what: PageDo, view: View, connection: AbortSignal): Promise<PageSaid> {
  const { untilLogin } = view.asks
  try {
    untilLogin.throwIfAborted()
    return await run(what, view, AbortSignal.any([connection, untilLogin]), untilLogin)
  } catch (error) {
    connection.throwIfAborted()
    if (!untilLogin.aborted) throw error
    const { url } = view.now()
    return no('Now at ' + url + '\n' + question, '', url)
  }
}

async function run(what: PageDo, view: View, signal: AbortSignal, untilLogin: AbortSignal): Promise<PageSaid> {
  const { send, tame, errors, small } = view
  const read = async () => (await tame(signal, 'read'))?.text ?? ''
  let line = what.do === 'open' ? 'Opened.' : ''
  const changes = what.do === 'click' || what.do === 'type' || what.do === 'press'
  if (changes && view.now().url === 'about:blank') return no(unopened)
  const before = changes ? await read() : ''
  if (what.do === 'click' || what.do === 'type') {
    const name = done(await tame(signal, what.do, what.at, what.do === 'type' ? what.text : ''))
    if (typeof name !== 'string') return name
    line = (what.do === 'click' ? 'Clicked ' : 'Typed in ') + name + '.'
  } else if (what.do === 'press') {
    const keys = what.keys.trim().split(/\s+/)
    if (keys.length > keysAtOnce) return no("That's more than " + keysAtOnce + ' keys. Press fewer at once.')
    for (const key of keys) {
      // A disconnect lets the current key go up before stopping the sequence.
      signal.throwIfAborted()
      const sent = done(await tame(untilLogin, 'press', key))
      if (typeof sent !== 'string') return sent
      await wait(keyTime, undefined, { signal })
    }
    line = 'Pressed ' + keys.join(' ') + '.'
  }
  const at = await still(view, signal)
  const { url, file, error } = at
  if (view.uses.stayed) return no("The page has changes that aren't saved, so it stays open. Only the user can leave it.", '', url)
  if (error) return no(broken(error), '', url)
  // A stopped first visit leaves the address bar ready for Load again. An attachment leaves a Save question.
  if (url === 'about:blank') {
    if (what.do !== 'open') return no(unopened)
    // Chromium ends the visit before it announces the download. On a busy computer that took longer than the page has to settle.
    if (!at.asks) {
      const soon = AbortSignal.any([signal, AbortSignal.timeout(3000)])
      try { await once(view.page.session, 'will-download', { signal: soon }) } catch { signal.throwIfAborted() }
    }
    if (!view.now().asks) return no('The visit stopped before the page loaded.')
    return { ok: true, line: 'A download is waiting for the user to choose where to save it.', text: '', url: '', picture: null }
  }
  const lines = await errors(signal)
  if (what.do === 'errors') {
    line = lines.length ? 'What the console has, the oldest first:' : 'The console has no errors.'
    return { ok: true, line, text: lines.join('\n'), url, picture: null }
  }
  let text = ''
  if (what.do === 'open' || what.do === 'read') text = await read()
  else if (changes) {
    const after = await read()
    if (after === before) line += ' The text of the page is the same as before.'
    else if (after.length <= short || (after.length <= short * 2 && [...after].length <= short)) text = after
    else line += ' The page changed. Read it to see how.'
  }
  line = (line + ' Now at ' + url).trim()
  if (at.loading) line += "\nIt's still loading."
  if (at.left) line += "\nThe page wants to go to another site. That doesn't open here."
  if (at.asks) line += '\n' + question
  if (lines.length) line += '\nThe console has ' + (lines.length === 1 ? '1 error or warning' : lines.length + ' errors or warnings') + '.'
  const picture = await small(signal)
  signal.throwIfAborted()
  send({ is: 'agent', url, file })
  return { ok: true, line, text, url, picture }
}
