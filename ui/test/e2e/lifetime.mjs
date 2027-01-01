// The commands go to the main process, so Quit and the user's answer also work with a frozen page.
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { desktop, mac, win32 } from '../window/desktop.mjs'
import { engineLives, turn } from '../../../apps/window/src/locks.ts'
import { crash } from './crash.mjs'
import { assert, fact, shop, sleep, str, windows } from './lib.mjs'

const draft = 'Three pears, 三个苹果 and a plum'
const said = 'The last apple is green.'
const line = (t, text) => t.w.outside().split('\n').filter(s => s === text).length
const hear = (t, text, n = 1) => t.wait(() => line(t, text) === n, text)
// Until the window has been shown, Quit ends at once and asks nobody. Nobody can have typed by then, except a test.
const ready = async t => {
  await t.until('!!document.querySelector(".start textarea")', 'the composer')
  await t.wait(() => t.w.outside().split('Started window').at(-1).includes('Window shown.'), 'the window on the screen')
}
const close = t => t.run('window.jetto.call("window", { do: "close" })')
const waitForExit = (t, limit = 10_000) => t.wait(() => t.w.exitCode === 0, 'a normal exit', limit)
const restored = t => t.until(`${t.find('textarea')}?.value === ${str(draft)}`, 'the whole draft in the composer')
const gate = t => join(t.data, 'wait-for-desk')
const questions = t => t.w.outside().split('\n').filter(s => s.startsWith('Question ')).map(s => JSON.parse(s.slice(9)))
const asks = { env: { JETTO_TEST_ASK: '1', JETTO_FAKE_COMMAND_GATE: '1' } }
const cancel = async (t, n) => { t.w.control('no'); await hear(t, 'Quit cancelled.', n) }

// Linux announces a shutdown on the system bus. These flows have a bus of their own, so the computer stays on.
const buses = new Map()
const withBus = {
  env: asks.env,
  seed: async ({ top }) => {
    const socket = join(top, 'bus')
    const child = spawn('/usr/bin/python3', ['-I', join(import.meta.dirname, '../window/logind.py'), socket], { stdio: ['pipe', 'pipe', 'inherit'] })
    const bus = { child, said: '' }
    child.stdout.on('data', bytes => { bus.said += bytes })
    // A window that never opens leaves nobody to stop it. It ends with the input that this process holds.
    for (const part of [child, child.stdin, child.stdout]) part.unref()
    for (const from = Date.now(); !bus.said.startsWith('ready\n'); await sleep(20)) assert.ok(Date.now() - from < 10_000, 'the private system bus')
    buses.set(top, bus)
    return { DBUS_SYSTEM_BUS_ADDRESS: 'unix:path=' + socket }
  },
}
async function shutdown(t, use) {
  const bus = buses.get(t.w.top)
  const released = () => /^released shutdown (\d+)$/m.exec(bus.said)?.[1]
  try {
    await t.wait(() => bus.said.includes('held shutdown delay\n'), 'Jetto asks Linux to wait for it')
    bus.child.stdin.write('shutdown\n')
    await use(async () => Number(await t.wait(released, 'Linux may go on')))
  } finally {
    buses.delete(t.w.top)
    const ended = once(bus.child, 'exit')
    bus.child.stdin.end()
    await ended
  }
}

// The pretend agent waits in its first command until this flow lets it finish.
async function work(t) {
  await ready(t)
  writeFileSync(gate(t), '')
  await t.say('first: echo apple\nsay: ' + said)
  await t.wait(() => t.events().some(e => e.type === 'turn.started'), 'the agent is working')
  await t.until('!!document.querySelector(".chat .box textarea")', 'the follow-up box')
  assert.ok(!t.events().some(e => e.type === 'turn.done'))
}
async function finish(t) {
  rmSync(gate(t))
  await t.wait(() => t.events().some(e => e.type === 'turn.done'), 'the pretend agent finished')
}
async function answer(t) {
  await t.until(`[...document.querySelectorAll('[data-chat] .md p')].some(p => p.checkVisibility() && p.innerText === ${str(said)})`, 'the answer on screen')
  assert.equal(t.events().filter(e => e.type === 'message.user').length, 1)
}
function again(t) {
  assert.equal(t.w.tryStart(), 0)
  assert.equal(t.w.second(), '')
}

export default [
  ['Close hides once per request and explains it once per folder while the agent goes on', async t => {
    await work(t)
    const [engine] = t.w.engines()
    const first = join(t.data, 'closed.once')
    assert.ok(!existsSync(first))
    await t.main.send('Emulation.setFocusEmulationEnabled', { enabled: false })
    await close(t)
    await hear(t, 'Window hidden.')
    await t.until('document.hidden', 'the hidden page')
    assert.equal(readFileSync(first, 'utf8'), '')
    assert.equal(line(t, 'still here'), 1)
    if (windows) assert.match(t.w.outside(), /^tray <toast launch="open\|">.*Jetto keeps running in the tray.*<audio silent="true"\/><\/toast>$/m)
    assert.equal(t.w.tryStart(t.data, ['--tray']), 0)
    await hear(t, 'Quiet second start.')
    assert.ok(await t.run('document.hidden'))
    await finish(t)
    assert.ok(await t.run('document.hidden'))
    again(t)
    await hear(t, 'Window back.')
    await t.until('!document.hidden', 'the same page in front')
    await answer(t)
    await close(t)
    await hear(t, 'Window hidden.', 2)
    again(t)
    await hear(t, 'Window back.', 2)
    assert.equal(line(t, 'still here'), 1)
    assert.deepEqual(t.w.started(), [engine])
    await answer(t)
    await t.w.again({ close: true })
    await hear(t, 'Window shown.', 2)
    await t.until('!!document.querySelector(".nav.task")', 'the chat after a restart')
    await close(t)
    await hear(t, 'Window hidden.', 3)
    again(t)
    await hear(t, 'Window back.', 3)
    assert.equal(line(t, 'still here'), 1)
  }, asks],

  ['Starts in the same moment leave one window in front', async t => {
    await ready(t)
    // Starts seldom meet in the wrong place, so one of them first waits for a turn that this test has.
    const folder = join(t.top, 'its-turn'), webview = join(folder, 'webview'), log = join(t.top, 'at-once-0.log')
    mkdirSync(webview, { recursive: true, mode: 0o700 })
    const done = turn(webview), start = t.w.atOnce(folder, [[]])
    await sleep(4000)
    const early = existsSync(log) ? readFileSync(log, 'utf8') : ''
    done()
    assert.match((await start).log, /Window shown\./)
    assert.doesNotMatch(early, /Started window/, 'it waits for its turn')
    for (let n = 0; n < 6; n++) {
      // At sign-in the quiet start can meet a click of the user.
      const { codes, log } = await t.w.atOnce(join(t.top, 'at-once-' + n), n % 2 ? [[], [], []] : [['--tray'], [], ['--tray']])
      assert.deepEqual(codes, [0, 0], log)
      for (const once of ['Window shown.', 'Started window']) assert.equal(log.split(once).length, 2, once + '\n' + log)
    }
  }],

  ['A click while a quiet start makes its window still shows it', async t => {
    await ready(t)
    // Windows hands over the second start in the middle of the work on the window. At these distances half of them met it.
    for (const apart of [7, 21, 35, 49, 63, 77, 91, 105]) {
      const { codes, log } = await t.w.atOnce(join(t.top, 'apart-' + apart), [['--tray'], []], apart)
      assert.deepEqual(codes, [0], apart + ' ms\n' + log)
      assert.ok(log.includes('Window shown.'), apart + ' ms\n' + log)
    }
  }],

  ['A quiet start waits in the tray until a regular second start', async t => {
    await hear(t, 'Quiet start.')
    assert.equal(line(t, 'Window shown.'), 0)
    assert.equal(t.w.tryStart(t.data, ['--tray']), 0)
    await hear(t, 'Quiet second start.')
    assert.equal(line(t, 'Window shown.'), 0)
    assert.ok(!existsSync(join(t.data, 'closed.once')))
    again(t)
    await hear(t, 'Window shown.')
    await ready(t)
    assert.equal(t.w.started().length, 1)
    if (!windows) assert.equal(readFileSync(join(t.data, 'window.lock'), 'utf8'), 'keep')
    await t.say('new draft', { send: false })
    assert.equal(await t.run('document.querySelector(".start textarea").value'), 'new draft')
  }, {
    env: { JETTO_TEST_TRAY: '1' },
    seed: ({ data }) => { if (!windows) writeFileSync(join(data, 'window.lock'), 'keep', { mode: 0o600 }) },
  }],

  ...(process.platform === 'linux' && !process.env.WAYLAND_DISPLAY ? [['Quit checks the draft after hiding a busy X11 window', async t => {
    await hear(t, 'Window shown.')
    await t.main.send('Emulation.setFocusEmulationEnabled', { enabled: false })
    await t.say(draft, { send: false })
    // Leave a frame in progress while the page is busy and the window disappears.
    await t.run(() => {
      const box = document.querySelector('.start textarea')
      box.style.backgroundColor = 'grey'
      setTimeout(() => {
        box.style.backgroundColor = 'teal'
        for (const end = performance.now() + 300; performance.now() < end;);
      })
    })
    await sleep(45)
    t.w.control('hide')
    await hear(t, 'Window hidden.')
    await sleep(350)
    t.w.control('quit')
    await t.wait(() => t.w.exitCode !== null || questions(t).length, 'Quit heard from the hidden page')
    if (questions(t).length) t.w.control('show')
    assert.deepEqual(questions(t), [])
    await waitForExit(t)
    await t.w.again()
    await restored(t)
  }, asks]] : []),

  ['Quit saves the last letter and stops the idle engine', async t => {
    const [first] = t.w.engines()
    assert.ok(first && engineLives(t.data))
    // A window that nobody has seen yet ends at once and leaves the engine.
    await hear(t, 'Window shown.')
    await t.say(draft, { send: false })
    t.w.control('quit')
    await waitForExit(t)
    await t.wait(() => !engineLives(t.data), 'the engine released its lock')
    assert.deepEqual(t.w.started(), [first])
    assert.equal(line(t, 'Engine confirmed stop.'), 1)
    assert.deepEqual(questions(t), [])
    await t.w.again()
    await restored(t)
    assert.equal(t.w.started().length, 2)
    assert.notEqual(t.w.started()[1], first)
  }],

  ['Two requests to quit share one question. Cancel keeps the chat. Quit the window leaves the agent working', async t => {
    await work(t)
    const [engine] = t.w.engines()
    t.w.control('quit')
    await hear(t, 'quit blocked by active work')
    t.w.control('quit')
    await cancel(t)
    assert.deepEqual(questions(t), [['Jetto', 'Quit the window', 'Cancel']])
    assert.equal(t.w.exitCode, null)
    assert.deepEqual(t.w.engines(), [engine])
    assert.ok(await t.run('!!document.querySelector(".chat .box textarea")'))
    t.w.control('quit')
    await hear(t, 'quit blocked by active work', 2)
    // An edit made after the first check must be saved as well.
    await t.say(draft, { send: false })
    t.w.control('yes')
    await waitForExit(t)
    assert.equal(questions(t).length, 2)
    assert.equal(line(t, 'Engine confirmed stop.'), 0)
    assert.ok(engineLives(t.data))
    await finish(t)
    await t.w.again()
    await t.click('.nav.task')
    await answer(t)
    await restored(t)
    assert.deepEqual(t.w.started(), [engine])
  }, asks],

  ['Quit finds a working engine while the page reconnects after a crash', async t => {
    await work(t)
    const [engine] = t.w.engines()
    t.w.pause(engine)
    try {
      await crash(t, 1)
      assert.equal(line(t, 'Engine connected.'), 1)
      t.w.control('quit')
      await t.wait(() => t.w.exitCode !== null || line(t, 'Quit found a running engine.'), 'Quit reached the disconnected engine')
      assert.equal(t.w.exitCode, null, 'the window waits for the engine')
    } finally { t.w.pause(engine, 'resume') }
    await hear(t, 'quit blocked by active work')
    assert.deepEqual(questions(t), [['Jetto', 'Quit the window', 'Cancel']])
    await cancel(t)
    await hear(t, 'Engine connected.', 2)
    await finish(t)
    await t.click('.nav.task')
    await answer(t)
    assert.deepEqual(t.w.started(), [engine])
  }, asks],

  // A desktop that goes away first, as many Wayland ones do at sign-out, sends neither a signal nor a close.
  ['A window that ends without a word keeps what was typed two seconds before', async t => {
    await ready(t)
    await t.say('Three pears', { send: false })
    await sleep(6500) // Chromium's first write comes early in any case. The later ones are the ones it holds back.
    await t.say(draft.slice('Three pears'.length), { send: false })
    await sleep(2000)
    await t.w.again()
    await restored(t)
  }],

  ['An unsaved message keeps the window open until it is safe to leave', async t => {
    await ready(t)
    await t.run(() => {
      const save = Storage.prototype.setItem
      window.restoreSaving = () => { Storage.prototype.setItem = save }
      Storage.prototype.setItem = function (key, value) {
        if (key === 'draft:new') throw new DOMException('Full', 'QuotaExceededError')
        return save.call(this, key, value)
      }
    })
    await t.say('Three pears', { send: false })
    t.w.control('quit')
    await hear(t, 'quit blocked by draft')
    assert.deepEqual(questions(t), [['Jetto is still open', 'OK']])
    await cancel(t)
    assert.ok(engineLives(t.data))
    await t.run('restoreSaving()')
    await t.say(draft.slice('Three pears'.length), { send: false })
    await t.w.again({ close: true })
    await restored(t)
  }, asks],

  ['A hung page has an explicit way out without stopping the engine', async t => {
    await ready(t)
    const [engine] = t.w.engines()
    await t.main.hold()
    const start = performance.now()
    t.w.control('quit')
    await hear(t, 'quit blocked by draft')
    assert.ok(performance.now() - start >= 2900, 'the window waited for a draft reply')
    assert.deepEqual(questions(t), [['Quit without checking drafts?', 'Quit anyway', 'Keep open']])
    t.w.control('yes')
    await waitForExit(t)
    assert.ok(engineLives(t.data))
    await t.w.again()
    await ready(t)
    assert.deepEqual(t.w.started(), [engine])
  }, asks],

  ['A session end still gets through a hung page and a pending Quit', async t => {
    await hear(t, 'Window shown.')
    await t.main.hold()
    t.w.control('quit')
    await hear(t, 'quit blocked by draft')
    if (windows) win32(t, 'session')
    else process.kill(t.w.pid, 'SIGTERM')
    await waitForExit(t, 5000)
    assert.equal(questions(t).length, 1)
    assert.ok(engineLives(t.data))
    await t.w.again()
    await ready(t)
  }, asks],

  ...(windows ? [] : [['A signal during Quit still waits for the last edit', async t => {
    await ready(t)
    const [engine] = t.w.engines()
    await t.say('Three pears', { send: false })
    await t.run('{ window.asked = 0; window.jetto.on("updates-typed", () => { window.asked++ }) }')
    // Quit has its first answer and now waits for the engine. Its second question meets the one of the signal.
    t.w.pause(engine)
    try {
      t.w.control('quit')
      await t.until('window.asked === 1', 'the first check of Quit')
      await t.say(draft.slice('Three pears'.length), { send: false })
      await t.run('setTimeout(() => { for (const end = performance.now() + 300; performance.now() < end;); })')
      process.kill(t.w.pid, 'SIGTERM')
      await sleep(40)
    } finally { t.w.pause(engine, 'resume') }
    await waitForExit(t, 5000)
    assert.deepEqual(questions(t), [])
    await t.w.again()
    await restored(t)
  }, asks]]),

  // Letters from the keyboard of the system go on until the window is gone. Those of the test driver would reach a hidden page too.
  ...(process.platform === 'linux' ? ['Quit', 'SIGTERM'].map(way => [way + ' keeps every letter that someone types while it ends', async t => {
    await hear(t, 'Window shown.')
    await ready(t)
    await t.main.send('Emulation.setFocusEmulationEnabled', { enabled: false })
    await t.click('.start textarea')
    await t.until('document.hasFocus() && document.activeElement.matches(".start textarea")', 'the focus of the system')
    await t.run('document.activeElement.addEventListener("input", e => localStorage.setItem("typed", e.target.value))')
    const typing = spawn('xdotool', ['type', '--delay', '25', 'pears and plums '.repeat(20)], { stdio: 'ignore', timeout: 20_000 })
    const typed = once(typing, 'exit')
    await t.until('localStorage.getItem("typed")?.length > 30', 'the first words')
    if (way === 'Quit') t.w.control('quit')
    else process.kill(t.w.pid, way)
    await waitForExit(t)
    typing.kill()
    await typed
    // It can end in the middle of a letter. That key would stay down for every flow after this one.
    desktop('xdotool', 'keyup', 'space', ...new Set('pearsandplums'))
    await t.w.again()
    await ready(t)
    const [all, kept] = await t.run('[localStorage.getItem("typed"), document.querySelector(".start textarea").value]')
    fact(way + ' came after more than 30 letters and kept all ' + kept.length + '.')
    assert.ok(all.length > 30 && all.length < 320)
    assert.equal(kept, all)
  }, { env: { JETTO_POS: undefined } }]) : []),

  ...(process.platform === 'linux' ? [['Linux waits a second for a hung page before it shuts down', async t => {
    await hear(t, 'Window shown.')
    await t.main.hold()
    await shutdown(t, async released => {
      await waitForExit(t, 5000)
      const delay = await released()
      assert.ok(delay >= 950 && delay < 5000, 'Linux waited ' + delay + ' ms')
      fact('Linux waited ' + delay + ' ms for a page that did not answer.')
    })
    assert.deepEqual(questions(t), [])
    await t.w.again()
    await ready(t)
  }, withBus]] : []),

  ...(windows ? [['Quit asks about a website after its agent is done', async t => {
    const address = createServer()
    await new Promise(resolve => address.listen(0, '127.0.0.1', resolve))
    const { port } = address.address()
    await new Promise(resolve => address.close(resolve))
    const dir = shop(join(t.top, 'shop'), { git: false })
    writeFileSync(join(dir, 'site.cjs'), `require('node:http').createServer((req, res) => res.end('The shop')).listen(${port}, '127.0.0.1')`)
    await t.folder(dir, 'shop')
    await t.say(`serve: Start-Process node -WindowStyle Hidden -ArgumentList 'site.cjs'; Start-Sleep 99 || Visit http://localhost:${port}/.`)
    await t.wait(() => t.events().some(e => e.type === 'turn.done'), 'the agent finished starting the website', 30_000)
    const visit = async () => (await fetch('http://127.0.0.1:' + port, { signal: AbortSignal.timeout(3000) })).text()
    assert.equal(await visit(), 'The shop')
    t.w.control('quit')
    await hear(t, 'quit blocked by active work')
    assert.deepEqual(questions(t), [['Jetto', 'Quit the window', 'Cancel']])
    await cancel(t)
    assert.equal(await visit(), 'The shop')
    t.w.control('quit')
    await hear(t, 'quit blocked by active work', 2)
    t.w.control('yes')
    await waitForExit(t)
    assert.ok(engineLives(t.data))
    assert.equal(await visit(), 'The shop')
    await t.w.again()
    await t.until('!!document.querySelector(".nav.task")', 'the task with its website')
  }, asks]] : []),

  ...(windows ? [] : [['A signal while Jetto starts ends it without a question', async t => {
    const times = []
    for (const [n, later] of [0, 20, 30, 40, 45, 50, 55, 60, 80, 120, 250].entries()) {
      const { ms, log } = await t.w.cutShort(join(t.top, 'short-' + n), later)
      // A lost signal lets it run on until `cutShort` gives up after ten seconds. A busy Mac once needed 3.6 for a proper end.
      assert.ok(!log.includes('Question '), `${later} ms after its engine began it asked: ` + log)
      times.push(ms)
    }
    fact('A starting Jetto ended ' + times.join(', ') + ' ms after its signal.')
    // The page can still say something while its window goes. That error once opened a message which held a Jetto without a window.
    // Before its page is there, a slow Mac may not listen for signals yet, and then the system ends it.
    const { code, signal, log } = await t.w.cutShort(join(t.top, 'short-error'), 0, { JETTO_TEST_ERROR: 'end' }, 'Interface loaded')
    assert.deepEqual([code, signal], [0, null], 'an error during the end leaves the end alone: ' + log)
  }]]),

  ...(mac ? [['A Mac sign-out asks only about work, accepts cancellation and ends even without an answer', async t => {
    await work(t)
    await t.say(draft, { send: false })
    const question = 'the end of the session waits for active work'
    // The session can end while Quit still waits for an answer. Then its own question follows.
    t.w.control('quit')
    await hear(t, 'quit blocked by active work')
    t.w.control('shutdown')
    await cancel(t)
    await hear(t, question)
    t.w.control('quit')
    await cancel(t, 2)
    assert.deepEqual(questions(t), [['Jetto', 'Quit the window', 'Cancel'], ['Jetto', 'Stop them', 'Stay signed in']])
    assert.ok(engineLives(t.data))
    const start = performance.now()
    t.w.control('shutdown')
    await hear(t, question, 2)
    t.w.control('quit')
    await waitForExit(t, 28_000)
    const elapsed = performance.now() - start
    assert.ok(elapsed >= 24_950 && elapsed < 27_000, 'the 25 second deadline includes the time to check drafts')
    assert.equal(questions(t).length, 3)
    await finish(t)
    await t.w.again()
    await t.click('.nav.task')
    await answer(t)
    await restored(t)
  }, asks]] : []),

  ...(windows ? ['session-end'] : ['SIGTERM', 'SIGINT', 'SIGHUP', ...(mac ? [] : ['shutdown'])]).map(signal => [
    signal + ' ends within five seconds without a question and keeps the draft', async t => {
      await work(t)
      const [engine] = t.w.engines()
      const id = await t.wait(() => t.task(), 'the active task')
      await t.say(draft.slice(0, -1), { send: false })
      await t.main.type(draft.at(-1))
      const start = performance.now()
      if (signal === 'shutdown') await shutdown(t, () => waitForExit(t, 5000))
      else {
        if (windows) win32(t, 'session')
        else process.kill(t.w.pid, signal)
        await waitForExit(t, 5000)
      }
      const delay = performance.now() - start
      assert.ok(delay < 5000)
      fact(signal + ' ended the window in ' + Math.round(delay) + ' ms.')
      assert.deepEqual(questions(t), [])
      await finish(t)
      await t.w.again()
      const stored = await t.run(id => JSON.parse(localStorage.getItem('draft:' + id)), id)
      assert.equal(stored, draft, 'the last letter reached storage before exit')
      await t.click('.nav.task')
      await answer(t)
      await restored(t)
      assert.deepEqual(t.w.started(), [engine])
    }, signal === 'shutdown' ? withBus : asks,
  ]),
]
