import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { WebContents } from 'electron'
import { origin } from '../src/contract.ts'
import { Drafts } from '../src/drafts.ts'

function page() {
  const sent: number[] = [], names: string[] = []
  const web = {
    mainFrame: { origin, url: origin + '/' }, isDestroyed: () => false, isCrashed: () => false,
    send: (name: string, n: number) => { names.push(name); sent.push(n) },
  } as unknown as WebContents
  return { web, sent, names }
}
const typed = (probe: number, saving?: boolean) => ({ do: 'typed', probe, any: true, now: true, saving })

test('quit needs a fresh answer from every page, even after the main window has saved', async () => {
  const main = page(), chat = page(), other = page()
  const drafts = new Drafts(() => [main.web, chat.web])
  const first = drafts.check()
  drafts.reply(main.web, typed(1))
  drafts.reply(main.web, typed(1, true))
  drafts.reply(other.web, typed(1))
  drafts.reply(chat.web, typed(1, true))
  assert.equal(await first, 'saving')
  const second = drafts.check()
  drafts.reply(chat.web, typed(1, true))
  drafts.reply(main.web, typed(2))
  drafts.reply(chat.web, typed(2))
  assert.equal(await second, 'saved')
  assert.deepEqual(main.sent, [1, 2])
  assert.deepEqual(main.sent, chat.sent)
  const merged = drafts.ask()
  drafts.reply(chat.web, { ...typed(3), any: false, saving: true })
  drafts.reply(main.web, { ...typed(3), now: false })
  assert.deepEqual(await merged, { any: true, now: true, saving: true })
})

test('only the last question tells a page to take no more input', async () => {
  const { web, names } = page(), drafts = new Drafts(() => [web])
  for (const [n, last] of [[1, false], [2, true]] as const) {
    const answer = drafts.ask(1000, last)
    drafts.reply(web, typed(n))
    assert.ok(await answer)
  }
  assert.deepEqual(names, ['updates-typed', 'updates-last'])
})

test('a check that begins later leaves the one before it alone, and each needs its own answer', async () => {
  const { web } = page(), drafts = new Drafts(() => [web])
  let ended = false
  const signal = drafts.ask(1000).then(saved => { ended = true; return saved })
  const quit = drafts.check()
  drafts.reply(web, typed(2, true))
  assert.equal(await quit, 'saving')
  assert.equal(ended, false)
  drafts.reply(web, typed(1))
  assert.deepEqual(await signal, { any: true, now: true, saving: false })
})

test('a changed set of pages and a timeout are unknown. No windows can leave', async () => {
  const a = page(), b = page()
  const pages = [a.web], drafts = new Drafts(() => pages)
  const first = drafts.check()
  const next = drafts.check()
  drafts.reply(a.web, typed(1))
  assert.equal(await first, 'saved')
  pages[0] = b.web
  drafts.reply(a.web, typed(2))
  assert.equal(await next, 'unknown')
  assert.equal(await drafts.ask(5), undefined)
  pages.length = 0
  assert.equal(await drafts.check(), 'saved')
})

test('a missing saving flag means false, and only booleans can confirm a save', async () => {
  const { web } = page(), drafts = new Drafts(() => [web])
  const result = drafts.check()
  for (const bad of [null, {}, { ...typed(1), saving: null }, { ...typed(1), now: 'false' }, typed(-1), typed(2 ** 32)]) {
    assert.throws(() => drafts.reply(web, bad))
  }
  drafts.reply(web, { do: 'typed', probe: 1, any: true, now: false })
  assert.equal(await result, 'saved')
})

test('Quit hears one file name, while a message still being saved in any window takes precedence', async () => {
  const main = page(), chat = page(), drafts = new Drafts(() => [main.web, chat.web])
  const first = drafts.check()
  for (const file of [null, true, '', 'x'.repeat(256), 'two\nlines']) {
    assert.throws(() => drafts.reply(main.web, { ...typed(1), file }))
  }
  drafts.reply(main.web, { ...typed(1), file: 'notes.txt' })
  drafts.reply(chat.web, { ...typed(1), file: 'plan.txt' })
  assert.deepEqual(await first, { file: 'notes.txt' })
  const second = drafts.check()
  drafts.reply(chat.web, typed(2, true))
  drafts.reply(main.web, { ...typed(2), file: 'notes.txt' })
  assert.equal(await second, 'saving')
})

test('a page that has just crashed leaves the question to the others', async () => {
  const { web, names } = page()
  const crashed = { isDestroyed: () => false, isCrashed: () => false, get mainFrame() { throw new Error('No frame') } } as unknown as WebContents
  const drafts = new Drafts(() => [crashed, web])
  assert.equal(await drafts.ask(1, true), undefined)
  drafts.thaw()
  assert.deepEqual(names, ['updates-last', 'updates-thaw'])
})

test('a closed page or a failed send during thaw cannot leave another page frozen', async () => {
  const main = page(), chat = page(), gone = page()
  const pages = [chat.web, gone.web, main.web], drafts = new Drafts(() => pages)
  const last = drafts.check(true)
  drafts.reply(chat.web, typed(1))
  drafts.reply(gone.web, typed(1))
  pages.splice(1, 1)
  drafts.reply(main.web, typed(1))
  assert.equal(await last, 'unknown')
  chat.web.send = () => { throw new Error('Page closed') }
  drafts.thaw()
  assert.deepEqual(main.names, ['updates-last', 'updates-thaw'])
})
