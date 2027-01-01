// The real, unpacked program. The test archive alone writes a DevTools port into its own Chromium profile.
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { cdp, exe, gone, hosted, sleep, windows } from './kit.mjs'

const mac = process.platform === 'darwin'
const read = file => {
  try { return readFileSync(file, 'utf8') }
  catch (e) { if (['ENOENT', 'EBUSY', 'EPERM'].includes(e.code)) return ''; throw e }
}
const alive = pid => { try { process.kill(pid, 0); return true } catch { return false } }

// A flow can supply other programs, seed the data folder and collect logs if the window cannot open.
export async function withWindow(web, use, env = {}, seed, { programs = process.argv[2], lost } = {}) {
  let bin, program, engine
  function select(folder) {
    bin = resolve(folder, mac ? (existsSync(join(folder, 'Contents/MacOS/jetto')) ? 'Contents/MacOS' : 'Jetto.app/Contents/MacOS') : '.')
    program = join(bin, 'jetto' + exe)
    // The Linux archive starts through its menu script. The engine stays beside Electron.
    engine = process.platform === 'linux' && existsSync(join(bin, 'app/jetto'))
      ? join(bin, 'app/jetto-engine') : join(bin, 'jetto-engine' + exe)
    for (const file of [program, engine]) if (!existsSync(file)) throw new Error('Program missing: ' + file)
  }
  select(programs)
  const login = env.JETTO_TEST_LOGIN === '1'
  if (login && !hosted) throw new Error('The real sign-in entry needs a disposable GitHub runner.')
  const top = mkdtempSync(join(realpathSync.native(mac ? '/tmp' : tmpdir()), 'jetto-e-'))
  const home = join(top, 'home'), log = join(top, 'test.log')
  const data = login ? join(home, windows ? 'Jetto' : '.jetto') : join(top, 'data')
  const duplicate = join(top, 'second.log')
  const portFile = join(data, 'webview/chromium/DevToolsActivePort')
  const heard = [], server = createServer((request, response) => {
    const url = new URL(request.url, 'http://localhost')
    heard.push(request.method + ' ' + request.url)
    let body = ''
    request.on('data', bytes => { body += bytes })
    request.on('end', () => {
      const answer = web(url, request, response, body)
      if (answer !== undefined) response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }).end(answer)
    })
  })
  const logs = { 'window.log': log }, outside = () => read(join(data, 'outside.txt')) + read(log)
  let early
  const started = () => [
    ...(early?.pid && early.exitCode === null && !early.signalCode ? [early.pid] : []),
    ...[...read(log).matchAll(/^Started engine (\d+)\.$/gm)].map(m => Number(m[1])),
  ]
  const engines = () => started().filter(alive)
  let child, all, port
  const pages = async () => (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).filter(t => t.type === 'page')
  const stop = () => {
    child?.kill('SIGKILL')
    // Only engines that this test launched count. A pre-existing window or agent is none of ours.
    if (engines().length) {
      const result = spawnSync(engine, ['--stop'], { env: all, windowsHide: true, stdio: 'ignore', timeout: 25_000 })
      if (result.status !== 0) for (const pid of engines()) try { process.kill(pid, 'SIGKILL') } catch { /* It ended meanwhile. */ }
    }
  }
  async function begin(args = [], file = program) {
    if (file !== program) throw new Error('The sign-in entry names another program.')
    rmSync(portFile, { force: true })
    // On Windows STARTF_USESHOWWINDOW with SW_HIDE also hides the first GUI window.
    if (all.JETTO_TEST_PROXY_PORT) args = [...args, '--proxy-server=127.0.0.1:' + all.JETTO_TEST_PROXY_PORT]
    child = spawn(file, ['--fake', ...args], { env: all, windowsHide: !hosted || !!all.JETTO_POS, stdio: 'ignore' })
    let error
    child.once('error', e => { error = e })
    for (const t = Date.now(); ; await sleep(25)) {
      if (error) throw error
      if (child.exitCode !== null || child.signalCode || Date.now() - t > 40_000) {
        throw new Error(`No DevTools port. Window status ${child.exitCode ?? child.signalCode ?? 'running'}. ${read(log)}`)
      }
      const lines = read(portFile).split('\n')
      // A command to a page that is about to crash never gets an answer.
      const there = !all.JETTO_TEST_CRASH || read(log).includes('Window shown.')
      if (/^\d+$/.test(lines[0]) && lines[1] && there) { port = +lines[0]; break }
    }
    const page = await cdp(port, target => target.url === 'jetto://app/')
    await page.send('Emulation.setFocusEmulationEnabled', { enabled: true })
    // A backup, Settings and an error screen can all be the first page. The flow knows which one it needs.
    await page.until('!!document.querySelector("#root > .app")', 'the interface', 40_000)
    return page
  }

  try {
    mkdirSync(home, { mode: 0o700 })
    mkdirSync(data, { mode: 0o700 })
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const at = `http://127.0.0.1:${server.address().port}`
    const { engineEnv, ...extra } = await seed?.({ top, data, bin, at }) ?? {}
    all = {
      ...process.env, HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: join(home, 'config'), XDG_CACHE_HOME: join(home, 'cache'),
      GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(top, 'none'), JETTO_POS: hosted ? '20,40' : '-6000,60',
      JETTO_FAKE_SPEED: '20', ...env, ...extra, JETTO_DATA: data, JETTO_TEST_LOG: log,
      ...(windows && { LOCALAPPDATA: home }),
      ...(login && { JETTO_DATA: undefined, JETTO_POS: undefined }),
    }
    if (!hosted && !all.JETTO_POS) throw new Error('The test needs its own display')
    process.once('exit', stop)
    // A normal engine finds the stand-ins on its own PATH. The test window connects to it as usual.
    if (engineEnv) {
      early = spawn(engine, [], { cwd: data, env: { ...engineEnv, JETTO_DATA: data }, windowsHide: true, stdio: 'ignore' })
      await once(early, 'spawn')
      for (const start = Date.now(); !existsSync(join(data, 'engine.address')); await sleep(25)) {
        if (early.exitCode !== null || early.signalCode || Date.now() - start > 20_000) throw new Error('The engine did not start')
      }
    }
    let main
    try { main = await begin(all.JETTO_TEST_TRAY === '1' ? ['--tray'] : []) } catch (error) { await lost?.(logs); throw error }
    const w = {
      top, data, logs, main, outside, engines, started, heard, at,
      get bin() { return bin },
      get pid() { return child.pid },
      get exitCode() { return child.exitCode },
      shot: file => w.main.shot(file), page: ok => cdp(port, ok), pages: async () => (await pages()).length,
      pause: (pid, how = 'suspend') => {
        if ((pid !== child.pid || child.exitCode !== null || child.signalCode) && !engines().includes(pid)) throw new Error('Unknown process')
        if (!['suspend', 'resume'].includes(how)) throw new Error('Unknown process action')
        if (!windows) return process.kill(pid, how === 'suspend' ? 'SIGSTOP' : 'SIGCONT')
        execFileSync('python', ['-I', '-c', 'import psutil, sys\np = psutil.Process(int(sys.argv[1]))\np.suspend() if sys.argv[2] == "suspend" else p.resume()', String(pid), how], { windowsHide: true })
      },
      // The test archive takes commands from its parent even while the renderer hangs.
      control: command => appendFileSync(log + '.commands', command + '\n'),
      // A normal Quit can stop the engine too. A session end saves the window and leaves the engine alone.
      again: async ({ close = false, end = false, folder, before, args, file } = {}) => {
        if (child.exitCode === null && !child.signalCode) {
          const exit = once(child, 'exit', { signal: AbortSignal.timeout(15_000) })
          if (close || end) w.control(close ? 'quit' : 'end')
          else child.kill('SIGKILL')
          const [code, signal] = await exit
          if ((close || end) && code !== 0) throw new Error(`The window did not close normally (${signal ?? code})`)
        }
        const errors = await w.main.wrong()
        w.main.close()
        if (folder) { stop(); select(folder) }
        await before?.()
        w.main = await begin(args, file)
        w.main.errors.unshift(...errors)
        return w.main
      },
      swap: folder => w.again({ close: true, folder }),
      // A window with a folder of its own that is told to end while it starts: so long after its engine began, or after another line of its log.
      cutShort: async (folder, later, more, from = 'Started engine') => {
        const path = join(top, 'short.log')
        rmSync(path, { force: true })
        const short = spawn(program, ['--fake'], { env: { ...all, ...more, JETTO_DATA: folder, JETTO_TEST_LOG: path }, stdio: 'ignore' })
        const exit = once(short, 'exit', { signal: AbortSignal.timeout(10_000) })
        try {
          while (!read(path).includes(from)) {
            if (short.exitCode !== null || short.signalCode) throw new Error('The window ended by itself.')
            await sleep(2)
          }
          await sleep(later)
          short.kill('SIGTERM')
          const start = performance.now()
          const [code, signal] = await exit
          return { code, signal, ms: Math.round(performance.now() - start), log: read(path) }
        } finally {
          short.kill('SIGKILL')
          spawnSync(engine, ['--stop'], { env: { ...all, JETTO_DATA: folder }, windowsHide: true, timeout: 20_000, stdio: 'ignore' })
        }
      },
      // Several starts on a folder of their own, in the same moment or `apart` ms from each other. All but one should end.
      atOnce: async (folder, starts, apart = 0) => {
        const copies = []
        for (const [i, args] of starts.entries()) {
          const path = join(top, `at-once-${i}.log`)
          rmSync(path, { force: true })
          if (i && apart) await sleep(apart)
          copies.push({ path, child: spawn(program, ['--fake', ...args], { env: { ...all, JETTO_DATA: folder, JETTO_TEST_LOG: path }, windowsHide: !hosted, stdio: 'ignore' }) })
        }
        const ended = () => copies.filter(({ child }) => child.exitCode !== null || child.signalCode)
        const words = () => copies.map(({ path }) => read(path)).join('')
        try {
          for (const t = Date.now(); Date.now() - t < 30_000 && !(ended().length >= starts.length - 1 && words().includes('Window shown.')); await sleep(25));
          return { codes: ended().map(({ child }) => child.exitCode), log: words() }
        } finally {
          for (const { child } of copies) if (child.exitCode === null && !child.signalCode) { const exit = once(child, 'exit'); child.kill('SIGKILL'); await exit }
          spawnSync(engine, ['--stop'], { env: { ...all, JETTO_DATA: folder }, windowsHide: true, timeout: 20_000, stdio: 'ignore' })
        }
      },
      // Where each program of this window waits, when its page doesn't answer. Only a machine of GitHub lets us look inside.
      waits: file => {
        if (!hosted || process.platform !== 'linux') return
        const { stdout } = spawnSync('bash', ['-c', `all() { echo $1; for child in $(pgrep -P $1); do all $child; done; }
          for pid in $(all ${child.pid}); do
            echo "== $pid $(tr '\\0' ' ' < /proc/$pid/cmdline | cut -c1-300)"
            ps -L -o tid,stat,pcpu,wchan:24,comm -p $pid
            sudo -n timeout 20 gdb -p $pid -batch -ex 'thread apply all bt 20' 2>&1 | grep -v '^\\[New' | cut -c1-240
          done`], { encoding: 'utf8', timeout: 100_000, maxBuffer: 1 << 26 })
        writeFileSync(file, stdout ?? '')
      },
      // A second start that should finish without opening a window.
      second: () => read(duplicate),
      tryStart: (folder = data, args = []) => {
        const env = { ...all, JETTO_DATA: folder === data ? all.JETTO_DATA : folder, JETTO_TEST_LOG: folder === data ? duplicate : log }
        // An uninstaller has no need of a display. Starting Chromium here would fail.
        if (process.platform === 'linux' && args.includes('--uninstall')) {
          delete env.DISPLAY
          delete env.WAYLAND_DISPLAY
          delete env.WAYLAND_SOCKET
        }
        const result = spawnSync(program, ['--fake', ...args], { env, windowsHide: true, timeout: 20_000, stdio: 'ignore' })
        if (result.error) throw result.error
        return result.status
      },
    }
    try { await use(w) } finally { w.main.close() }
  } finally {
    server.close()
    server.closeAllConnections()
    process.off('exit', stop)
    stop()
    if (child?.pid && child.exitCode === null && !child.signalCode) await once(child, 'exit')
    await gone(top)
  }
}
