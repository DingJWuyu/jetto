// After each Vite build, before cargo build or pack: node ui/test/window/compare.mjs --prepare <ui/dist>
// Then: node ui/test/window/compare.mjs <Tauri release> <Electron folder> [5|5000] [--once|--times|--focus]
import { strict as assert } from 'node:assert'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { loadavg, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { setTimeout as wait } from 'node:timers/promises'

// The ordinary Electron build deliberately has no debugging port. Give both release pages the same
// small driver at build time. The existing offscreen Save as records the proposed name in outside.txt.
async function measure() {
  const call = (key, ...args) => window.jetto ? window.jetto.call(key, ...args) : window.__TAURI_INTERNALS__.invoke(key, ...args)
  const data = await call('data_folder')
  if (!/[\\/]jetto-compare-\w+[\\/](Tauri|Electron)$/.test(data)) return
  const tell = name => call('save_text', { name: 'compare ' + name, text: '' })
  const twoFrames = () => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))
  const $ = s => document.querySelector(s)
  const row = i => $('.nav.task[data-key="T' + i + '"]')
  const visible = el => {
    const r = el.getBoundingClientRect()
    return r.height > 0 && r.width > 0 && el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
  }
  const until = (what, look) => new Promise((resolve, reject) => {
    const changed = new MutationObserver(check)
    const timer = setTimeout(() => { changed.disconnect(); reject(Error(what)) }, 15000)
    function check() {
      const result = look()
      if (result) { clearTimeout(timer); changed.disconnect(); resolve(result) }
    }
    changed.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true })
    check()
  })
  try {
    const box = await until('the message box', () => {
      const e = $('.box textarea')
      return row(0) && e && !e.disabled && e
    })
    if (document.activeElement !== box) throw Error('the active message box')
    if (box.value) box.select()
    document.execCommand('insertText', false, 'x')
    await twoFrames()
    if (box.value !== 'x' || !visible(box) || document.hidden) throw Error('the typed letter')
    const typed = Date.now()
    await tell('typed ' + typed + ' ' + Number(document.hasFocus()))
    // Offscreen, Show in folder checks the path without opening a file manager.
    // The controller creates this file only after the system has shown the window.
    while (!await call('show_in_folder', { project: 'P0', path: 'shown' }).then(() => true, () => false)) {
      if (Date.now() - typed > 40000) throw Error('the window observer')
      await new Promise(done => setTimeout(done, 25))
    }
    if (box.value !== 'x' || !visible(box) || document.hidden) throw Error('the letter in the open window')
    box.select()
    document.execCommand('delete')
    if (box.value) throw Error('clearing the draft')
    await tell('cleared ' + Date.now())
    // Give the controller time to measure an idle window before the chat view and its scripts load.
    const quick = data.includes('jetto-compare-quick')
    if (!quick) {
      await new Promise(done => setTimeout(done, 10000))
      if (document.hidden) throw Error('the open window')
      await tell('idle ' + Number(document.hasFocus()))
      const moved = () => { void tell('changed focus') }
      window.addEventListener('focus', moved)
      window.addEventListener('blur', moved)
      await new Promise(done => setTimeout(done, 85000))
      window.removeEventListener('focus', moved)
      window.removeEventListener('blur', moved)
    }
    for (let round = 0; round < 5; round++) {
      const times = []
      for (let i = 0; i < 5; i++) {
        const button = row(i)
        if (!button || !visible(button)) throw Error('chat button ' + i)
        const answer = 'Order ' + i + ' is complete.'
        const start = performance.now()
        // A mouse press gives the button focus before the click. click() alone leaves
        // the editor focused while React removes it. Include the focus change in the time.
        button.focus({ preventScroll: true })
        button.click()
        const message = await until('the answer in chat ' + i, () =>
          [...document.querySelectorAll('[data-chat] .md p')].find(p => p.textContent === answer))
        await twoFrames()
        const elapsed = performance.now() - start
        if (!visible(message) || document.hidden) throw Error('the final message in chat ' + i)
        times.push(elapsed.toFixed(2))
      }
      await tell('round ' + round + ' ' + times.join(' '))
    }
    // The next launch should open the same empty composer.
    const next = [...document.querySelectorAll('button.nav')].find(b => b.querySelector('span')?.textContent === 'New task')
    next.click()
    await until('New task', () => $('.start textarea'))
    await twoFrames()
    if (window.jetto) await call('window', { do: 'close' })
    else await call('plugin:window|close', { label: 'main' })
  } catch (error) { await tell('failed ' + error.message) }
}

function prepare(dist) {
  const html = readFileSync(join(dist, 'index.html'), 'utf8')
  const script = /<script type="module"[^>]* src="(\.\/assets\/index-[\w-]+\.js)"/.exec(html)
  if (!script) throw Error('Missing Vite entry')
  const path = join(dist, script[1])
  if (readFileSync(path, 'utf8').includes('jetto-compare-')) throw Error('Run the Vite build again before preparing this copy')
  appendFileSync(path, '\n;(' + measure + ')()\n')
}

if (process.argv[2] === '--prepare') {
  prepare(process.argv[3])
  process.exit(0)
}

const args = process.argv.slice(2)
const mode = args.at(-1)?.startsWith('--') ? args.pop() : ''
const [old, current, which] = args
if (!old || !current || args.length > 3 || (which && !['5', '5000'].includes(which)) || !['', '--once', '--times', '--focus'].includes(mode))
  throw Error('Use compare.mjs <Tauri release> <Electron folder> [5|5000] [--once|--times|--focus]')
const mac = process.platform === 'darwin', windows = process.platform === 'win32', end = windows ? '.exe' : ''
const quick = mode === '--times', focus = mode === '--focus', turns = focus || mode === '--once' ? 1 : 5
if (focus && (process.platform !== 'linux' || process.env.WAYLAND_DISPLAY)) throw Error('--focus needs a private X server')
const hosted = process.env.GITHUB_ACTIONS === 'true' && process.env.RUNNER_ENVIRONMENT === 'github-hosted'
if (!hosted && process.env.JETTO_COMPARE_DISPLAY !== '1') throw Error('Use a private display and set JETTO_COMPARE_DISPLAY=1')
const bins = { Tauri: resolve(old), Electron: resolve(current, mac ? 'Jetto.app/Contents/MacOS' : '.') }
const python = windows ? 'python' : 'python3', counter = join(import.meta.dirname, 'compare-data.py')
const helper = (action, arg, value) => {
  const text = execFileSync(python, ['-I', counter, action, String(arg), String(value)],
    { encoding: 'utf8', windowsHide: true, timeout: 120000 })
  return text && JSON.parse(text)
}
const median = values => {
  const sorted = [...values].sort((a, b) => a - b), n = sorted.length
  assert(n && sorted.every(Number.isFinite))
  return (sorted[(n - 1) >> 1] + sorted[n >> 1]) / 2
}

const run = (program, ...args) => execFileSync(program, args, { encoding: 'utf8', windowsHide: true, timeout: 5000 })
const niri = process.platform === 'linux' && process.env.WAYLAND_DISPLAY && process.env.NIRI_SOCKET

// A bare X server gives the first window under the pointer the keyboard. Wayland lets
// the compositor decide. Where a desktop activated Jetto, return the focus before sampling.
function away(pid) {
  if (mac) run('open', '-a', 'Finder')
  else if (!process.env.WAYLAND_DISPLAY) run('xdotool', 'windowfocus', '0')
  else if (niri && JSON.parse(run('niri', 'msg', '-j', 'focused-window'))?.pid === pid)
    run('niri', 'msg', 'action', 'focus-window-previous')
}

// A tiled window can be entirely out of view after the focus moved. Wayland then stops sending frames.
function showForSwitches(pid) {
  if (!niri) return
  const window = JSON.parse(run('niri', 'msg', '-j', 'windows')).find(w => w.pid === pid)
  if (window && !window.is_focused) run('niri', 'msg', 'action', 'focus-window', '--id', String(window.id))
}

function cpu(a, b) {
  const ids = Object.keys(a.processes)
  if (ids.some(id => !b.processes[id])) throw Error('A process ended during the idle sample')
  const seconds = Object.entries(b.processes).reduce((sum, [id, p]) => sum + p.cpu - (a.processes[id]?.cpu ?? 0), 0)
  assert(seconds >= -1e-9 && b.at - a.at >= 60)
  return Math.max(seconds, 0) * 100 / (b.at - a.at)
}

async function turn(top, name, count, warm) {
  const data = join(top, name), home = join(top, name + 'Home'), outside = join(data, 'outside.txt')
  const bin = bins[name], file = join(bin, 'jetto' + end), engine = join(bin, 'jetto-engine' + end)
  assert(existsSync(file) && existsSync(engine), 'Both programs must be present')
  if (warm) {
    mkdirSync(home, { mode: 0o700 })
    mkdirSync(data, { mode: 0o700 })
    cpSync(join(top, 'seed'), data, { recursive: true })
  }
  const marker = join(top, 'Project 1', 'shown')
  for (const f of [outside, join(data, 'closed.once'), marker]) rmSync(f, { force: true })
  const env = {
    ...process.env, JETTO_POS: '20,40', JETTO_DATA: data, HOME: home, USERPROFILE: home,
    XDG_CONFIG_HOME: join(home, 'config'), XDG_CACHE_HOME: join(home, 'cache'),
    GIT_CONFIG_GLOBAL: join(home, 'none'), GIT_CONFIG_NOSYSTEM: '1', ...(windows && { LOCALAPPDATA: home }),
  }
  const args = ['--fake']
  if (process.platform === 'linux' && env.WAYLAND_DISPLAY && name === 'Electron') args.push('--ozone-platform=wayland')
  // Restore Xvfb's initial PointerRoot focus. The previous idle sample set it to None.
  if (process.platform === 'linux' && !env.WAYLAND_DISPLAY) run('xdotool', 'windowfocus', '1')
  // A hidden page can draw two frames before the system shows the window.
  const observer = spawn(python, ['-I', counter, 'shown', '', ''], { stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true, timeout: 45000 })
  const messages = createInterface({ input: observer.stdout })[Symbol.asyncIterator]()
  assert.equal((await messages.next()).value, 'ready', 'The window observer did not start')
  const load = loadavg()[0], start = Date.now()
  const child = spawn(file, args, { env, stdio: 'ignore' })
  observer.stdin.end(String(child.pid) + '\n')
  const exit = once(child, 'exit')
  let other
  let failed = false
  function read() {
    if (child.exitCode !== null || child.signalCode) throw Error(name + ' ended early')
    const log = existsSync(outside) ? readFileSync(outside, 'utf8') : ''
    const error = /save compare failed (.*)/.exec(log)
    if (error) throw Error(name + ' could not measure ' + error[1])
    return log
  }
  async function until(what, get, pause = 25, timeout = 40000) {
    const begin = Date.now()
    for (;;) {
      const value = get(read())
      if (value) return value
      if (Date.now() - begin > timeout) throw Error(name + ' did not report ' + what)
      await wait(pause)
    }
  }
  const sample = kind => helper('sample', child.pid, kind)
  try {
    const typed = await until('the typed letter. Did both builds use --prepare?', log => /save compare typed (\d+) (\d)/.exec(log))
    const drawn = +typed[1] - start, shown = Number((await messages.next()).value) - start
    assert(drawn > 0 && shown > 0, name + ' did not show its window')
    const first = Math.max(drawn, shown)
    writeFileSync(marker, '')
    const cleared = await until('the cleared draft', log => /save compare cleared (\d+)/.exec(log))
    assert(+cleared[1] >= start + first, name + ' cleared the letter too soon')
    console.log(name, count, warm ? 'warm-up' : 'start', first, 'ms, drawn', drawn, 'shown', shown, 'cleared', +cleared[1] - start, 'load', load, 'focused', typed[2])
    if (warm) {
      if (!quick) sample('memory')
      await until('the full chat index', () => helper('indexed', data, count), 500, 480000)
      return
    }
    let memory, open, tray
    if (!quick) {
      if (focus) run('xdotool', 'search', '--onlyvisible', '--pid', String(child.pid), '--name', 'Jetto', 'windowfocus')
      // The desktop can activate the window after the editor has taken the letter.
      else if (windows) {
        await wait(1000)
        other = spawn(python, ['-I', counter, 'unfocus', String(child.pid), ''], { windowsHide: true, stdio: 'inherit' })
      } else if (niri || mac) { await wait(1000); away(child.pid) }
      else if (typed[2] === '1') away(child.pid)
      const state = await until('an open window', log => /save compare idle (\d)/.exec(log))
      if (other && other.exitCode !== null) throw Error('The comparison window closed')
      assert.equal(state[1], focus ? '1' : '0', name + ' has the wrong focus')
      await wait(start + 30000 - Date.now())
      const used = sample('memory')
      memory = Object.values(used.processes).reduce((n, p) => n + p.bytes, 0) / 1048576
      console.log(name, 'memory', memory.toFixed(2), 'MiB', Object.values(used.processes).map(p => p.name + '=' + (p.bytes / 1048576).toFixed(1)).join(' '))
      await wait(Math.max(0, +cleared[1] + 30000 - Date.now()))
      const before = sample('cpu')
      await wait(60000)
      open = cpu(before, sample('cpu'))
      assert(!read().includes('save compare round'), 'A switch fell inside the open sample')
      assert(!read().includes('save compare changed focus'), 'Focus changed during the sample')
      if (focus) return { first, drawn, shown, memory, open, switches: [], load }
      other?.kill()
      showForSwitches(child.pid)
    }
    await until('the hidden window', () => existsSync(join(data, 'closed.once')))
    const rounds = [...read().matchAll(/^save compare round (\d) ([0-9. ]+)\r?$/gm)]
    assert.deepEqual(rounds.map(r => +r[1]), [0, 1, 2, 3, 4])
    const switches = rounds.slice(1).flatMap(r => r[2].split(' ').map(Number))
    assert(switches.length === 20 && switches.every(ms => ms > 0))
    const change = median(switches)
    console.log(name, 'switch', change.toFixed(2), 'ms', ...switches)
    if (!quick) {
      await wait(30000)
      const hidden = sample('cpu')
      await wait(60000)
      tray = cpu(hidden, sample('cpu'))
      read()
    }
    return { first, drawn, shown, change, memory, open, tray, switches, load }
  } catch (error) {
    failed = true
    throw error
  } finally {
    observer.kill()
    other?.kill()
    child.kill('SIGKILL')
    await exit
    const stopped = spawnSync(engine, ['--stop'], { env, timeout: 25000, windowsHide: true, stdio: 'ignore' })
    if (!failed && stopped.status !== 0) throw Error(name + ' engine did not stop')
  }
}

const output = resolve('compare' + mode.slice(1) + '.tsv')
const columns = ['first', 'change', 'memory', 'open', 'tray', 'drawn', 'shown']
const labels = ['start_ms', 'switch_ms', 'MiB', focus ? 'focus_pct' : 'open_pct', 'tray_pct', 'drawn_ms', 'shown_ms']
writeFileSync(output, ['tasks', 'window', 'turn', ...labels, 'load', 'switches_ms'].join('\t') + '\n')
const result = []
for (const count of which ? [+which] : focus ? [5] : [5, 5000]) {
  const top = mkdtempSync(join(realpathSync(mac ? '/tmp' : tmpdir()), quick ? 'jetto-compare-quick' : 'jetto-compare-'))
  try {
    helper('make', join(top, 'seed'), count)
    const all = { Tauri: [], Electron: [] }
    for (let round = 0; round <= turns; round++) {
      for (const name of Object.keys(bins)) {
        const row = await turn(top, name, count, !round)
        if (!row) continue
        all[name].push(row)
        const line = [count, name, round, ...columns.map(key => row[key]?.toFixed(3)), row.load, row.switches.join(' ')].join('\t')
        appendFileSync(output, line + '\n')
        console.log(line)
      }
    }
    for (const [name, rows] of Object.entries(all)) {
      const values = columns.map(key => rows[0][key] == null ? null : +median(rows.map(r => r[key])).toFixed(3))
      result.push({ tasks: count, window: name, ...Object.fromEntries(labels.map((key, i) => [key, values[i]])) })
      appendFileSync(output, [count, name, turns === 1 ? 'trial' : 'median', ...values, '', ''].join('\t') + '\n')
    }
  } finally { rmSync(top, { recursive: true, force: true, maxRetries: 12, retryDelay: 200 }) }
}
console.table(result)
