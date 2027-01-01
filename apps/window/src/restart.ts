// A click can speak for recent typing. It cannot speak for an unfinished save, or for a window that didn't answer.
import type { Calm, Outcome } from '../../../ui/src/protocol.ts'
import type { Updates } from '../../../ui/src/updates.ts'
import type { Saved } from './drafts.ts'
import type { Stop } from './pipe.ts'
import { clear, type Problem } from './update-state.ts'

export type Restart = { how: 'click'; anyway: boolean; round: number } | { how: 'delayed'; round: number } | { how: 'quiet' }

export function stopCall(request: Restart): Stop {
  return request.how === 'click' && request.anyway ? 'engine.stop' : 'engine.stopForUpdate'
}

function saved(drafts?: Saved): drafts is Saved {
  return !!drafts && !drafts.saving && !drafts.file
}

export function canExit({ how }: Restart, drafts?: Saved) {
  return saved(drafts) && (how === 'click' || (!drafts.now && (how !== 'quiet' || !drafts.any)))
}

export function idle(calm: Calm) {
  return !calm.works.length && !calm.runs.length && !calm.waits.length && !calm.soon
}

// Cancel advances the round. Even a new wait cannot take up an answer meant for the old one.
export function prepare(request: Restart, state: Pick<Updates, 'doing' | 'on'>, round: number,
    calm: Calm | undefined, drafts: Saved | undefined): Partial<Updates> | undefined {
  if (request.how === 'quiet' ? !state.on : request.round !== round) return
  if (state.doing !== (request.how === 'delayed' ? 'waiting' : null)) return
  if (!canExit(request, drafts)) {
    if (request.how === 'click') return {
      kind: 'drafts', problem: drafts ? 'A draft hasn’t been saved yet. Try again in a moment.' : 'Couldn’t check your drafts. Try again.',
    }
    // While somebody types, stop naming a task that has already finished.
    if (request.how === 'delayed' && saved(drafts) && calm) return { calm }
    return
  }
  if (!calm) return { doing: null, kind: 'engine', problem: 'Jetto’s engine doesn’t answer, so nothing was installed. Try it again.' }
  if (request.how === 'quiet' && !idle(calm)) return
  if (calm.works.length) return { ...clear, doing: 'waiting', calm }
  if (calm.runs.length && stopCall(request) !== 'engine.stop') return { ...clear, doing: null, calm }
  return { ...clear, doing: 'installing', calm: null }
}

export function quitting(request: Restart): Problem | undefined {
  if (request.how === 'click') return {
    kind: 'quitting', problem: 'Jetto is busy quitting. Finish or cancel that first, then try the update again.',
  }
}

// The engine has the last word. A website may have started since the question. Only a user can ask to wait.
export function refusedStop(request: Restart, reply?: Outcome): Partial<Updates> | undefined {
  const ok = reply && 'ok' in reply ? reply.ok : undefined
  if (ok?.is === 'done') return
  const calm = ok?.is === 'calm' ? ok.calm : null
  return { doing: !calm && request.how !== 'quiet' ? 'waiting' : null, calm }
}

export function lastDraft(request: Restart): Partial<Updates> {
  if (request.how === 'click') return { doing: null, kind: 'drafts', problem: 'Check your drafts before trying the update again.' }
  return { doing: request.how === 'delayed' ? 'waiting' : null }
}
