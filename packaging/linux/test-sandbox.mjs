// Only the disposable Ubuntu job grants or denies permission. The screenshots use real GTK dialogs.
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { appendFileSync, copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { helpers, hosted, sleep } from '../../ui/test/e2e/lib.mjs'
import { go, openTab } from '../../ui/test/e2e/tab.mjs'
import { chat, open, sees } from '../../ui/test/e2e/things.mjs'
import { cdp, gone } from '../../ui/test/window/kit.mjs'
import { sandbox } from './test-installed.mjs'

assert(hosted && process.platform === 'linux')
const [mode, source] = process.argv.slice(2)
const out = process.env.E2E_OUT
const read = file => existsSync(file) ? readFileSync(file, 'utf8') : ''
const rule = path => '/etc/apparmor.d/dev.jetto.' + createHash('sha256').update(path).digest('hex').slice(0, 8)
const prompt = 'Question ["Protect web pages and files?","Allow","Not now"]'
const restart = 'Question ["Restart Jetto?","Restart now","Later"]'
const refused = 'Question ["Protection is off","OK"]'
const busy = 'Question ["Jetto","Quit the window","Cancel"]'
const elsewhere = 'Question ["Jetto has moved","OK"]'
const turns = (t, type) => t.events().filter(e => e.type === type).length
const filename = 'shield.html'
const files = { [filename]: '<!doctype html><h1>Still</h1><script>document.querySelector("h1").textContent="Running"</script>' }

async function privacy(t) {
  await t.key(',', { ctrl: true })
  await t.click('button.nav', 'Privacy')
  await t.until('!!document.querySelector(".set-privacy")', 'Privacy')
}

async function without(t) {
  await chat(t, files)
  await sees(t, 'Ready.', '[data-chat] .md p')
  await open(t, filename)
  await sees(t, 'Scripts are off', '.see-l')
  await sees(t, 'Open in your browser', '.see-l')
  assert.doesNotMatch(await t.text(), /Run scripts/)
  assert.equal(await t.main.frame('/page/', 'document.querySelector("h1").innerText'), 'Still')
  assert(await t.run('!!document.querySelector("[data-tab=files]") && !document.querySelector("[data-tab=web]")'))
  const task = await t.task(), project = t.list().get(task).project
  assert(task && project)
  const unavailable = 'This is not available in this version of Jetto.'
  for (const [call, args] of [
    ['browser', { task, project, what: { do: 'open', path: filename } }],
    ['see_page', { task, path: filename, scripts: true, net: false }],
  ]) {
    const why = await t.run((name, args) => window.jetto.call(name, args).then(() => null, e => e.text ?? e), call, args)
    assert.equal(why, unavailable, call)
  }
  await t.say('page: ' + JSON.stringify({ do: 'open', at: filename }))
  await sees(t, unavailable, '[data-chat] .md p')
  console.log('Not now: the agent answered, the file opened, both controls were absent, both calls were refused, and an agent that asked for the tab heard so.')
  return task
}

async function withTab(t, task) {
  if (task) await t.click('.nav.task[data-key="' + task + '"]')
  else await chat(t, files)
  const tab = await openTab(t)
  if (task) assert.equal(tab.task, task)
  await go(t, filename)
  const page = await t.w.page(p => p.url.endsWith('/' + filename))
  try { await page.until('document.querySelector("h1")?.innerText === "Running"', 'the script in the browser tab') }
  finally { page.close() }
}

async function trial(test) {
  const top = mkdtempSync(join(tmpdir(), 'jetto-permission-'))
  const data = join(top, 'data'), home = join(top, 'home'), profile = join(data, 'webview/chromium')
  const log = join(top, 'trace'), kept = join(profile, 'sandbox.json'), outside = join(data, 'outside.txt')
  const programs = join(top, 'Café *{')
  for (const dir of [home, data, programs]) mkdirSync(dir, { mode: 0o700 })
  const image = join(programs, 'Jetto.AppImage'), folder = join(programs, 'Jetto'), launcher = join(folder, 'jetto')
  const sourceImage = resolve(source, 'Jetto-linux-x64.AppImage'), sourceFolder = resolve(source, 'Jetto')
  const w = { top, data }, t = helpers(w)
  const command = word => appendFileSync(log + '.commands', word + '\n')
  const env = {
    ...process.env, HOME: home, XDG_CONFIG_HOME: join(home, 'config'), XDG_CACHE_HOME: join(home, 'cache'),
    GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(home, 'none'), JETTO_DATA: data, JETTO_TEST_LOG: log,
    JETTO_TEST_ASK: '1', JETTO_FAKE_SPEED: '20', JETTO_FAKE_COMMAND_GATE: '1',
  }
  let at = 0, pid, child
  const trace = () => read(log).slice(at)
  async function connect(enabled, quiet = false) {
    await t.wait(() => {
      if (child) assert.equal(child.exitCode ?? child.signalCode, null, 'the launcher ended before the window opened')
      return trace().includes(quiet ? 'Quiet start.' : 'Window shown.')
    }, 'the window to start', 40_000)
    pid = Number(readlinkSync(join(profile, 'SingletonLock')).split('-').at(-1))
    assert(pid > 0 && readlinkSync('/proc/' + pid + '/exe').endsWith('/jetto'))
    const port = Number(read(join(profile, 'DevToolsActivePort')).split('\n')[0])
    w.page = filter => cdp(port, filter)
    w.main = await w.page(p => p.url === 'jetto://app/')
    await w.main.send('Emulation.setFocusEmulationEnabled', { enabled: true })
    assert.deepEqual(await t.run('window.jetto.can'), { browser: enabled, scripts: enabled })
    if (enabled) {
      await t.wait(() => sandbox(pid), 'Seccomp: 2 and no --no-sandbox in the process tree')
      assert(!trace().includes(prompt))
      assert(await t.run('window.jetto.call("allow_sandbox").then(() => false, () => true)'))
    } else assert(read('/proc/' + pid + '/cmdline').split(/[\s\0]+/).includes('--no-sandbox'))
  }
  async function start(path, enabled = false, { theme, quiet } = {}) {
    at = read(log).length
    const colors = theme ? { JETTO_TEST_THEME: theme, GTK_THEME: theme === 'dark' ? 'Adwaita:dark' : 'Adwaita' } : {}
    child = spawn(path, quiet ? ['--fake', '--tray'] : ['--fake'], { env: { ...env, ...colors, JETTO_POS: theme ? undefined : '20,40' }, stdio: 'ignore' })
    child.unref()
    await connect(enabled, quiet)
  }
  async function close() {
    assert.deepEqual(await w.main.wrong(), [])
    await t.calm()
    w.main.close()
    command('quit')
    await t.wait(() => !existsSync('/proc/' + pid + '/exe'), 'Quit')
    assert(trace().includes('Window quitting.'))
    assert(!trace().includes('Quit cancelled.'))
    if (child) await t.wait(() => child.exitCode === 0, 'the launcher to finish')
    pid = undefined
  }
  async function answer(question, yes) {
    await t.wait(() => trace().includes(question), question)
    at = read(log).length
    command(yes ? 'yes' : 'no')
  }
  async function allow(path) {
    assert(!existsSync(rule(path)))
    await answer(prompt, true)
    await t.wait(() => trace().includes(restart) || trace().includes(refused), 'the result from pkexec')
    assert(trace().includes(restart), read(outside))
    assert.equal(statSync(rule(path)).uid, 0)
    assert.match(read(rule(path)), /flags=\(unconfined\) \{\n  userns,\n\}\n$/)
    assert.equal(JSON.parse(read(kept))[path], true)
  }
  async function again() {
    const old = pid, launcher = child
    await t.calm()
    w.main.close()
    child = undefined
    await answer(restart, true)
    await connect(true)
    assert(trace().includes('Window quitting.') && old !== pid && !existsSync('/proc/' + old + '/exe'))
    await t.wait(() => launcher.exitCode === 0, 'the previous launcher to finish')
  }
  try {
    await test({ t, data, programs, folder, launcher, image, sourceImage, sourceFolder, start, close, trace, command, answer, allow, again, kept, outside })
  } catch (error) {
    // Stopping the engine below can fail as well and would hide this one.
    console.error(read(log), read(outside), error)
    throw error
  } finally {
    w.main?.close()
    if (pid && existsSync('/proc/' + pid + '/exe')) {
      command('end')
      await t.wait(() => !existsSync('/proc/' + pid + '/exe'), 'the test window to end')
    }
    if (existsSync(join(data, 'engine.address'))) {
      const engine = [...read(log).matchAll(/^Started engine (\d+)\./gm)].at(-1)?.[1]
      if (engine && existsSync('/proc/' + engine + '/exe')) execFileSync('/proc/' + engine + '/exe', ['--stop'], { env, timeout: 25_000 })
    }
    if (child && child.exitCode === null && !child.signalCode) child.kill()
    await gone(top)
  }
}

async function picture(theme, { t, start, close, launcher, folder, sourceFolder, kept }) {
  cpSync(sourceFolder, folder, { recursive: true })
  await start(launcher, false, { theme })
  const id = await t.wait(() => {
    try { return execFileSync('xdotool', ['search', '--onlyvisible', '--name', '^Protect web pages and files'], { encoding: 'utf8' }).trim() }
    catch { return false }
  }, 'the native permission question')
  await sleep(250)
  mkdirSync(out, { recursive: true })
  execFileSync('import', ['-window', 'root', join(out, 'Question ' + theme + '.png')])
  execFileSync('xdotool', ['windowfocus', '--sync', id, 'key', 'Escape'])
  await t.wait(() => existsSync(kept), 'Not now')
  assert.equal(JSON.parse(read(kept))[join(folder, 'app/jetto')], false)
  await privacy(t)
  await sees(t, 'Run scripts are off', '.set-privacy')
  await t.main.mouse(350, 100, 'mouseMoved')
  await sees(t, 'Copy the folder', '.set-privacy')
  assert.equal(await t.run('document.documentElement.dataset.theme'), theme)
  await sleep(250)
  await t.main.shot(join(out, 'Privacy ' + theme + '.png'))
  await close()
  console.log('The system question and Privacy in ' + theme + '.')
}

// Only the first message of a pretend agent can hold its first command.
async function work(t) {
  const gate = join(t.data, 'wait-for-desk'), before = turns(t, 'turn.done')
  writeFileSync(gate, '')
  await t.say('first: echo apple\nsay: The apples are ready.')
  await t.wait(() => turns(t, 'turn.started') === before + 1, 'the working agent')
  await t.until('!!document.querySelector(".chat .box textarea")', 'the follow-up box')
  return async () => {
    assert.equal(turns(t, 'turn.done'), before)
    rmSync(gate)
    await t.wait(() => turns(t, 'turn.done') === before + 1, 'the agent to finish')
  }
}

async function quitFirst({ t, image, sourceImage, start, close, trace, command, kept, answer }) {
  copyFileSync(sourceImage, image)
  await start(image, false, { quiet: true })
  const finish = await work(t)
  assert(!trace().includes('Window shown.'))
  command('quit')
  await t.wait(() => trace().includes(busy), 'Quit to bring the window forward')
  assert(trace().includes('Window shown.') && !trace().includes(prompt))
  await answer(busy, false)
  await finish()
  await t.wait(() => trace().includes('Quit cancelled.'), 'the cancelled Quit')
  assert(!existsSync(kept))
  await answer(prompt, false)
  await t.wait(() => existsSync(kept), 'the answer after Quit')
  assert.equal(JSON.parse(read(kept))[image], false)
  await close()
  console.log('A quiet start waited for Quit to be cancelled before asking for permission.')
}

// A chat with its own window can be the first one on the screen, for example from the tray menu.
async function chatFirst({ t, data, image, sourceImage, start, close, trace, command, kept, answer }) {
  copyFileSync(sourceImage, image)
  await start(image)
  await answer(prompt, false)
  await t.wait(() => existsSync(kept), 'the first answer')
  await chat(t)
  const task = await t.task()
  await close()
  rmSync(kept)
  writeFileSync(join(data, 'windows.json'), JSON.stringify([{ task, kept: null, top: false, wide: null }]))
  await start(image, false, { quiet: true })
  command('act open|' + task)
  await t.wait(() => trace().includes('Chat ' + task + ' shown.'), 'the separate chat')
  assert(!trace().includes('Window shown.'))
  await answer(prompt, false)
  await t.wait(() => existsSync(kept), 'the answer on the chat')
  command('show')
  await t.wait(() => trace().includes('Window shown.'), 'the main window')
  await sleep(250)
  assert(!trace().includes(prompt))
  await close()
  console.log('After a quiet start, the separate chat that opened first asked for permission, once.')
}

async function appImage({ t, image, sourceImage, start, close, trace, kept, answer, allow, again }) {
  copyFileSync(sourceImage, image)
  await start(image)
  await answer(prompt, false)
  await t.wait(() => existsSync(kept), 'the choice for the AppImage')
  assert.equal(JSON.parse(read(kept))[image], false)
  const task = await without(t)
  await close()
  await start(image)
  assert(!trace().includes(prompt))
  await t.click('aside[aria-label=Tasks] .nav', 'New task')
  await t.until('!!document.querySelector(".start textarea")', 'a new task')
  await t.mode('Full access')
  const finish = await work(t)
  await privacy(t)
  await t.click('.set-privacy button', 'Allow')
  await allow(image)
  await answer(restart, true)
  await answer(busy, false)
  await t.wait(() => trace().includes('Quit cancelled.'), 'the cancelled restart')
  const moved = image + '.moved'
  await t.click('.set-privacy button', 'Restart Jetto')
  await answer(restart, true)
  await t.wait(() => trace().includes(busy), 'Quit to ask about the working agent')
  renameSync(image, moved)
  await answer(busy, true)
  await answer(elsewhere, true)
  await t.until('!document.documentElement.inert', 'the text boxes after the last check')
  assert(!trace().includes('Window quitting.'))
  renameSync(moved, image)
  await finish()
  await t.click('.set-privacy button', 'Restart Jetto')
  await again()
  await withTab(t, task)
  await close()
  console.log('Settings granted permission. Quit protected the working agent. After restart the tab ran a local page with Seccomp: 2.')

  const old = statSync(image).ino
  copyFileSync(sourceImage, image + '.new')
  renameSync(image + '.new', image)
  assert.notEqual(statSync(image).ino, old)
  await start(image, true)
  await close()
  renameSync(image, moved)
  await start(moved)
  await answer(prompt, false)
  await t.wait(() => JSON.parse(read(kept))[moved] === false, 'a choice for the new path')
  assert(existsSync(rule(image)) && !existsSync(rule(moved)))
  await close()
  console.log('A new AppImage at the same path kept permission. A move asked again.')
}

async function archive({ t, folder, launcher, sourceFolder, start, close, answer, allow, again }) {
  cpSync(sourceFolder, folder, { recursive: true })
  const path = join(folder, 'app/jetto')
  await start(launcher)
  await allow(path)
  await answer(restart, false)
  await privacy(t)
  await t.click('.set-privacy button', 'Restart Jetto')
  await again()
  await withTab(t)
  await close()
  renameSync(folder, folder + '.old')
  cpSync(sourceFolder, folder, { recursive: true })
  assert.notEqual(statSync(path).ino, statSync(join(folder + '.old', 'app/jetto')).ino)
  await start(launcher, true)
  await close()
  console.log('Allow on the first archive start restored the tab. A replacement folder kept Seccomp: 2.')
}

async function deny({ t, image, sourceImage, start, close, answer, trace, outside, kept }) {
  copyFileSync(sourceImage, image)
  await start(image)
  await answer(prompt, true)
  await answer(refused, true)
  assert.equal(read(outside).split('Permission was not granted.').length, 2)
  assert.equal(JSON.parse(read(kept))[image], false)
  assert(!existsSync(rule(image)))
  await t.say('say: Still here.')
  await sees(t, 'Still here.', '[data-chat] .md p')
  await close()
  await start(image)
  assert(!trace().includes('Question ['))
  assert.equal(read(outside).split('Permission was not granted.').length, 2)
  await close()
  console.log('Polkit refused. Jetto explained once, wrote no profile and answered in the visible chat.')
}

if (mode === 'allow') {
  await trial(quitFirst)
  await trial(chatFirst)
  await trial(appImage)
  await trial(archive)
  for (const theme of ['light', 'dark']) await trial(test => picture(theme, test))
} else if (mode === 'deny') await trial(deny)
else if (mode === 'normal') {
  for (const path of process.argv.slice(3).filter(x => x !== '--electron')) await trial(async ({ t, start, close, kept }) => {
    await start(resolve(path), true)
    await privacy(t)
    assert.doesNotMatch(await t.text(), /Shield web pages and files/)
    assert(!existsSync(kept))
    await close()
    console.log('Sandboxed without a question: ' + path.split('/').at(-1))
  })
} else throw Error('Expected allow, deny or normal.')
