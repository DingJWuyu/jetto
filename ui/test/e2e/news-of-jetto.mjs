// The real Electron window looks only at a server on this computer. Nothing is installed.
import { once } from 'node:events'
import { createServer } from 'node:http'
import { chmodSync, existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { RELEASES } from '../../../apps/window/src/source.ts'
import { assert, fact, sleep, str, windows } from './lib.mjs'
import { proxyFlow } from './update-proxy.mjs'
import { builtIn, ordinary } from './ordinary-window.mjs'
import { address, current, installed, next, releases } from './test-release.mjs'

const call = (t, what = { do: 'state' }) => t.run(arg => window.jetto.call('updates', arg), what)
const idle = t => t.wait(async () => { const s = await call(t); return !s.doing && s }, 'the end of the check')
const get = name => 'GET /' + name
const left = t => {
  const folder = join(t.data, 'update')
  return existsSync(folder) ? readdirSync(folder).filter(name => name !== 'state.json').sort() : []
}
async function settings(t) {
  await t.until('!!document.querySelector(".start textarea")', 'the first message box')
  await t.key(',', { ctrl: true })
  await t.click('button.nav', 'General')
  await t.until('!!document.querySelector(".set-version")', 'Updates in Settings')
}
async function check(t, kind) {
  assert.equal((await call(t, { do: 'look' })).doing, 'looking')
  const end = await idle(t)
  assert.equal(end.kind, kind, end.problem)
  if (kind) {
    assert.ok(end.problem)
    assert.equal(end.ready, null)
    assert.deepEqual(left(t), [])
  }
  return end
}
// Make the next start overdue without changing the user's choice.
function overdue(t) {
  const file = join(t.data, 'update/state.json'), state = JSON.parse(readFileSync(file))
  writeFileSync(file, JSON.stringify({ ...state, looked: null }))
  return state
}
const offered = `Jetto ${next} is ready`
const sidebar = t => t.until(`document.querySelector('.nav.upd')?.innerText.includes(${str(offered)})`, 'the new version in the sidebar')

// For the one local measurement. Include the second pass from disk, right through to the offer.
async function memory(t, release) {
  await t.until('!!document.querySelector(".start textarea")', 'the first message box')
  await t.wait(() => t.w.outside().includes('Read issues.'), 'the first screens before measuring')
  const usage = () => {
    const info = readFileSync('/proc/' + t.w.pid + '/status', 'utf8')
    return { rss: +/VmRSS:\s+(\d+)/.exec(info)[1] * 1024, peak: +/VmHWM:\s+(\d+)/.exec(info)[1] * 1024 }
  }
  const before = usage()
  let peak = before.rss
  const sample = setInterval(() => { peak = Math.max(peak, usage().rss) }, 5)
  try {
    const end = await check(t, null)
    assert.equal(end.ready?.version, next)
    assert.equal(statSync(release.path).size, 150_000_000)
    const after = usage()
    peak = Math.max(peak, after.rss, after.peak > before.peak ? after.peak : 0)
    fact(`150 MB download in bytes of main-process RSS: ${before.rss} before, ${peak} peak, ${after.rss} after, up ${peak - before.rss}.`)
    assert.ok(peak - before.rss <= 30_000_000)
  } finally { clearInterval(sample) }
}

export default [
  ...process.env.JETTO_MEASURE_DOWNLOAD === '1' && process.platform === 'linux'
    ? [releases('Main process memory during a 150 MB download', memory, { large: true })] : [],

  releases('Jetto checks once at rest and offers the signed release again after reopening', async (t, release) => {
    const { file, path, list, signed, headers } = release
    await t.wait(async () => (await call(t)).looked, 'a first check without asking')
    const same = await idle(t)
    assert.equal(same.version, current)
    assert.equal(same.problem, null)
    assert.equal(same.ready, null)
    await settings(t)
    await t.until('!!document.querySelector(".set-version[data-phase=current]")', 'the current version in Settings')
    assert.deepEqual(t.w.heard, [get(list)])
    release.serve('good')
    await t.click('.set-version button', 'Check now')
    await t.until(`document.querySelector('.set-version[data-phase=ready]')?.innerText.includes(${str(offered)})`, 'the offer in Settings')
    assert.deepEqual((await call(t)).ready, { version: next, news: ['Faster'] })
    await t.shot('A signed release in Settings')
    await t.click('.set-version button', 'What is new')
    await t.until("document.querySelector('.upd-d')?.innerText.includes('Faster')", 'the news from the signed list')
    await t.run(async () => {
      await Promise.allSettled(document.querySelector('.upd-d').getAnimations().map(a => a.finished))
    })
    await t.shot('News from the signed list')
    await t.key('Escape')
    await t.until("!document.querySelector('.upd-d')", 'back in Settings')
    await t.key('Escape')
    await sidebar(t)
    await t.run(async () => {
      await Promise.allSettled(document.querySelector('.nav.upd').getAnimations().map(a => a.finished))
    })
    await t.shot('A signed release in the sidebar')
    const requests = [get(list), get(list), get(file)]
    assert.deepEqual(t.w.heard, requests)
    for (const h of headers) {
      assert.equal(h['user-agent'], 'Jetto')
      for (const key of ['cookie', 'authorization', 'referer', 'origin', 'accept-language', 'sec-ch-ua']) assert.equal(h[key], undefined, key)
    }
    assert.ok(readFileSync(path).equals(readFileSync(signed)))
    assert.deepEqual(left(t), [file, 'ready.txt'].sort())
    await t.w.again({ close: true })
    await sidebar(t)
    assert.deepEqual((await call(t)).ready, { version: next, news: ['Faster'] })
    assert.deepEqual(t.w.heard, requests)
    await t.w.again({ close: true, before() {
      const changed = readFileSync(path)
      changed[0] ^= 1
      writeFileSync(path, changed)
    } })
    await t.wait(() => !existsSync(path), 'discard the changed download')
    assert.deepEqual(left(t), [])
    assert.equal((await call(t)).ready, null)
    assert.deepEqual(t.w.heard, requests)
    assert.equal(await t.run('!!document.querySelector(".nav.upd")'), false)
  }, { same: true, every: 200 }),

  releases('Jetto waits for work to finish before a background download', async (t, release) => {
    const gate = join(t.data, 'wait-for-desk')
    writeFileSync(gate, '')
    await t.say('first: echo apple\nsay: The last apple is green.')
    await t.wait(() => t.events().some(e => e.type === 'turn.started'), 'the agent at work')
    await t.w.again({ end: true, before: () => overdue(t) })
    await t.wait(() => t.w.outside().includes('Update check waits for work.'), 'the engine to hold back the check')
    assert.deepEqual(t.w.heard, [])
    rmSync(gate)
    await t.wait(() => t.events().some(e => e.type === 'turn.done'), 'the agent to finish')
    await sidebar(t)
    assert.deepEqual(t.w.heard, [get(release.list), get(release.file)])
  }, { busy: true, every: 200, recent: true }),

  releases('Jetto names each bad list and download and keeps neither', async (t, release) => {
    for (const [how, kind, packageToo] of [
      ['no list', 'unlisted'], ['stranger', 'unsigned'], ['changed list', 'unsigned'], ['too long', 'unsigned'],
      ['another', 'unsigned'], ['redirect', 'broken'], ['no package', 'pending', true],
      ['changed package', 'unsigned', true], ['half', 'broken', true],
    ]) {
      release.serve(how)
      const start = t.w.heard.length
      const state = await check(t, kind)
      if (how === 'no list') assert.equal(state.looked, null)
      assert.deepEqual(t.w.heard.slice(start), [get(release.list), ...packageToo ? [get(release.file)] : []], how)
    }
  }, { stranger: true }),

  releases('Jetto checks the room before asking for the package', async (t, release) => {
    await check(t, 'room')
    assert.deepEqual(t.w.heard, [get(release.list)])
  }, { space: '0' }),

  releases('Turning checks off survives reopening and Check now still works', async (t, release) => {
    await settings(t)
    await t.click('[role=switch][aria-label="Look for new versions"]')
    await t.until('!!document.querySelector(".set-version[data-phase=off]")', 'automatic checks off')
    await t.w.again({ close: true, before() { assert.equal(overdue(t).off, true) } })
    assert.equal((await call(t)).on, false)
    await settings(t)
    await sleep(1100)
    assert.deepEqual(t.w.heard, [])
    await t.click('.set-version button', 'Check now')
    await t.until('!!document.querySelector(".set-version[data-phase=ready]")', 'the requested download')
    assert.deepEqual(t.w.heard, [get(release.list), get(release.file)])
    assert.equal((await call(t)).on, false)
  }, { every: 300, recent: true }),

  ['Jetto distinguishes no server from a missing list', async t => {
    const state = await check(t, 'offline')
    assert.equal(state.looked, null)
    assert.deepEqual(t.w.heard, [])
  }, { async seed({ top }) {
    const unused = createServer().listen(0, '127.0.0.1')
    await once(unused, 'listening')
    const at = 'http://127.0.0.1:' + unused.address().port
    unused.close()
    await once(unused, 'close')
    return { JETTO_TEST_PROGRAM: installed(top), JETTO_UPDATES: address(at, 60000) }
  } }],

  ...proxyFlow,

  ['A copy without an installer does not look', async t => {
    const state = await call(t, { do: 'look' })
    assert.equal(state.can, false)
    assert.equal(state.kind, 'uninstalled')
    assert.equal(state.problem, null)
    await settings(t)
    assert.match(await t.text(), /This copy wasn’t installed/)
    assert.deepEqual(t.w.heard, [])
  }, { seed: ({ top, at }) => ({ JETTO_TEST_PROGRAM: installed(top, false), JETTO_UPDATES: address(at, 100) }) }],

  ['The ordinary build ignores the test address and key', async t => {
    const state = await call(t)
    assert.equal(state.can, !!RELEASES)
    assert.equal(state.kind, null)
    await settings(t)
    if (RELEASES) assert.equal(state.on, false)
    else {
      assert.equal((await call(t, { do: 'look' })).doing, null)
      assert.match(await t.text(), /This copy doesn’t look for new versions/)
    }
    await ordinary(t)
    assert.deepEqual(t.w.heard, [])
  }, { seed: builtIn }],

  releases('A manual copy tells about a newer version and leaves it on the server', async (t, release) => {
    const folder = join(t.top, process.platform === 'darwin' ? 'Jetto.app' : 'Jetto')
    try {
      assert.equal((await call(t)).manual, true)
      const state = await check(t, 'manual')
      assert.ok(state.problem.includes(next))
      assert.deepEqual(t.w.heard, [get(release.list)])
      await settings(t)
      assert.match(await t.text(), /Get the new version/)
    } finally { if (!windows) chmodSync(folder, 0o755) }
  }, { manual: true }),
]
