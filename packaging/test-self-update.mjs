// Two test builds of this checkout. Only the installed program may replace itself.
//   trust <temporary folder>    Make a key outside the checkout and put its public half in the build.
//   number                      Give the second build a higher number.
//   <folder|appimage|deb|app|windows> <first downloads> <next downloads> --electron
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { appendFileSync, chmodSync, closeSync, copyFileSync, createReadStream, existsSync, lstatSync, mkdirSync, mkdtempSync, openSync, readFileSync,
  readdirSync, readlinkSync, realpathSync, renameSync, rmSync, writeFileSync, writeSync } from 'node:fs'
import { createServer } from 'node:http'
import { basename, join, resolve } from 'node:path'
import { attach, windowsCopies, windowsTests } from './windows-update.mjs'
import { workspaceVersion } from './mac/manifest.mjs'
import { digest } from './release-file.mjs'
import { debIntact, installDeb, permission, rootRefusals, sandbox } from './linux/update-test.mjs'
import { engineLives } from '../apps/window/src/locks.ts'
import { KEYS, LIST } from '../apps/window/src/source.ts'
import { archiveTop } from '../apps/window/src/swap.ts'
import { signer } from '../apps/window/test/signer.ts'
import { helpers, hosted, shop, sleep, str } from '../ui/test/e2e/lib.mjs'
import { cdp, gone } from '../ui/test/window/kit.mjs'

const root = resolve(import.meta.dirname, '..'), mac = process.platform === 'darwin'
const [kind, from, to] = process.argv.slice(2)
const run = (program, ...args) => execFileSync(program, args, { encoding: 'utf8', timeout: 120_000 }).trim()
const tool = (...args) => execFileSync(process.execPath, [join(root, 'packaging/release.mjs'), ...args], {
  env: { ...process.env, JETTO_KEY_PASSWORD: 'only for this test' }, stdio: 'pipe',
})
const read = file => existsSync(file) ? readFileSync(file, 'utf8') : ''
const toml = join(root, 'Cargo.toml'), version = workspaceVersion(read(toml))

if (kind === 'trust') {
  mkdirSync(from, { recursive: true, mode: 0o700 })
  tool('key', join(from, 'new.pem'))
  tool('trust', read(join(from, 'new-public.txt')).trim())
  process.exit(0)
}
if (kind === 'number') {
  const next = version.replace(/\d+$/, n => String(+n + 1)), lock = join(root, 'Cargo.lock')
  const change = text => text.replace(`version = "${version}"`, `version = "${next}"`)
  writeFileSync(toml, change(read(toml)))
  // Only members of the workspace have no source.
  writeFileSync(lock, read(lock).replaceAll('\r', '').split('\n\n').map(p => /^source = /m.test(p) ? p : change(p)).join('\n\n'))
  assert.equal(workspaceVersion(read(toml)), next)
  console.log(`Testing an update from ${version} to ${next}.`)
  process.exit(0)
}

assert.ok(process.argv.includes('--electron') && ['folder', 'appimage', 'deb', 'app', 'windows'].includes(kind))
assert.equal(kind === 'app', mac)
const win = kind === 'windows'
assert.equal(win, process.platform === 'win32')
if (win) assert.ok(hosted, 'The Windows test needs a disposable runner.')
if (kind === 'deb') assert.ok(hosted, 'The Debian test needs a disposable Ubuntu machine.')
assert.ok(hosted || (!mac && process.env.DISPLAY && !process.env.WAYLAND_DISPLAY), 'Use a private display.')
const keys = process.env.JETTO_TEST_KEYS
assert.ok(keys && KEYS.length === 1 && read(join(keys, 'new-public.txt')).trim() === KEYS[0], 'Use the key of these two builds.')
const platform = { windows: 'windows-x64', app: 'macos-' + process.arch, folder: 'linux-x64', appimage: 'linux-x64-appimage', deb: 'linux-x64-deb' }[kind]
const file = { windows: `Jetto-${version}-setup.exe`, app: 'Jetto-' + platform + '.tar.gz', folder: 'Jetto-linux-x64.tar.xz', appimage: 'Jetto-linux-x64.AppImage', deb: 'Jetto-linux-x64.deb' }[kind]
const first = resolve(from, win ? readdirSync(from).find(name => name.endsWith('-setup.exe')) : file), next = resolve(to, file)
// Keep large packages on disk. A data folder in the installation needs a short path for engine.sock.
const temp = win ? process.env.RUNNER_TEMP : realpathSync.native('/tmp')
const work = mkdtempSync(join(win ? temp : join(root, 'target'), 'self-update-'))
const apps = mkdtempSync(join(temp, 'Jetto apps-'))
const target = { windows: join(apps, 'Jetto é & b'), folder: join(apps, 'Jetto'), app: join(apps, 'Jetto.app'), appimage: join(apps, file), deb: '/opt/jetto' }[kind]
const program = { windows: join(target, 'jetto.exe'), folder: join(target, 'jetto'), app: join(target, 'Contents/MacOS/jetto'), appimage: target, deb: '/opt/jetto/jetto' }[kind]
const news = ['A test of the update.', 'Your chats are still there.']
const out = resolve(process.env.E2E_OUT ?? join(root, 'target/update-results'), kind)
const list = platform + LIST, web = join(work, 'signed'), asked = []
mkdirSync(out, { recursive: true })
writeFileSync(join(work, 'news.txt'), news.join('\n'))
function sign(input, folder) {
  tool('sign-all', input, join(keys, 'new.pem'), join(work, 'news.txt'), '--out', folder)
  assert.ok(existsSync(join(folder, list)))
}
let serving = web, fault
const server = createServer((req, res) => {
  asked.push(req.url)
  if (req.url !== '/' + list && req.url !== '/' + file) return res.writeHead(404).end()
  if (fault === 'silent') return
  const path = join(serving, req.url.slice(1))
  if (fault === 'key' && req.url === '/' + list) {
    const other = signer().list(JSON.parse(read(path).split('\n').slice(1).join('\n')))
    return res.writeHead(200, { 'content-length': other.length }).end(other)
  }
  res.writeHead(200, { 'content-length': lstatSync(path).size })
  const changed = fault === 'bytes' && req.url === '/' + file
  if (changed) res.write(Buffer.from([0]))
  const body = createReadStream(path, { start: changed ? 1 : 0 })
  res.on('close', () => body.destroy())
  body.pipe(res)
})

function inventory(path) {
  if (kind === 'appimage') return digest(path).sha256
  return readdirSync(path, { recursive: true }).sort().map(name => {
    const file = join(path, name), info = lstatSync(file)
    return [name, info.mode, info.isFile() ? digest(file).sha256 : info.isSymbolicLink() ? readlinkSync(file) : null]
  })
}

function unpack(archive, into) {
  if (kind === 'deb') run('dpkg-deb', '-x', archive, into)
  else if (kind === 'appimage') {
    copyFileSync(archive, join(into, file))
    chmodSync(join(into, file), 0o750)
  } else run('tar', mac ? '-xzf' : '-xJf', archive, '-C', into)
}

function install() {
  if (win) return copies.install()
  if (kind === 'deb') return installDeb(first)
  // A helper killed after the exchange can leave the entire old tree beside this disposable installation.
  for (const entry of readdirSync(apps)) rmSync(join(apps, entry), { recursive: true, force: true })
  unpack(first, apps)
}

const again = '[role=switch][aria-label="Go on with work after a restart"]'
const draft = 'An idea that I didn’t send yet.'
const fresh = 'A draft for a new chat.'
const state = t => t.run('window.jetto.call("updates", { do: "state" })')
const until = async (test, what, timeout = 60_000) => {
  for (const end = Date.now() + timeout; ; await sleep(60)) {
    const answer = await test()
    if (answer) return answer
    if (Date.now() > end) throw Error('Waited too long for ' + what)
  }
}
const live = pid => {
  try { process.kill(pid, 0); return true } catch { return false }
}
function report(text) {
  const line = `${kind} on ${process.arch} ${text}`
  console.log('ok ' + line)
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, '- ' + line + '\n')
}

// Follow the new window through its own DevTools port. A launcher PID can be the AppImage runtime, not the window.
async function trial(label, body, inside = false) {
  const top = win ? join(temp, 'jetto-trial') : mkdtempSync(join(temp, 'jetto-self-')), log = join(top, 'test.log')
  if (win) mkdirSync(top)
  const data = join(inside ? target : top, win ? 'Jetto' : 'data')
  const update = join(data, 'update'), kept = () => JSON.parse(read(join(update, 'state.json')) || '{}')
  mkdirSync(update, { recursive: true, mode: 0o700 })
  writeFileSync(join(update, 'state.json'), JSON.stringify({ looked: Date.now() }))
  const env = {
    ...process.env, HOME: top, ...win && { USERPROFILE: top, APPDATA: top, LOCALAPPDATA: top }, XDG_CONFIG_HOME: join(top, 'config'), XDG_CACHE_HOME: join(top, 'cache'),
    GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(top, 'none'), JETTO_DATA: data, JETTO_TEST_LOG: log,
    JETTO_POS: '20,40', JETTO_FAKE_SPEED: '20', JETTO_UPDATES: `http://127.0.0.1:${server.address().port}/ ${KEYS[0]} 250`,
  }
  const trace = () => read(log), engines = () => [...trace().matchAll(/^Started engine (\d+)\./gm)].map(m => +m[1])
  const setup = () => Number(/^Started setup (\d+)\./m.exec(trace())?.[1])
  const paused = () => Number(/^Helper (\d+) at /m.exec(trace())?.[1])
  const windows = () => [...trace().matchAll(/^(Window shown|Quiet start)\./gm)].length
  const command = word => appendFileSync(log + '.commands', word + '\n')
  const w = { top, data, shot: path => w.main.shot(path) }, t = helpers(w)
  let pid, child
  function launch() {
    child = spawn(program, ['--fake'], { env, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] })
    child.stderr.on('data', bytes => appendFileSync(join(top, 'stderr'), bytes))
    child.on('error', error => { throw error })
    return child.pid
  }
  async function connect(number, quiet = false) {
    await until(() => windows() >= number, 'window ' + number)
    assert.equal(windows(), number)
    const engine = engines().at(-1)
    assert.ok(engine && engineLives(data))
    pid = win ? Number([...trace().matchAll(/^Started window (\d+)\./gm)].at(-1)?.[1]) : +run('ps', '-o', 'ppid=', '-p', String(engine))
    assert.ok(pid > 1)
    const port = +read(join(data, 'webview/chromium/DevToolsActivePort')).split('\n')[0]
    w.main?.close()
    assert.ok(Number.isInteger(port) && port > 1023 && port < 65536)
    w.main = await cdp(port, page => page.url === 'jetto://app/' && page.webSocketDebuggerUrl.startsWith('ws://127.0.0.1:' + port + '/devtools/page/'))
    if (!quiet) await w.main.send('Emulation.setFocusEmulationEnabled', { enabled: true })
    await t.until('!!document.querySelector("#root > .app")', 'the interface')
    assert.equal(await t.run('window.jetto.call("data_folder")'), data)
    assert.equal(await t.run('window.jetto.can.scripts'), true, 'the renderer has its sandbox')
    checkSandbox?.(pid)
    await t.sized()
    // Restoring a failed attempt verifies the whole download on disk before offering it again.
    const s = await until(async () => {
      const s = await state(t)
      return (!kept().tried || s.problem || s.ready) && s
    }, 'the saved offer or its refusal')
    assert.equal(s.can, true)
    assert.equal(s.admin, kind === 'deb')
    assert.equal(s.version, JSON.parse(read(join(data, 'format.json'))).by, 'the engine has the same version')
    return s
  }
  async function open() {
    const number = windows() + 1
    launch()
    return connect(number)
  }
  async function quit() {
    assert.deepEqual(await w.main.wrong(), [])
    await t.calm()
    command('quit')
    await until(() => !live(pid) && !engineLives(data), 'Quit')
    w.main.close()
  }
  async function look() {
    await t.run('window.jetto.call("updates", { do: "look" })')
    return until(async () => { const s = await state(t); return !s.doing && s }, 'the download', 120_000)
  }
  async function check(bad = false) {
    if (bad) for (const part of ['key', 'bytes']) {
      fault = part
      const s = await look()
      assert.equal(s.kind, 'unsigned')
      assert.equal(s.ready, null)
      assert.deepEqual(readdirSync(update), ['state.json'])
    }
    fault = undefined
    const start = asked.length
    const s = await look()
    assert.equal(s.problem, null)
    assert.deepEqual(s.ready, { version, news })
    assert.deepEqual(asked.slice(start), ['/' + list, '/' + file])
    await t.until('!!document.querySelector(".nav.upd")', 'the offer')
  }
  async function restart() {
    await t.click('.nav.upd')
    await t.until('!!document.querySelector(".upd-d .acts")', 'the restart dialog')
    // The dialog ignores the first 600 ms to prevent a click meant for the button that was there before.
    await sleep(650)
    await t.click('.upd-d .acts button', 'Restart now')
  }
  async function returned(quiet = false) {
    const number = 2, before = pid
    await until(() => {
      if (!live(before)) return true
      if (kept().tried?.told) throw Error('The helper refused the new version.')
      return false
    }, 'the first window to leave', 120_000)
    const current = await connect(number, quiet)
    assert.notEqual(pid, before)
    assert.equal(engines().length, number)
    assert.equal(engines().filter(live).length, 1)
    return current
  }
  try {
    await body({ t, env, trace, setup, kept, windows, open, quit, check, restart, returned, command, launch, paused, pid: () => pid })
    report(label)
  } catch (error) {
    console.log(trace(), kept(), read(join(top, 'stderr')).slice(-1500))
    try { if (pid && live(pid)) await w.main.shot(join(out, 'failed.png')) } catch { /* The window may already have gone. */ }
    throw error
  } finally {
    w.main?.close()
    if (win && setup() && live(setup())) process.kill(setup(), 'SIGKILL')
    if (paused() && live(paused())) process.kill(paused(), 'SIGKILL')
    if (pid && live(pid)) process.kill(pid, 'SIGKILL')
    for (const id of engines().filter(live)) process.kill(id, 'SIGKILL')
    if (child && child.exitCode === null && !child.signalCode) child.kill()
    await gone(top)
  }
}

async function click({ t, open, check, restart, returned, quit }) {
  const old = await open()
  assert.notEqual(old.version, version)
  await t.folder(shop(join(t.top, 'shop')), 'shop')
  await t.say('fix the total')
  await t.wait(() => t.events().some(e => e.type === 'turn.done'), 'the answer', 60_000)
  const id = await t.task(), last = t.events().filter(e => e.type === 'message.agent').at(-1).data.text.split('\n')[0].slice(0, 40)
  assert.ok(id && last)
  await t.until(`document.querySelector('.chat')?.innerText.includes(${str(last)})`, 'the answer on screen')
  await t.say(draft, { send: false })
  await t.key('n', { ctrl: true })
  await t.until(`!!${t.find('.start textarea')}`, 'a new chat')
  await t.say('say: The lessons start on Monday.')
  await t.wait(() => t.events().filter(e => e.type === 'turn.done').length === 2, 'the second chat', 60_000)
  const other = await t.wait(async () => { const here = await t.task(); return here !== id && here }, 'the second chat on screen')
  await t.key(',', { ctrl: true })
  await t.click('.skin', 'Dark')
  await t.until('document.documentElement.dataset.theme === "dark"', 'dark colours')
  await t.click('button.nav', 'General')
  await t.click(again)
  await t.wait(() => JSON.parse(read(join(t.data, 'again.json')) || '{}').on, 'the engine setting')
  await t.key('Escape')
  await t.until('!document.querySelector(".set-page")', 'Settings to close')
  await t.key('n', { ctrl: true })
  await t.until(`!!${t.find('.start textarea')}`, 'another new chat')
  await t.say(fresh, { send: false })
  const attachment = win && await attach(t)
  const events = join(t.data, 'chats'), history = readdirSync(events).map(name => join(events, name, 'events.jsonl')).map(file => [file, read(file)])
  assert.equal(history.length, 2)
  await check(true)
  await t.main.shot(join(out, 'before.png'))
  await restart()
  const now = await returned()
  assert.equal(now.version, version)
  assert.deepEqual(now.done, { version, news })
  assert.equal(now.problem, null)
  assert.deepEqual(inventory(target), want)
  if (kind === 'appimage') assert.equal(lstatSync(target).mode & 0o777, 0o750)
  if (kind === 'deb') debIntact(version)
  else assert.deepEqual(readdirSync(apps), [basename(target)])
  if (mac) {
    run('codesign', '--verify', '--deep', '--strict', target)
    assert.equal(run('find', target, '-xattrname', 'com.apple.quarantine'), '')
  }
  await t.click('.nav.upd', 'Jetto is now ' + version)
  for (const line of news) await t.until(`document.querySelector('.upd-d')?.innerText.includes(${str(line)})`, 'the release notes')
  await t.until('document.querySelector(".upd-d").getAnimations({ subtree: true }).every(a => a.playState !== "running")', 'the dialog to open')
  await t.main.shot(join(out, 'updated.png'))
  await t.key('Escape')
  if (!await t.run(`!!${t.find('.start textarea')}`)) await t.key('n', { ctrl: true })
  await t.until(`${t.find('textarea')}?.value === ${str(fresh)}`, 'the draft for the new chat')
  if (attachment) await attachment()
  await t.click(`.nav.task[data-key=${str(other)}]`)
  await t.until('document.querySelector(".chat")?.innerText.includes("The lessons start on Monday.")', 'the other chat')
  await t.click(`.nav.task[data-key=${str(id)}]`)
  await t.until(`document.querySelector('.chat')?.innerText.includes(${str(last)})`, 'the previous answer')
  await t.until(`${t.find('textarea')}?.value === ${str(draft)}`, 'the unsent draft')
  assert.match(read(join(t.top, 'shop/src/cart.js')), /item\.price \* item\.quantity/)
  for (const [file, text] of history) assert.ok(text && read(file).startsWith(text))
  assert.equal(await t.run('document.documentElement.dataset.theme'), 'dark')
  await t.main.shot(join(out, 'draft.png'))
  await t.key(',', { ctrl: true })
  await t.until(`document.querySelector('.skin[aria-checked=true]')?.textContent.trim() === 'Dark'`, 'the explicit theme choice')
  await t.click('button.nav', 'General')
  await t.until(`document.querySelector(${str(again)})?.ariaChecked === 'true'`, 'the engine setting survived')
  await t.key('Escape')
  await t.click(`.nav.task[data-key=${str(id)}]`)
  await t.run(`${t.find('textarea')}.focus()`)
  await t.key('Enter')
  await t.wait(() => t.events().filter(e => e.type === 'turn.done').length === 3, 'another answer', 60_000)
  const [firstChat] = history.find(([, text]) => text.includes('fix the total'))
  const messages = read(firstChat).trim().split('\n').map(row => JSON.parse(row)).filter(e => e.type === 'message.user')
  assert.deepEqual(messages.map(e => e.data.text), ['fix the total', draft])
  await quit()
  if (win) {
    const data = inventory(join(t.data, 'chats'))
    copies.downgrade()
    assert.deepEqual(inventory(join(t.data, 'chats')), data)
  }
}

async function manual({ t, env, pid, open, check, restart, returned, quit }) {
  const old = await open()
  await check()
  // The old window still offers the download after someone installed that version by hand.
  renameSync(target, join(apps, 'previous'))
  unpack(next, apps)
  const installed = lstatSync(target, { bigint: true }).ino, before = pid()
  await restart()
  await until(() => !live(before) || !existsSync(join(t.data, 'update', file)), 'the restart after a manual update')
  assert.ok(!live(before), 'the old window discarded the download instead of restarting')
  const now = await returned()
  assert.equal(now.version, version)
  assert.deepEqual(now.done, { version, news })
  assert.equal(now.problem, null)
  await quit()
  // Even an older request gets the usual reply. Closing the pipe without permission leaves the installation alone.
  const reply = execFileSync(program, ['--finish-update', old.version, digest(first).sha256, '--fake'],
    { env, input: '', encoding: 'utf8', timeout: 10_000 })
  assert.equal(reply, 'waiting\n')
  assert.ok(!existsSync(join(t.data, 'update/refused.txt')))
  assert.equal(lstatSync(target, { bigint: true }).ino, installed)
  assert.deepEqual(inventory(target), want)
}

async function quiet({ t, open, check, returned, command, trace, quit }) {
  await open()
  await check()
  await t.main.send('Emulation.setFocusEmulationEnabled', { enabled: false })
  command('hide')
  const now = await returned(true)
  assert.equal(now.version, version)
  assert.ok(trace().includes('Quiet start.'))
  assert.equal(trace().match(/Window shown\./g)?.length, 1)
  assert.deepEqual(inventory(target), want)
  // A WebContents that has yet to show can report document.hidden as false. Check the native show event.
  command('show')
  await until(() => trace().match(/Window shown\./g)?.length === 2, 'the first show of the new window')
  assert.equal((await state(t)).version, version)
  await quit()
}

async function onQuit({ t, env, paused, open, check, windows, quit }) {
  env.JETTO_TEST_HALT = 'before swap'
  await open()
  delete env.JETTO_TEST_HALT
  await check()
  // Quit calls off a look that still waits for its answer. What that clears away must leave the helper's lock.
  const before = asked.length
  fault = 'silent'
  await t.run('void window.jetto.call("updates", { do: "look" })')
  await until(() => asked.length > before, 'the look to ask')
  await quit()
  fault = undefined
  const helper = await until(paused, 'the helper before the swap', 120_000)
  assert.ok(existsSync(join(t.data, 'update/working.lock')), 'a second start can see the helper')
  process.kill(helper, 'SIGCONT')
  await until(() => !existsSync(join(t.data, 'update/working.lock')), 'the helper to finish')
  assert.deepEqual(inventory(target), want)
  assert.equal(windows(), 1)
  assert.equal(engineLives(t.data), false)
  assert.equal((await open()).version, version)
  await quit()
}

async function closedPipe({ t, env, paused, open, check, restart, pid }) {
  env.JETTO_TEST_HALT = 'before reply'
  await open()
  const original = inventory(target), update = join(t.data, 'update')
  await check()
  await restart()
  const helper = await until(paused, 'the helper before its first reply')
  process.kill(pid(), 'SIGKILL')
  await until(() => !live(pid()), 'the window to close its pipe')
  process.kill(helper, 'SIGCONT')
  await until(() => !live(helper), 'the helper to leave')
  assert.ok(!existsSync(join(update, 'refused.txt')))
  assert.equal(digest(join(update, file)).sha256, digest(next).sha256)
  assert.deepEqual(inventory(target), original)
}

async function silentQuit({ t, env, paused, open, check, command, pid, windows, quit }) {
  env.JETTO_TEST_HALT = 'before reply'
  const old = await open(), original = inventory(target)
  delete env.JETTO_TEST_HALT
  await check()
  command('quit')
  const helper = await until(paused, 'the silent helper at Quit')
  assert.ok(live(pid()) && !engineLives(t.data))
  await until(() => !live(helper) && !live(pid()), 'Quit to give up on the silent helper', 20_000)
  assert.equal(windows(), 1)
  assert.deepEqual(inventory(target), original)
  assert.equal((await open()).version, old.version)
  await quit()
}

async function failedQuit({ t, open, check, windows, quit }) {
  const old = await open(), before = inventory(target)
  await check()
  await quit()
  await until(() => !existsSync(join(t.data, 'update/working.lock')), 'the failed installation to finish')
  assert.equal(windows(), 1)
  const now = await open()
  assert.equal(now.version, old.version)
  assert.equal(now.kind, 'install')
  assert.match(now.problem, /start on this computer/)
  await quit()
  assert.equal((await open()).problem, null)
  await quit()
  assert.deepEqual(inventory(target), before)
}

async function cancelled({ t, env, paused, open, check, restart, kept, pid, quit }) {
  env.JETTO_TEST_HALT = 'unpacked'
  const old = await open(), before = inventory(target), id = pid()
  await check()
  await restart()
  const helper = await until(paused, 'the unpacked folder')
  assert.ok(kept().tried)
  await t.run('void window.jetto.call("updates", { do: "cancel" })')
  await until(() => kept().tried === null, 'the cancellation')
  process.kill(helper, 'SIGCONT')
  await until(async () => !live(helper) && !(await state(t)).doing, 'the helper to leave')
  assert.ok(live(id) && engineLives(t.data))
  assert.equal((await state(t)).version, old.version)
  assert.deepEqual(inventory(target), before)
  assert.deepEqual(readdirSync(apps), [basename(target)])
  await t.run('window.jetto.call("updates", { do: "on", on: false })')
  await quit()
}

async function nested({ t, env, paused, open, check, restart, kept, quit }) {
  // Stop a faulty helper before it could remove even the disposable chat.
  env.JETTO_TEST_HALT = 'before swap'
  await open()
  await t.say('say: Keep this chat.')
  await t.wait(() => t.events().some(e => e.type === 'turn.done'), 'the answer', 60_000)
  await check()
  await restart()
  await until(() => paused() || kept().tried?.told, 'the decision about the nested profile')
  assert.ok(!paused(), 'the helper was about to replace a folder that contains its own data')
  assert.match((await state(t)).problem, /data folder/)
  assert.ok(t.events().some(e => e.type === 'message.user' && e.data.text === 'say: Keep this chat.'))
  await quit()
}

async function denied({ open, check, restart, returned, quit }) {
  const old = await open(), before = inventory(target)
  await check()
  await restart()
  const now = await returned()
  assert.equal(now.version, old.version)
  assert.equal(now.kind, 'install')
  assert.match(now.problem, /permission to install it/)
  assert.deepEqual(inventory(target), before)
  debIntact(old.version)
  await quit()
  assert.equal((await open()).problem, null)
  await quit()
}

function damaged(expected, what) {
  const files = join(work, what), bad = join(files, 'downloads'), tree = join(files, basename(target))
  mkdirSync(bad, { recursive: true })
  if (mac) {
    run('ditto', join(expected, 'Jetto.app'), tree)
    appendFileSync(join(tree, 'Contents/Resources/LICENSE.txt'), 'changed')
    run('tar', '-czf', join(bad, file), '-C', files, 'Jetto.app')
  } else {
    mkdirSync(join(tree, 'app/resources'), { recursive: true })
    writeFileSync(join(tree, 'jetto'), '#!/bin/sh\nexit 0\n', { mode: 0o755 })
    for (const mark of ['app/jetto', 'app/jetto-engine', 'app/resources/app.asar', 'LICENSE.txt', 'third-party.txt']) {
      if (what !== 'incomplete' || mark !== 'third-party.txt') writeFileSync(join(tree, mark), 'test')
    }
    run('tar', '-cJf', join(bad, file), '-C', files, 'Jetto')
  }
  const output = join(files, 'signed')
  sign(bad, output)
  return output
}

function refused(why, words) {
  return async ({ t, open, check, restart, quit, kept }) => {
    if (why === 'foreign') writeFileSync(join(target, 'notes.txt'), 'My notes')
    const old = await open(), before = inventory(target)
    await check()
    if (why === 'changed') {
      const fd = openSync(join(t.data, 'update', file), 'r+')
      try { writeSync(fd, Buffer.from([0])) } finally { closeSync(fd) }
    }
    const mode = lstatSync(apps).mode & 0o777
    if (why === 'permission') chmodSync(apps, 0o555)
    try {
      await restart()
      const no = await until(async () => {
        const s = await state(t)
        return !s.doing && s.problem && s
      }, 'the reason for refusing ' + why)
      assert.equal(no.kind, why === 'changed' ? 'changed' : 'install')
      assert.match(no.problem, words)
      assert.equal(no.version, old.version)
      assert.equal(!!no.ready, why !== 'changed')
      await t.until(`new RegExp(${str(words.source)}, 'i').test(document.querySelector('.upd-d')?.innerText)`, 'the reason on screen')
      await t.main.shot(join(out, why + '.png'))
    } finally { if (why === 'permission') chmodSync(apps, mode) }
    const tried = kept().tried
    if (why !== 'changed') assert.equal(tried.told, true)
    await quit()
    assert.deepEqual(inventory(target), before)
    assert.deepEqual(readdirSync(apps), [basename(target)])
    const again = await open()
    assert.equal(again.version, old.version)
    assert.equal(again.problem, null)
    await quit()
    assert.deepEqual(kept().tried, tried, 'neither Quit retried the failed update')
  }
}

// Stop the helper itself, not a mock of a rename. The install path and all its contents must agree with one build.
function interrupted(step, second = false) {
  return async ({ t, env, paused, pid, trace, kept, windows, open, check, restart, quit, launch, returned }) => {
    const original = inventory(target)
    env.JETTO_TEST_HALT = step
    const old = await open()
    delete env.JETTO_TEST_HALT
    await check()
    await restart()
    const helper = await until(paused, 'the helper at ' + step, 120_000)
    assert.ok(trace().includes(`Helper ${helper} at ${step}.`))
    const before = pid()
    if (step !== 'unpacked') await until(() => !live(before), 'the old window to end')
    if (second) {
      // The computer slept while the helper held the lock.
      const saved = kept()
      saved.tried.at -= 10 * 60_000
      writeFileSync(join(t.data, 'update/state.json'), JSON.stringify(saved))
      const pidOfLauncher = launch()
      // The archive must still be in the shell, before the dynamic loader opens any of the old libraries.
      const inLauncher = () => {
        if (kind !== 'folder') return false
        const proc = '/proc/' + pidOfLauncher
        try {
          return readlinkSync(proc + '/exe') !== join(target, 'app/jetto') &&
            readdirSync(proc + '/fd').some(fd => readlinkSync(proc + '/fd/' + fd) === join(t.data, 'update/working.lock'))
        } catch { return false }
      }
      const inWindow = () => trace().includes('Waiting for the update.')
      await until(() => inLauncher() || inWindow() || windows() > 1, 'the second start')
      assert.ok(kind === 'folder' ? inLauncher() : inWindow())
      assert.equal(windows(), 1)
      assert.equal(engineLives(t.data), false)
      process.kill(helper, 'SIGCONT')
      const now = await returned()
      assert.equal(now.version, version)
      assert.deepEqual(inventory(target), want)
      assert.equal(windows(), 2)
      assert.equal(trace().match(/Started engine /g)?.length, 2)
      await quit()
      return
    }
    process.kill(helper, 'SIGKILL')
    await until(() => !live(helper), 'the stopped helper to die')
    if (step === 'unpacked') {
      await until(async () => (await state(t)).kind === 'install', 'the refusal before the stop')
      await quit()
    }
    const changed = step === 'after swap' || step === 'before reopening'
    assert.deepEqual(inventory(target), changed ? want : original)
    const now = await open()
    assert.equal(now.version, changed ? version : old.version)
    if (changed) assert.deepEqual(now.done, { version, news })
    else assert.equal(now.kind, step === 'unpacked' ? null : 'install')
    await quit()
  }
}

let want, checkSandbox, copies
try {
  sign(to, web)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const expected = join(work, 'expected')
  mkdirSync(expected)
  if (win) copies = await windowsCopies({ first, next, expected, target, work, inventory })
  else unpack(next, expected)
  want = inventory(join(expected, kind === 'deb' ? 'opt/jetto' : basename(target)))
  if (hosted && (kind === 'appimage' || kind === 'folder')) {
    checkSandbox = sandbox(kind === 'folder' ? join(target, 'app/jetto') : target)
  }
  const test = async (label, body) => {
    await install()
    assert.notDeepEqual(inventory(target), want)
    await trial(label, body)
  }
  if (kind === 'deb') {
    install()
    rootRefusals(keys, run(program, '--version'), version)
    report('refused a foreign key, repeat, downgrade, changed package, long list and writable installation as root.')
    permission(false)
    await trial('opened the previous version and explained the denied permission once.', denied)
    permission(true)
  }
  if (kind === 'folder') {
    install()
    assert.deepEqual(readdirSync(target).sort(), archiveTop, 'the updater knows every name shipped at the top of the archive')
    await trial('kept a file that shared the folder with Jetto.', refused('foreign', /other files in Jetto’s folder/))
    await test('kept the download without a refusal when the window closed before the helper replied.', closedPipe)
    await test('gave up on a silent helper at Quit and opened the original copy again.', silentQuit)
    await test('opened an update already installed by hand without replacing it.', manual)
    install()
    await trial('protected a data folder inside the installation.', nested, true)
  }
  await test('updated to ' + version + ' after a click and kept both chats, drafts and settings.', click)
  if (kind === 'appimage' || mac || win) await test('came back in the tray with no visible window.', quiet)
  if (win) {
    await windowsTests({ test, target, program, version, inventory, want, until, live, out })
    await test('refused a file changed after the download.', refused('changed', /changed/))
  }
  else if (kind !== 'deb') await test('installed after Quit without reopening.', onQuit)
  if (kind !== 'deb' && !win) {
    for (const step of ['waiting', 'unpacked', 'before swap', 'after swap', 'before reopening']) {
      await test('opened a whole installation after SIGKILL at ' + step + '.', interrupted(step))
    }
    await test('waited on a second start and opened just one new window.', interrupted('before swap', true))
    await test('refused a file changed after the download.', refused('changed', /changed/))
  }
  if (kind === 'folder' || mac) {
    if (kind === 'folder') await test('cancelled after unpacking with the same window and engine still running.', cancelled)
    await test('explained a read-only folder once and left it alone.', refused('permission', /write in its folder/))
    const cases = mac ? [['signature', /signature is broken/]] :
      [['incomplete', /hold all files/], ['start', /start on this computer/]]
    for (const [why, words] of cases) {
      serving = damaged(expected, why)
      await test('explained the failure once and left the previous version in place (' + why + ').', refused(why, words))
      if (why === 'start') await test('saved a refusal after Quit for the next start only.', failedQuit)
    }
  }
} finally {
  server.close()
  server.closeAllConnections()
  await Promise.all([gone(apps), gone(work)])
}
