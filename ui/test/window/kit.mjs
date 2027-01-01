// Chromium's debugging port belongs to the disposable profile of this test.
import { rmSync, writeFileSync } from 'node:fs'

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
/// The processes of Chromium write to their folder for a moment after the window was ended, and a folder that got a new file meanwhile
/// isn't empty. `maxRetries` of Node asks for the same empty folder again, so this begins anew each time.
/// Windows can also hold a copied program for some seconds after it ran, while Defender looks at it.
export async function gone(folder) {
  for (const s = Date.now(); ; await sleep(100)) try { return rmSync(folder, { recursive: true, force: true }) } catch (e) { if (Date.now() - s > 20_000) throw e }
}
export const windows = process.platform === 'win32', exe = windows ? '.exe' : ''
/// A machine of GitHub that is thrown away afterwards, where a window may be seen.
export const hosted = process.env.GITHUB_ACTIONS === 'true' && process.env.RUNNER_ENVIRONMENT === 'github-hosted'
/// The number of a key as Windows has it.
const KEYS = { F5: 116, F7: 118, F11: 122, F12: 123, Enter: 13, Escape: 27, Tab: 9, Backspace: 8, PageUp: 33, PageDown: 34, End: 35, Home: 36, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40 }

/// One page of the app, a browser tab or a detached chat.
export async function cdp(port, ok = () => true) {
  let t
  for (const from = Date.now(); !t; await sleep(30)) {
    try { t = (await (await fetch(`http://127.0.0.1:${typeof port === 'function' ? await port() : port}/json`)).json()).find((t) => t.type === 'page' && ok(t)) } catch { /* not yet */ }
    if (!t && Date.now() - from > 40_000) throw new Error('no page at ' + port)
  }
  const ws = new WebSocket(t.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => { reject(new Error('Chromium did not connect')); ws.close() }, 30_000)
    ws.onopen = () => { clearTimeout(timer); resolve() }
    ws.onerror = ws.onclose = () => { clearTimeout(timer); reject(new Error('Chromium connection closed')) }
  })
  let n = 0, apart = false, held
  // `apart`: the frames that have a program of their own answer in a session of their own. `worlds`: where the scripts of each frame run.
  const wait = new Map(), errors = [], sessions = new Map(), worlds = new Map()
  ws.onclose = ws.onerror = () => {
    for (const reply of wait.values()) reply({ error: { message: 'The page closed' } })
    wait.clear()
  }
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data), at = d.sessionId ?? '', p = d.params
    if (d.id) { wait.get(d.id)?.(d); wait.delete(d.id) }
    else if (d.method === 'Debugger.paused') held?.()
    else if (d.method === 'Runtime.exceptionThrown') { if (!at) errors.push(p.exceptionDetails.exception?.description ?? p.exceptionDetails.text) }
    else if (!at && d.method === 'Runtime.consoleAPICalled' && p.type === 'error') errors.push(p.args.map(a => a.description ?? a.value).join(' '))
    else if (d.method === 'Runtime.executionContextCreated') { const { id, auxData } = p.context; if (auxData?.isDefault) worlds.set(`${at} ${id}`, { at, id, frame: auxData.frameId }) }
    else if (d.method === 'Runtime.executionContextDestroyed') worlds.delete(`${at} ${p.executionContextId}`)
    else if (d.method === 'Runtime.executionContextsCleared') { for (const [k, w] of worlds) if (w.at === at) worlds.delete(k) }
    else if (d.method === 'Target.attachedToTarget' && p.targetInfo.type === 'iframe') sessions.set(p.sessionId, send('Runtime.enable', {}, p.sessionId).catch(() => {}))
    else if (d.method === 'Target.detachedFromTarget') { sessions.delete(p.sessionId); for (const [k, w] of worlds) if (w.at === p.sessionId) worlds.delete(k) }
  }
  // A page that is replaced meanwhile never answers.
  const send = (method, params = {}, sessionId) => new Promise((r, no) => {
    if (ws.readyState !== WebSocket.OPEN) return no(new Error('The page closed'))
    const id = ++n, timer = setTimeout(() => { wait.delete(id); no(new Error(`No answer to ${method}`)) }, 30_000)
    wait.set(id, d => { clearTimeout(timer); if (d.error) no(new Error(d.error.message)); else r(d) })
    ws.send(JSON.stringify({ id, method, params, sessionId }))
  })
  await send('Runtime.enable')
  /// The page hangs from here until `release`. `Debugger.pause` alone waits for the next script, and at times lets one through.
  const hold = async () => {
    await send('Debugger.enable')
    const stands = new Promise(r => { held = r })
    send('Runtime.evaluate', { expression: 'debugger' }).catch(() => {})
    await stands
  }
  const release = () => send('Debugger.resume')
  const said = async (where, f, args) => {
    const r = await send('Runtime.evaluate', { expression: typeof f === 'string' ? f : `(${f})(${args.map((a) => JSON.stringify(a)).join(',')})`, awaitPromise: true, returnByValue: true, userGesture: true, ...(where && { contextId: where.id }) }, where?.at || undefined)
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? JSON.stringify(r.result.exceptionDetails.exception?.value ?? r.result.exceptionDetails.text))
    return r.result?.result?.value
  }
  const run = (f, ...args) => said(null, f, args)
  /// Runs something in a frame whose address has these words, between the scripts of that page itself: so it sees what they see.
  /// Without any scripts there it fails with `quiet`.
  const frame = async (words, f, ...args) => {
    if (!apart) { apart = true; await send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: false, flatten: true }) }
    let there = false
    for (const t = Date.now(); Date.now() - t < 4000; await sleep(80)) {
      await Promise.all(sessions.values())
      for (const at of [...[...sessions.keys()].reverse(), '']) {
        const tree = (await send('Page.getFrameTree', {}, at || undefined).catch(() => null))?.result?.frameTree
        const seek = (x) => (x.frame.url.includes(words) ? x.frame.id : (x.childFrames ?? []).map(seek).find(Boolean)), id = tree && (at ? seek(tree) : (tree.childFrames ?? []).map(seek).find(Boolean))
        if (!id) continue
        there = true
        const world = [...worlds.values()].findLast((w) => w.at === at && w.frame === id)
        if (world) return said(world, f, args)
      }
    }
    throw Object.assign(new Error(there ? `no scripts run in the frame at ${words}` : `no frame at ${words}`), { quiet: there })
  }
  const key = async (key, m = {}) => {
    const modifiers = (m.alt ? 1 : 0) + (m.ctrl ? (process.platform === 'darwin' ? 4 : 2) : 0) + (m.shift ? 8 : 0), code = KEYS[key] ?? key.toUpperCase().charCodeAt(0)
    const k = { key, modifiers, windowsVirtualKeyCode: code, code: key.length === 1 ? (/\d/.test(key) ? 'Digit' + key : 'Key' + key.toUpperCase()) : key }
    await send('Input.dispatchKeyEvent', { type: 'keyDown', ...k, text: key === 'Enter' && !modifiers ? '\r' : undefined }); await send('Input.dispatchKeyEvent', { type: 'keyUp', ...k })
  }
  /// What the page looks like, with its frames in it.
  const shot = async (file) => writeFileSync(file, Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).result.data, 'base64'))
  const until = async (f, what, ms = 15_000) => { for (const t = Date.now(); ; await sleep(40)) { const v = await run(typeof f === "string" ? `(${f}) instanceof Node || (${f})` : f); if (v) return v; if (Date.now() - t > ms) throw new Error(`Waited too long for: ${what}`) } }
  const mouse = async (x, y, type = 'click', button = 'left') => {
    for (const t of type === 'click' ? ['mouseMoved', 'mousePressed', 'mouseReleased'] : [type]) {
      await send('Input.dispatchMouseEvent', { type: t, x, y, button: t === 'mouseMoved' ? 'none' : button, buttons: t === 'mousePressed' ? (button === 'left' ? 1 : 2) : 0, clickCount: 1 })
    }
  }
  return { send, hold, release, run, frame, until, errors, wrong: async () => errors, mouse, right: (x, y) => mouse(x, y, 'click', 'right'), key, type: (text) => send('Input.insertText', { text }), shot, close: () => ws.close() }
}
