// The old window wrote this folder. Only the absolute paths change when it travels.
import { cpSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { basename, join, relative } from 'node:path'
import { assert, root, shop, str } from './lib.mjs'

const folder = join(root, 'fixtures/tauri')
const lines = (top, name) => readFileSync(join(folder, name), 'utf8').trim().split('\n')
  .map(line => JSON.parse(line.replace(/"@root\/([^"]+)"/g, (_, path) => str(join(top, path)))))
const events = id => join('chats', id, 'events.jsonl')

function seed({ top, data }) {
  for (const name of readdirSync(folder)) cpSync(join(folder, name), join(data, name), { recursive: true })
  for (const name of ['list.jsonl', ...readdirSync(join(folder, 'chats')).map(events)]) {
    writeFileSync(join(data, name), lines(top, name).map(x => str(x)).join('\n') + '\n')
  }
  for (const name of ['Garden', 'Market', 'Harbour']) shop(join(top, name))
}

function ask(t, cmd, args = {}) {
  return t.run(request => new Promise((resolve, reject) => {
    const off = window.jetto.on('engine', raw => {
      const msg = JSON.parse(raw)
      if (msg.t !== 'reply' || msg.id !== request.id) return
      off()
      if (msg.result.err) reject(new Error(msg.result.err.text))
      else resolve(msg.result.ok)
    })
    window.jetto.send(JSON.stringify(request))
  }), { id: 900_001, cmd, args })
}

export default [
  ['The data folder of the Tauri window opens whole', async t => {
    await t.until('!!document.querySelector(".nav.task")', 'the list of tasks')
    const world = await t.run(() => new Promise(resolve => {
      const off = window.jetto.on('engine', raw => {
        const msg = JSON.parse(raw)
        if (msg.t === 'snapshot') { off(); resolve(msg.snapshot) }
      })
      void window.jetto.call('attach')
    }))
    const list = lines(t.top, 'list.jsonl')
    assert.equal(world.projects.length, 3)
    assert.deepEqual(world.tasks.map(x => x.state).sort(), ['answered', 'done', 'failed', 'merged', 'ready', 'stopped'])
    for (const project of world.projects) assert.deepEqual(project, list.find(x => x.project?.id === project.id).project)
    for (const task of world.tasks) {
      assert.deepEqual(task, list.find(x => x.task?.task.id === task.id).task.task)
      const reply = await ask(t, 'chat.read', { chat: task.chat, before: null, limit: 100 })
      assert.deepEqual(reply.events, lines(t.top, events(task.chat)))
    }
    const chat = world.tasks.find(x => x.state === 'answered')
    const { files } = t.events().find(x => x.chat === chat.chat && x.type === 'message.user').data
    assert.deepEqual(files.map(path => basename(path)), ['notes.txt', 'leaf.png'])
    for (const path of files) assert.deepEqual(readFileSync(path), readFileSync(join(folder, relative(t.data, path))))
    const { on, battery } = (await ask(t, 'awake.read')).awake
    assert.deepEqual({ on, battery }, { on: true, battery: false })
    assert.equal((await ask(t, 'away.read')).waits, true)
    assert.equal(world.autos.length, 1)
    assert.deepEqual(world.autos[0], JSON.parse(readFileSync(join(folder, 'auto/list.json'), 'utf8'))[0].a)
    // From the day after it was recorded, a finished chat stands folded under Earlier.
    const row = `.nav.task[data-key="${chat.id}"]`
    if (!await t.run(`!!document.querySelector('${row}')`)) await t.click('.nav.quiet', 'Earlier')
    await t.click(row)
    await t.until(`[...document.querySelectorAll('[data-chat] .md p')].some(p => p.checkVisibility() && p.innerText === 'The green leaf matches the notes.')`, 'the answer next to the attachments')
    await t.until(`[...document.querySelectorAll('[data-chat] img')].some(i => i.checkVisibility() && i.src.endsWith('/leaf.png') && i.naturalWidth === 8)`, 'the picture from the old window')
  }, { seed }],
]
