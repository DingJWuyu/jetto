// The engine outlives the window. An update can leave an older engine working on a task.
import type { Socket } from 'node:net'
import { setTimeout as wait } from 'node:timers/promises'
import { ours } from './contract.ts'
import { savedBy } from './format.ts'
import { engineLives } from './locks.ts'
import { ask, open } from './pipe.ts'
import type { Pending } from './quitting.ts'

export function version(text: string | undefined) {
  if (text && /^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(text)) return text.split('.').map(Number)
}

function older(data: string, mine: string) {
  const by = version(savedBy(data)), current = version(mine)
  if (!by || !current) return false
  for (let i = 0; i < 3; i++) if (by[i] !== current[i]) return by[i] < current[i]
  return false
}

// Ask on a separate pipe. The page keeps its snapshot and all its own replies.
async function agrees(data: string, mine: string, signal: AbortSignal, quitting?: Pending) {
  const until = performance.now() + 5000
  const pipe = await open(data)
  if (!pipe || typeof pipe === 'string') return false
  const close = () => pipe.socket.destroy()
  const clock = setTimeout(close, until - performance.now())
  signal.addEventListener('abort', close, { once: true })
  try {
    // The address could have changed during hello.
    if (signal.aborted || quitting?.taken || !older(data, mine)) return false
    const reply = await ask(pipe, ours, 'engine.calm')
    if (!reply || !('ok' in reply) || 'err' in reply || reply.ok.is !== 'calm') return false
    const { works, runs, waits, soon } = reply.ok.calm
    if (!Array.isArray(works) || works.length || !Array.isArray(runs) || runs.length || soon !== false ||
        !Array.isArray(waits) || !waits.every(w => typeof w === 'string')) return false
    if (signal.aborted || quitting?.taken || performance.now() >= until) return false
    const stop = await ask(pipe, ours + 1, 'engine.stopForUpdate')
    return !!stop && 'ok' in stop && !('err' in stop) && stop.ok.is === 'done'
  } catch { return false }
  finally {
    clearTimeout(clock)
    signal.removeEventListener('abort', close)
    close()
  }
}

export async function madeRoom(data: string, mine: string, signal: AbortSignal, quitting?: Pending) {
  if (signal.aborted || quitting?.taken || !older(data, mine) || !await agrees(data, mine, signal, quitting)) return false
  const began = performance.now()
  while (!signal.aborted && engineLives(data)) {
    const elapsed = performance.now() - began
    if (elapsed > 60_000) return false
    // Work can start just after a yes. If it still answers, use it.
    if (elapsed > 2000) {
      const probe = await open(data)
      if (probe && typeof probe !== 'string') { probe.socket.destroy(); return false }
    }
    await wait(20)
  }
  return !signal.aborted
}

// Only an older engine needs another question. Closing the page or the pipe cancels the wait.
export function whileOlder(data: string, mine: string, socket: Socket, quit: AbortSignal, quitting?: Pending, every = 60_000) {
  if (quit.aborted || socket.destroyed || !older(data, mine)) return
  const gone = new AbortController()
  socket.once('close', () => gone.abort())
  const signal = AbortSignal.any([quit, gone.signal])
  async function later() {
    while (!signal.aborted && older(data, mine)) {
      await wait(every, undefined, { signal }).catch(() => {})
      if (signal.aborted || await madeRoom(data, mine, signal, quitting)) return
    }
  }
  void later()
}
