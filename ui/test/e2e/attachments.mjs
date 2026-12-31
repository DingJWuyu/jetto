// The real drag passes through Chromium and the isolated preload. A page cannot supply a path.
import { mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { assert, exe, shop, str } from './lib.mjs'
import { answered, drawn, makePng, sees } from './things.mjs'

const rose = [200, 40, 90], sea = [28, 107, 120]
const one = makePng(320, 200, rose), two = makePng(96, 84, sea)
const ready = t => t.until('!!document.querySelector(".start textarea") && !!document.querySelector("button[data-folder]")', 'the new chat')
const selected = t => t.until(`document.querySelector('button[data-folder]')?.ariaLabel === 'Folder: Orchard'`, 'the chosen folder')
const pictures = (t, where, widths) => t.until(`JSON.stringify([...document.querySelectorAll('${where} .chip img')].filter(i => i.checkVisibility()).map(i => i.naturalWidth)) === ${str(str(widths))}`, 'the pictures in ' + where)

export function pretend({ data }) {
  const program = resolve(process.argv[2], 'examples/pretend-acp' + exe)
  writeFileSync(join(data, 'agents.json'), str({ own: [{ id: 'pretend', name: 'Pretend', command: `"${program}"`, on: true }] }))
}

export async function drop(t, files, where = '.start') {
  const at = await t.run(selector => {
    const r = document.querySelector(selector + ' textarea').getBoundingClientRect()
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
  }, where)
  const drag = type => t.main.send('Input.dispatchDragEvent', { type, ...at, data: { items: [], files, dragOperationsMask: 1 } })
  await drag('dragEnter')
  await drag('dragOver')
  if (where.startsWith('[data-col=')) {
    await t.until(`!!document.querySelector('${where}.on')`, 'the chat under the pointer is active')
    await drag('dragOver')
  }
  await t.until(`!!document.querySelector('${where} .box.over textarea[placeholder="Let go to add the file"]')`, 'the hint over this box')
  await t.shot(where === '.chat' ? 'A picture over a separate window' : where !== '.start' ? 'A picture over the other chat' : files.length === 1 ? 'A folder over the box' : 'Pictures over the box')
  await drag('drop')
  await t.until('!document.querySelector(".box.over")', 'the hint is gone')
}

// Check the bytes and the engine's record of which task can read them, after removing the originals.
async function sent(t, sizes, bytes, acp = false) {
  const answer = acp ? 'text,text,image,text,image,text' : 'The pictures came through.'
  await t.say(acp ? 'echo garden' : 'say: The pictures came through.')
  await answered(t, new RegExp(answer), 1)
  await sees(t, answer, '[data-chat] .md p')
  await pictures(t, '[data-chat]', sizes)
  const user = t.events().filter(e => e.type === 'message.user')
  assert.equal(user.length, 1)
  const { task, data: { files } } = user[0]
  assert.equal(files.length, bytes.length)
  for (const [i, file] of files.entries()) {
    assert.deepEqual(readFileSync(file), bytes[i])
    if (i >= sizes.length) continue
    assert.equal(dirname(dirname(file)), join(t.data, 'files'))
    assert.ok(readFileSync(dirname(file) + '.task', 'utf8').split(/\r?\n/).includes(task))
  }
  return files
}

async function saveChat(t) {
  await t.click('button', 'More for this task')
  await t.click('.menu .mi', 'Copy or save')
  await t.click('.menu .mi', 'Save the chat as a file')
}

export default [
  ['Two pictures and a note drop into a message and a folder becomes the project', async t => {
    await ready(t)
    await t.model('Pretend', 'Small one')
    const paths = ['Leaf #1%.PNG', 'Water.png', 'notes.txt'].map(name => join(t.top, name))
    const bytes = [one, two, Buffer.from('Near the garden.')]
    paths.forEach((file, i) => writeFileSync(file, bytes[i]))
    await t.run(() => {
      window.drops = []
      window.jetto.on('dropped', drop => window.drops.push(drop))
      window.jetto.drop([new File(['only bytes'], '/private/file.png')])
    })
    await drop(t, paths)
    await pictures(t, '.box', [320, 96])
    await sees(t, 'notes.txt', '.box .chips')
    assert.equal(await t.run('drops.length'), 1)
    const kept = await t.run('drops[0].files')
    assert.deepEqual(kept.map(p => basename(p)), paths.map(p => basename(p)))
    assert.equal(kept[2], paths[2])
    unlinkSync(paths[0])
    unlinkSync(paths[1])
    const project = shop(join(t.top, 'Orchard'))
    await drop(t, [project])
    await selected(t)
    assert.deepEqual(await t.run('drops[1]'), { folder: project, files: [project] })
    assert.deepEqual(await sent(t, [320, 96], bytes, true), kept)
    assert.equal(await t.run('drops.length'), 2)
    await drawn(t, '[data-chat] .chip img', [rose], 'the first picture in the message', 0.5)
    await drawn(t, '[data-chat] .chip:nth-child(2) img', [sea], 'the second picture in the message', 0.5)
  }, { seed: pretend }],

  ['A drop goes to the chat under the pointer', async t => {
    await ready(t)
    await t.main.send('Emulation.setDeviceMetricsOverride', { width: 1520, height: 850, deviceScaleFactor: 0, mobile: false })
    await t.say('say: First garden.')
    await sees(t, 'First garden.', '[data-chat] .md p')
    const first = await t.task()
    await t.click('aside[aria-label=Tasks] .nav', 'New task')
    await ready(t)
    await t.say('say: Second garden.')
    await sees(t, 'Second garden.', '[data-chat] .md p')
    const second = await t.task()
    const at = await t.run(id => {
      const r = document.querySelector('.nav.task[data-key="' + id + '"]').getBoundingClientRect()
      return [r.left + r.width / 2, r.top + r.height / 2]
    }, first)
    await t.main.right(...at)
    await t.click('.menu .mi', 'Open beside')
    await t.until(`!!document.querySelector('[data-col="${first}"].on') && !!document.querySelector('[data-col="${second}"] textarea')`, 'the two chats')
    const file = join(t.top, 'Rose.png')
    writeFileSync(file, one)
    await drop(t, [file], `[data-col="${second}"]`)
    await pictures(t, `[data-col="${second}"] .box`, [320])
    assert.equal(await t.run(`document.querySelectorAll('[data-col="${first}"] .chip').length`), 0)
  }],

  ['Pick files and save a picture and the whole chat', async t => {
    await ready(t)
    await t.click('button[data-folder]')
    await t.click('.menu .mi', 'Choose a folder')
    await selected(t)
    await t.click('button[data-plus]')
    await t.click('#pmt [role=option]', 'Photos and files')
    await pictures(t, '.box', [320])
    unlinkSync(join(t.top, 'Photo #1.png'))
    await sent(t, [320], [one, Buffer.from('A note to send.')])
    await t.click('[data-chat] .chip button', 'Open Photo')
    await t.until('document.querySelector(".pic-s img")?.naturalWidth === 320', 'the full size picture')
    await t.click('.pic button', 'Save as')
    await sees(t, 'Saved as Blossom.png')
    const dir = join(t.top, 'Export')
    assert.deepEqual(readFileSync(join(dir, 'Blossom.png')), one)
    await t.key('Escape')
    await t.until('!document.querySelector(".pic-s")', 'the chat is back')
    await saveChat(t)
    await sees(t, 'Saved as Garden.md')
    const text = readFileSync(join(dir, 'Garden.md'), 'utf8')
    assert.match(text, /say: The pictures came through\./)
    assert.match(text, /Photo #1\.png/)
    assert.match(text, /notes\.txt/)
    assert.match(text, /\nThe pictures came through\./)
    await saveChat(t)
    await sees(t, "Jetto can't save it there.")
    assert.deepEqual(readdirSync(dir).sort(), ['Blossom.png', 'Garden.md', 'Occupied.md'])
    assert.equal(readFileSync(join(dir, 'Occupied.md', 'old'), 'utf8'), 'safe')
    assert.equal(await t.run(`window.jetto.call('save_as', {name:'../../chosen.txt'})`), join(dir, 'chosen.txt'))
    assert.equal(await t.run(`window.jetto.call('save_text', {name:'../../cancel.md', text:'cancelled'})`), null)
    assert.match(t.w.outside(), /^save Photo #1\.png$/m)
    assert.match(t.w.outside(), /^save cancel\.md$/m)
    const no = await t.run(`window.jetto.call('save_picture', {src:'file:///photo.png'}).catch(e => e)`)
    assert.equal(no.text, "This picture isn't there anymore.")
  }, { seed({ top }) {
    const folder = shop(join(top, 'Orchard')), dir = join(top, 'Export')
    const files = [join(top, 'Photo #1.png'), join(top, 'notes.txt')]
    writeFileSync(files[0], one)
    writeFileSync(files[1], 'A note to send.')
    mkdirSync(join(dir, 'Occupied.md'), { recursive: true })
    writeFileSync(join(dir, 'Occupied.md', 'old'), 'safe')
    writeFileSync(join(dir, 'Garden.md'), 'the previous version')
    const save = ['Blossom.png', 'Garden.md', 'Occupied.md', 'chosen.txt'].map(name => join(dir, name))
    return { JETTO_TEST_DIALOGS: str({ folder, files, save: [...save, null] }) }
  } }],
]
