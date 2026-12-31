// The unpacked Electron window, its own profile and the unmodified engine.
import { chmodSync, closeSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { open } from '../../../apps/window/src/pipe.ts'
import { frame } from '../../../apps/window/src/frames.ts'
import { engineLives, windowLock } from '../../../apps/window/src/locks.ts'
import { withWindow } from '../window/kit.mjs'
import { assert, fact, helpers, str, windows } from './lib.mjs'

const box = 'textarea[aria-label="New chat"]'
const ready = async (t, openings = 1) => {
  await t.until(`document.querySelector('.start h1')?.innerText === 'What do you want to work on?'`, 'the start screen')
  await t.until(`document.activeElement === document.querySelector('${box}') && document.activeElement?.checkVisibility() && !document.activeElement.disabled`, 'the box ready for typing')
  await t.until(`!!document.querySelector('.fr') && !!document.querySelector('button[data-folder]')`, 'the agents and folder choice')
  await t.wait(() => {
    const paints = t.w.outside().match(/^(First paint|Page painted|Window shown)\.$/gm)
    return paints?.join('\n') === Array(openings).fill('First paint.\nPage painted.\nWindow shown.').join('\n')
  }, 'the current window shown after the first screen was painted')
}

async function answer(t, word) {
  const line = `The test agent found ${word} in the garden.`
  await t.main.type('say: ' + line)
  await t.until(`document.activeElement.value === ${str('say: ' + line)}`, 'the message as typed')
  await t.key('Enter')
  // Look in the agent's answer, never the user's bubble, title, sidebar or event file.
  await t.until(`[...document.querySelectorAll('[data-chat] .md p')].some(p => {
    const r = p.getBoundingClientRect()
    return p.innerText === ${str(line)} && p.checkVisibility({ opacityProperty: true, visibilityProperty: true }) &&
      r.width > 0 && r.height > 0 && p.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
  })`, 'the whole answer on screen', 40_000)
  await t.until(`!!document.querySelector('.title h1') && !!document.querySelector('.nav.task.on') && !document.querySelector('.start, button.send.stop')`, 'the open chat at rest')
}

export default [
  ['Electron opens ready to type and answers', async t => {
    await ready(t)
    assert.ok(await t.run(`!document.querySelector('.title h1, .nav.task')`))
    assert.equal(JSON.parse(readFileSync(join(t.data, 'format.json'), 'utf8')).format, 2)
    assert.deepEqual(readdirSync(t.top).filter(f => f.startsWith('data-backup')), [])
    for (const file of ['engine.address', 'engine.lock', 'window.lock', 'webview/chromium']) assert.ok(existsSync(join(t.data, file)), file)
    assert.ok(engineLives(t.data))
    assert.throws(() => closeSync(windowLock(t.data)), 'another process cannot take the window lock')
    assert.doesNotMatch(t.w.outside(), /doesn't answer|backup/i)
    await t.shot('Ready to type')
    await answer(t, 'snowdrops')
    await t.until('document.documentElement.hasAttribute("data-parts") && !!document.querySelector(".chat .box textarea")', 'all screens and the follow-up box')
    const launch = t.w.outside()
    assert.match(launch, /Read task-title\./, 'the task title loads separately')
    const readyAt = /Composer ready at (\d+) ms\./.exec(launch)
    assert.ok(readyAt && Number(readyAt[1]) > 0, launch)
    for (const part of ['overview', 'pulls', 'issues']) {
      assert.ok(launch.indexOf('Read ' + part + '.') > readyAt.index, part + ' waits for a usable composer: ' + launch)
    }
    assert.equal(launch.match(/^Start a task\.$/gm)?.length, 1, 'just one task.start over the bridge')
    assert.equal(t.events().filter(e => e.type === 'message.user').length, 1, 'one message reached the engine')
    assert.equal(t.events().filter(e => e.type === 'message.agent').length, 1, 'one answer')
    fact('The renderer had a usable composer after ' + readyAt[1] + ' ms. Optional screens came later.')
    assert.equal(t.w.engines().length, 1)
    assert.equal(t.w.started().length, 1)
  }],

  ['Electron finds the running engine', async t => {
    await ready(t)
    const [first] = t.w.engines()
    assert.ok(first)
    await t.run(() => localStorage.setItem('restart', 'first'))
    // The first window can still be drawing the icon and reading files in the background.
    assert.equal(t.w.tryStart(), 0, 'a simultaneous second window ends')
    assert.equal(t.w.second(), '', 'a second start stays quiet')
    assert.equal(await t.w.pages(), 1)
    // The engine already holds its lock, but a starting window may have to wait for its address.
    const address = join(t.data, 'engine.address'), held = join(t.data, 'held')
    renameSync(address, held)
    try {
      await t.w.again({ end: true })
      await t.wait(() => t.w.outside().split('First paint.').length === 3, 'the second window while the address is missing')
      assert.equal(t.w.outside().split('Window shown.').length, 2, 'the second window is still hidden')
    } finally { renameSync(held, address) }
    await ready(t, 2)
    assert.equal(await t.run('localStorage.getItem("restart")'), 'first')
    await answer(t, 'bluebells')
    assert.deepEqual(t.w.started(), [first], 'no second start')
    assert.deepEqual(t.w.engines(), [first], 'the same engine still works')
  }],

  ['Electron reconnects when the engine ends during startup', async t => {
    await ready(t)
    const [first] = t.w.engines()
    assert.ok(first)
    // Ask for a normal stop after the new window's hello, while it is still loading the page.
    const control = await open(t.data)
    assert.ok(control && typeof control !== 'string')
    try {
      const stop = async () => {
        await t.wait(() => t.w.outside().split('Engine connected.').length === 3, 'the early hello in the second window')
        assert.equal(t.w.outside().split('Window shown.').length, 2, 'the new window is still hidden')
        control.socket.write(frame(JSON.stringify({ id: 1, cmd: 'engine.stop', args: {} })))
        for await (const json of control.incoming) {
          const message = JSON.parse(json)
          if (message.t === 'reply' && message.id === 1) {
            assert.equal(message.result.ok?.is, 'done')
            return
          }
        }
        assert.fail('The engine did not agree to stop.')
      }
      await Promise.all([t.w.again({ end: true }), stop()])
    } finally { control.socket.destroy() }
    await t.wait(() => t.w.started().length === 2, 'one replacement engine')
    await ready(t, 2)
    await answer(t, 'buttercups')
    const [original, replacement] = t.w.started()
    assert.equal(original, first)
    assert.notEqual(replacement, first)
    assert.deepEqual(t.w.engines(), [replacement])
    assert.equal(t.w.started().length, 2)
  }],

  ['Electron keeps two data folders and their drafts apart', async t => {
    await ready(t)
    await t.main.type('A draft about a red kite')
    await t.run(() => localStorage.setItem('profile-check', 'red'))
    await withWindow(() => '', async other => {
      const second = helpers(other)
      await ready(second)
      assert.notEqual(t.w.pid, other.pid)
      assert.notEqual(t.w.engines()[0], other.engines()[0])
      assert.equal(await second.run('localStorage.getItem("profile-check")'), null)
      assert.equal(await second.run('document.activeElement.value'), '')
      await second.main.type('A draft about a green kite')
      await second.run(() => localStorage.setItem('profile-check', 'green'))
      for (const one of [t, second]) {
        await one.run('window.jetto.call("window", {do: "close"})')
        await one.wait(() => one.w.outside().includes('Window hidden.'), 'the hidden window of this folder')
      }
      for (const [one, colour] of [[t, 'red'], [second, 'green']]) {
        assert.equal(one.w.tryStart(), 0)
        await one.wait(() => one.w.outside().includes('Window back.'), 'the right window came back')
        if (one === t) assert.ok(!other.outside().includes('Window back.'), 'the other folder stays hidden')
        assert.equal(await one.run('location.href'), 'jetto://app/')
        assert.equal(await one.run('window.jetto.call("data_folder")'), one.data)
        assert.equal(await one.run('localStorage.getItem("profile-check")'), colour)
        await one.until(`JSON.parse(localStorage.getItem('draft:new')) === ${str('A draft about a ' + colour + ' kite')}`, 'the saved draft of this folder')
        await one.until(`document.querySelector('${box}')?.value === ${str('A draft about a ' + colour + ' kite')}`, 'the draft of this folder')
        await one.shot('The ' + colour + ' draft')
        assert.deepEqual(await one.main.wrong(), [])
      }
    })
  }],

  ['Electron says why a data folder cannot be opened', async t => {
    await ready(t)
    const file = join(t.top, 'file')
    writeFileSync(file, 'keep')
    assert.equal(t.w.tryStart(file), 1)
    assert.match(t.w.outside(), /Jetto can't open (its|a private) data folder/)
    assert.equal(readFileSync(file, 'utf8'), 'keep')
    if (windows) {
      const busy = join(t.top, 'busy')
      mkdirSync(busy)
      const lock = windowLock(busy), before = t.w.outside().length
      try {
        assert.equal(t.w.tryStart(busy), 1)
        assert.match(t.w.outside().slice(before), /Jetto can't open its data folder/)
      } finally { closeSync(lock) }
      const path = join(busy, 'window.lock'), next = t.w.outside().length
      chmodSync(path, 0o444)
      try {
        assert.equal(t.w.tryStart(busy), 1)
        assert.match(t.w.outside().slice(next), /Jetto can't open its data folder. Check your permissions/)
      } finally { chmodSync(path, 0o600) }
    } else {
      const shared = join(t.top, 'shared')
      mkdirSync(shared)
      for (const mode of [0o777, 0o500]) {
        chmodSync(shared, mode)
        const before = t.w.outside().length
        assert.equal(t.w.tryStart(shared), 1)
        const message = t.w.outside().slice(before)
        assert.match(message, /Jetto can't open a private data folder/)
        assert.match(message, mode === 0o777 ? /without shared files or links/ : /permission to read and write/)
        assert.deepEqual(readdirSync(shared), [])
      }
    }
    assert.equal(t.w.started().length, 1)
  }],

  ['Electron explains an unusable window profile', async t => {
    await ready(t)
    const folder = join(t.top, 'another'), store = join(folder, 'webview', 'chromium')
    mkdirSync(folder, { mode: 0o700 })
    mkdirSync(join(folder, 'webview'), { mode: 0o700 })
    const start = reason => {
      const before = t.w.outside().length
      assert.equal(t.w.tryStart(folder), 1)
      const message = t.w.outside().slice(before)
      assert.match(message, /Jetto can't open its window profile/)
      assert.match(message, reason)
    }
    if (windows) {
      writeFileSync(store, 'keep')
      start(/file or link/)
      assert.equal(readFileSync(store, 'utf8'), 'keep')
    } else {
      mkdirSync(store, { mode: 0o700 })
      chmodSync(store, 0o500)
      try { start(/permission to read and write/) } finally { chmodSync(store, 0o700) }
      const lock = join(store, 'SingletonLock')
      writeFileSync(lock, 'keep')
      start(/lock file/)
      assert.equal(readFileSync(lock, 'utf8'), 'keep')
    }
    assert.equal(t.w.started().length, 1)
  }],

  ['Electron reports an engine that refuses the data folder', async t => {
    await ready(t)
    const folder = join(t.top, 'newer')
    mkdirSync(folder, { mode: 0o700 })
    const marker = join(folder, 'format.json'), future = JSON.stringify({ format: 999, by: '99.0.0' })
    writeFileSync(marker, future)
    const before = t.w.outside().length
    assert.equal(t.w.tryStart(folder), 1)
    assert.match(t.w.outside().slice(before), /Your chats were last used by Jetto 99.0.0, and this is the older version/)
    assert.equal(t.w.started().length, 1, 'the window checks before starting any engine')
    assert.equal(readFileSync(marker, 'utf8'), future)

    // A different refusal from the engine itself. The store needs to create a file here.
    const blocked = join(t.top, 'blocked'), offset = t.w.outside().length
    mkdirSync(blocked, { mode: 0o700 })
    mkdirSync(join(blocked, 'lock'))
    assert.equal(t.w.tryStart(blocked), 1)
    assert.match(t.w.outside().slice(offset), /Jetto's engine couldn't start/)
    assert.equal(t.w.started().length, 2, 'one failed start, without a loop')
  }],

  ['Electron gives the bridge only to its own page', async t => {
    await ready(t)
    assert.deepEqual(await t.run('Object.keys(window.jetto).sort()'), ['call', 'can', 'drop', 'on', 'send'])
    assert.deepEqual(await t.run('[typeof require, typeof process, typeof window.ipcRenderer, typeof window.__TAURI_INTERNALS__]'), Array(4).fill('undefined'))
    assert.equal(await t.run('origin'), 'jetto://app')
    assert.equal(await t.run('window.jetto.call("startup")'), false)
    const refused = await t.run(async () => {
      const b = window.jetto, no = []
      for (const f of [() => b.call('constructor'), () => b.call('save_text', { name: null }), () => b.on('other', () => {}),
        () => b.send(JSON.stringify({ id: 2 ** 50, cmd: 'git.check', args: {} }))]) {
        try { await f(); no.push(false) } catch (e) { no.push(e?.text ?? String(e)) }
      }
      return no
    })
    assert.match(refused[0], /not available/)
    assert.match(refused[1], /not available/)
    assert.match(refused[2], /not available/)
    assert.match(refused[3], /can't send/)
    await t.run(() => {
      const frame = document.createElement('iframe')
      frame.sandbox = 'allow-scripts'
      frame.srcdoc = '<p>This is a frame.</p>'
      document.body.append(frame)
    })
    assert.deepEqual(await t.main.frame('about:srcdoc', '[document.body.innerText, typeof window.jetto, typeof require, typeof process]'),
      ['This is a frame.', 'undefined', 'undefined', 'undefined'])
    await t.run(() => document.querySelector('iframe').remove())
  }],
]
