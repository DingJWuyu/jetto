// The debugger already belongs to ProjectFiles. Use its main session and leave the workers alone.
import { app, type WebContents } from 'electron'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { Refusal } from '../contract.ts'
import { console, press, type Result } from './agent.ts'
import { bind } from './input.ts'
import { capture } from './last.ts'

let script: string | undefined

// A dialog or a busy renderer can hold even the request for the frame tree indefinitely.
export async function limited<T>(connection: AbortSignal, run: (signal: AbortSignal) => Promise<T>) {
  const clock = new AbortController()
  const signal = AbortSignal.any([connection, clock.signal])
  signal.throwIfAborted()
  const timer = setTimeout(() => clock.abort(new Refusal("The page doesn't answer.")), 20_000)
  const { promise, reject } = Promise.withResolvers<never>()
  const stop = () => reject(signal.reason)
  signal.addEventListener('abort', stop)
  try { return await Promise.race([run(signal), promise]) }
  finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', stop)
  }
}

export function inspect(page: WebContents, beforeInput: () => void, afterInput: () => void) {
  const debug = page.debugger
  // Chromium can keep the same main frame when a key opens a new document.
  let current = 0
  page.on('did-navigate', () => { current++ })
  function tame(connection: AbortSignal, what: string, at = '', text = '') {
    return limited(connection, async (signal): Promise<Result> => {
      script ??= readFileSync(join(app.getAppPath(), 'tab', 'agent.js'), 'utf8')
      try {
        const { frameTree } = await debug.sendCommand('Page.getFrameTree')
        signal.throwIfAborted()
        // The name keeps the numbers of the controls until the next document.
        const { executionContextId } = await debug.sendCommand('Page.createIsolatedWorld', { frameId: frameTree.frame.id, worldName: 'jetto' })
        signal.throwIfAborted()
        if (!executionContextId) return null
        const document = current
        async function send(value: string): Promise<Result> {
          // The old document can go away before the release or while Chromium handles it.
          const released = () => what === 'press' && value === 'up' && current !== document
          if (released()) return { name: at }
          const expression = '(' + script + ')(' + [what, at, value].map(s => JSON.stringify(s)).join(',') + ')'
          const pending = debug.sendCommand('Runtime.evaluate', {
            expression, contextId: executionContextId, returnByValue: true, awaitPromise: true, timeout: 5000,
          })
          // A handler that loops can keep this command from answering.
          if (what !== 'read') afterInput()
          const answer = await pending.catch(() => null)
          return released() ? { name: at } : answer?.result?.value ?? null
        }
        if (what !== 'read') beforeInput()
        return await (what === 'press' ? press(signal, send) : send(text))
      } catch { return null }
    })
  }

  async function collect(signal: AbortSignal) {
    const lines: string[] = []
    let heard = 0
    function listen(_event: Electron.Event, method: string, params: object, worker: string) {
      if (worker || !['Runtime.consoleAPICalled', 'Runtime.exceptionThrown', 'Log.entryAdded'].includes(method) || heard++ >= 5000) return
      const line = console(method, params)
      if (line) lines.push(line)
    }
    const disable = (name: string) => { if (!page.isDestroyed()) void debug.sendCommand(name + '.disable').catch(() => {}) }
    function stop() {
      debug.off('message', listen)
      disable('Log')
    }
    signal.addEventListener('abort', stop, { once: true })
    try {
      // Runtime is on for the wheel and the print dialog. Turning it on again replays what Chromium kept.
      disable('Runtime')
      debug.on('message', listen)
      await Promise.all([debug.sendCommand('Runtime.enable'), bind(page)])
      signal.throwIfAborted()
      await debug.sendCommand('Log.enable')
      await wait(100, undefined, { signal })
      return lines
    } finally {
      signal.removeEventListener('abort', stop)
      if (!signal.aborted) stop()
    }
  }

  function small(signal: AbortSignal) {
    return limited(signal, async () => {
      let image = await capture(page)
      if (!image) return null
      const { width, height } = image.getSize()
      if (Math.max(width, height) > 1568) image = image.resize(width > height ? { width: 1568 } : { height: 1568 })
      return image.toJPEG(80).toString('base64')
    })
  }
  return { tame, errors: (signal: AbortSignal) => limited(signal, collect), small }
}
