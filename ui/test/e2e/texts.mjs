// Text of a file that isn't saved yet, while windows and Jetto itself come and go around it.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { assert } from './lib.mjs'
import { answered, chat, open, sees } from './things.mjs'
import { close, closed, detach } from './windows.mjs'

const was = 'First line\n'
const editor = `[...document.querySelectorAll('.ed .cm-line')].map(e => e.innerText.replace(/\\n$/, '')).join('\\n')`
export async function write(t, name, text) {
  await open(t, name)
  // A file with text that isn't saved opens in the editor.
  await t.until(`!!document.querySelector('.ed .cm-content') || !!${t.find('.fp .b', 'Change this file')}`, 'the file')
  if (!await t.run(`!!document.querySelector('.ed .cm-content')`)) await t.click('.fp .b', 'Change this file')
  await t.until(`${editor}.includes('First line')`, 'the editor', 20_000)
  await t.click('.ed .cm-line')
  await t.key('Home')
  await t.main.type(text)
}
export const kept = t => t.run(`new Promise(yes => {
  const file = indexedDB.open('unsaved', 1)
  file.onsuccess = () => {
    const all = file.result.transaction('drafts').objectStore('drafts').getAll()
    all.onsuccess = () => { file.result.close(); yes(all.result.map(d => d.path + ': ' + d.text).sort()) }
  }
})`)
/// Keeps the store busy: a window that goes without waiting for its text loses it, and one that comes back reads it late.
export const busy = (t, ms = 1000) => t.run(`new Promise(yes => {
  const file = indexedDB.open('unsaved', 1)
  file.onsuccess = () => {
    const db = file.result, all = db.transaction('drafts', 'readwrite').objectStore('drafts')
    let end = Date.now() + ${ms}
    window.freeStore = () => { end = 0 }
    const next = () => { yes(); if (Date.now() < end) all.count().onsuccess = next; else db.close() }
    all.count().onsuccess = next
  }
})`)
const names = dir => readdirSync(dir).filter(name => name.endsWith('.txt') || name.startsWith('half'))
/// Half a new name for this file, in a window that is too narrow for the list and the file together.
export async function rename(t, path = 'notes.txt') {
  const row = `!!document.querySelector('.tr[data-path="${path}"]')`
  if (!await t.run(row)) await t.key('p', { ctrl: true })
  await t.until(row, 'the files')
  await t.run(`document.querySelector('.ft-r').focus()`)
  await t.key(path[0])
  await t.key('F2')
  await t.until(`document.activeElement.matches('.tr.naming input')`, 'the box for the name')
  await t.main.type('half a na')
}
/// The page draws the button on Linux. The others have the one of the system, which does the same as this call.
const shut = t => process.platform === 'linux' ? t.click('.win.close') : close(t)

const ends = way => async t => {
  const dir = await chat(t, { 'notes.txt': was, 'plan.txt': was }), id = await t.task()
  await write(t, 'notes.txt', 'Pears. ')
  await t.wait(async () => (await kept(t)).length === 1, 'the text in the store')
  await t.click('.box textarea')
  const a = await detach(t, id)
  await rename(a)
  await t.say('say: Another one.')
  await answered(t, /Another one\./, 2)
  // This text has not come to the store when Jetto ends.
  await write(t, 'plan.txt', 'Plums. ')
  await sees(t, 'Not saved', '.fp header')
  if (way === 'Quit') t.w.control('quit')
  else process.kill(t.w.pid, way)
  await t.wait(() => t.w.exitCode === 0, 'the end of Jetto')
  assert.deepEqual(names(dir), ['notes.txt', 'plan.txt'])
  for (const name of names(dir)) assert.equal(readFileSync(join(dir, name), 'utf8'), was)
  await t.w.again()
  await t.until('!!document.querySelector(".nav.task")', 'the interface')
  assert.deepEqual(await kept(t), ['notes.txt: Pears. First line\n', 'plan.txt: Plums. First line\n'])
}

async function returns(t) {
  const dir = await chat(t, { 'notes.txt': was }), id = await t.task()
  await write(t, 'notes.txt', 'Pears. ')
  await t.click('.box textarea')
  let a = await detach(t, id)
  await write(a, 'notes.txt', 'Plums. ')
  await busy(t)
  await close(a)
  await closed(t, a, id)
  assert.deepEqual(await kept(t), ['notes.txt: Plums. Pears. First line\n'])
  // The main window knew the older text, and its next letter would have written that over the newer one.
  await t.click(`.nav.task[data-key="${id}"]`)
  await write(t, 'notes.txt', 'Figs. ')
  await t.wait(async () => (await kept(t))[0] === 'notes.txt: Figs. Plums. Pears. First line\n', 'all three words')

  // The same when the store is slow and someone opens the chat at once.
  await t.click('.box textarea')
  a = await detach(t, id)
  await write(a, 'notes.txt', 'Limes. ')
  await t.wait(async () => (await kept(t))[0].includes('Limes.'), 'the text from the window')
  await busy(t, 3000)
  await close(a)
  await t.click(`.nav.task[data-key="${id}"]`)
  await write(t, 'notes.txt', 'Nuts. ')
  await t.wait(async () => (await kept(t))[0] === 'notes.txt: Nuts. Limes. Figs. Plums. Pears. First line\n', 'all five words')

  await t.click('.box textarea')
  a = await detach(t, id)
  await rename(a)
  await busy(t)
  await shut(a)
  await closed(t, a, id)
  assert.deepEqual(names(dir), ['half a na.txt'])
  assert.deepEqual(await kept(t), ['half a na.txt: Nuts. Limes. Figs. Plums. Pears. First line\n'])
  assert.equal(readFileSync(join(dir, 'half a na.txt'), 'utf8'), was)

  // A new name straight after the chat came back takes the text along that was written in its window.
  await t.click(`.nav.task[data-key="${id}"]`)
  await write(t, 'half a na.txt', '')
  await t.click('.box textarea')
  a = await detach(t, id)
  await write(a, 'half a na.txt', 'Dates. ')
  await t.wait(async () => (await kept(t))[0].includes('Dates.'), 'the last text from the window')
  await busy(t, 3000)
  await close(a)
  await t.click(`.nav.task[data-key="${id}"]`)
  await t.key('p', { ctrl: true })
  await rename(t, 'half a na.txt')
  await t.main.type('me')
  await t.key('Enter')
  await t.wait(() => names(dir)[0] === 'half a name.txt', 'the new name')
  await t.wait(async () => (await kept(t))[0]?.startsWith('half a name.txt'), 'the text under the new name')
  assert.deepEqual(await kept(t), ['half a name.txt: Dates. Nuts. Limes. Figs. Plums. Pears. First line\n'])
}

export default [
  ...['Quit', ...(process.platform === 'linux' ? ['SIGTERM'] : [])].map(way => [way + ' keeps what you wrote in a file and leaves a half typed name alone', ends(way)]),
  ['A chat window closes only after the text of its files is kept, and the main window goes on from there', returns],
]
