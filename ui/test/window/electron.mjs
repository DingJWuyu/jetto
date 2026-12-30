// The real, unpacked program. The test archive alone writes a DevTools port into its own Chromium profile.
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { cdp, exe, hosted, sleep, windows } from './kit.mjs'

const mac = process.platform === 'darwin'
const read = file => {
  try { return readFileSync(file, 'utf8') }
  catch (e) { if (['ENOENT', 'EBUSY', 'EPERM'].includes(e.code)) return ''; throw e }
}
const alive = pid => { try { process.kill(pid, 0); return true } catch { return false } }

export async function withElectron(web, use, env, seed, { programs, lost }) {
  const bin = resolve(programs, mac ? 'Jetto.app/Contents/MacOS' : '.')
  const program = join(bin, 'jetto' + exe), engine = join(bin, 'jetto-engine' + exe)
  for (const file of [program, engine]) if (!existsSync(file)) throw new Error('Program missing: ' + file)
  const top = mkdtempSync(join(realpathSync.native(mac ? '/tmp' : tmpdir()), 'jetto-e-'))
  const data = join(top, 'data'), home = join(top, 'home'), log = join(top, 'test.log')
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
  const started = () => [...read(log).matchAll(/^Started engine (\d+)\.$/gm)].map(m => Number(m[1]))
  const engines = () => started().filter(alive)
  let child, all, port
  const pages = async () => (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).filter(t => t.type === 'page')
  const stop = () => {
    child?.kill()
    // Only engines that this test launched count. A pre-existing window or agent is none of ours.
    if (engines().length) {
      const result = spawnSync(engine, ['--stop'], { env: all, windowsHide: true, stdio: 'ignore', timeout: 25_000 })
      if (result.status !== 0) for (const pid of engines()) try { process.kill(pid, 'SIGKILL') } catch { /* It ended meanwhile. */ }
    }
  }
  async function begin() {
    rmSync(portFile, { force: true })
    child = spawn(program, ['--fake'], { env: all, windowsHide: true, stdio: 'ignore' })
    let error
    child.once('error', e => { error = e })
    for (const t = Date.now(); ; await sleep(25)) {
      if (error) throw error
      if (child.exitCode !== null || child.signalCode || Date.now() - t > 40_000) {
        throw new Error(`No DevTools port. Window status ${child.exitCode ?? child.signalCode ?? 'running'}. ${read(log)}`)
      }
      const lines = read(portFile).split('\n')
      if (/^\d+$/.test(lines[0]) && lines[1]) { port = +lines[0]; break }
    }
    const page = await cdp(port, target => target.url === 'jetto://app/')
    await page.send('Emulation.setFocusEmulationEnabled', { enabled: true })
    await page.until('!!document.querySelector("textarea:not(:disabled)")', 'a message box', 40_000)
    return page
  }

  try {
    mkdirSync(data, { mode: 0o700 })
    mkdirSync(home, { mode: 0o700 })
    const extra = await seed?.({ top, data, bin })
    all = {
      ...process.env, HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: join(home, 'config'), XDG_CACHE_HOME: join(home, 'cache'),
      GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(top, 'none'), JETTO_POS: hosted ? '20,40' : '-6000,60',
      JETTO_FAKE_SPEED: '20', ...env, ...extra, JETTO_DATA: data, JETTO_TEST_LOG: log,
    }
    if (!hosted && !all.JETTO_POS) throw new Error('The test needs its own display')
    process.once('exit', stop)
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    let main
    try { main = await begin() } catch (error) { await lost?.(logs); throw error }
    const w = {
      top, data, bin, logs, main, outside, engines, started, heard, at: `http://127.0.0.1:${server.address().port}`,
      get pid() { return child.pid },
      shot: file => w.main.shot(file), page: ok => cdp(port, ok), pages: async () => (await pages()).length,
      again: async () => {
        if (child.exitCode === null && !child.signalCode) {
          const exit = once(child, 'exit', { signal: AbortSignal.timeout(15_000) })
          await w.main.send('Page.close').catch(() => {}) // A close can end the connection before the answer.
          const [code] = await exit
          if (code !== 0) throw new Error('The window did not close normally')
        }
        w.main.close()
        w.main = await begin()
        return w.main
      },
      // A second start that should finish without opening a window.
      tryStart: (folder = data) => {
        const result = spawnSync(program, ['--fake'], { env: { ...all, JETTO_DATA: folder }, windowsHide: true, timeout: 20_000, stdio: 'ignore' })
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
    rmSync(top, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 })
  }
}
