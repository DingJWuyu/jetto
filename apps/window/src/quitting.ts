// Quit, the end of a Mac session and an update share one decision. A cancelled quit lets the engine reconnect.
import type { Outcome } from '../../../ui/src/protocol.ts'
import type { DraftCheck } from './drafts.ts'

export class Pending {
  private decision?: Promise<void>

  get taken() { return !!this.decision }

  claim() {
    if (this.decision) return
    const { promise, resolve } = Promise.withResolvers<void>()
    this.decision = promise
    return () => {
      if (this.decision !== promise) return
      this.decision = undefined
      resolve()
    }
  }

  async wait() {
    while (this.decision) await this.decision
  }
}

export type Question = { line: string; title: string; message: string; buttons: string[] }
type Steps = {
  check: (last?: boolean) => Promise<DraftCheck>
  thaw: () => void
  stop: () => Promise<Outcome | undefined>
  ask: (question: Question) => Promise<boolean>
}

async function drafts({ check, thaw, ask }: Steps, last = false) {
  const state = await check(last)
  if (state === 'saved') return
  if (last) thaw()
  if (state === 'saving') {
    await ask({
      line: 'quit blocked by draft', title: 'Jetto is still open', buttons: ['OK'],
      message: 'A message or attachment hasn’t been saved. Check your drafts and try quitting again.',
    })
    return 'cancel'
  }
  const discard = await ask(state === 'unknown' ? {
    line: 'quit blocked by draft', title: 'Quit without checking drafts?', buttons: ['Quit anyway', 'Keep open'],
    message: 'A window didn’t answer. Quitting may lose unsaved messages or attachments. Running agents can continue. The update will wait.',
  } : {
    line: 'quit blocked by draft', title: 'Unsaved changes', buttons: ['Quit anyway', 'Keep open'],
    message: `“${state.file}” has changes that Jetto can’t save. The disk may be full.\n\nQuit anyway?`,
  })
  return discard ? 'discard' : 'cancel'
}

// Only a confirmed stop can lead to an update. An unanswered stop still lets the window end.
export async function quit(steps: Steps, signingOut = false) {
  if (signingOut) await steps.check()
  else {
    const blocked = await drafts(steps)
    if (blocked) return blocked
  }
  const reply = await steps.stop()
  const runs = reply && 'ok' in reply && reply.ok.is === 'calm' ? reply.ok.calm.runs : []
  const busy = reply && 'err' in reply ? reply.err.text
    : !signingOut && runs.length ? `“${runs[0]}” is still working. Stop it first, or wait until it's done.` : undefined
  if (busy) {
    const yes = await steps.ask(signingOut ? {
      line: 'the end of the session waits for active work', title: 'Jetto', buttons: ['Stop them', 'Stay signed in'],
      message: busy + '\n\nThis Mac is about to sign out or turn off, and that stops them. Without an answer it goes on in a moment.',
    } : {
      line: 'quit blocked by active work', title: 'Jetto', buttons: ['Quit the window', 'Cancel'],
      message: busy + '\n\nQuit anyway? Agents go on without the window, and you can open it again.',
    })
    if (!yes) return 'cancel'
  }
  if (signingOut) return 'leave'
  // A paste or another edit can arrive while we wait for the engine or the user.
  return await drafts(steps, true) ?? (reply && 'ok' in reply && reply.ok.is === 'done' ? 'stopped' : 'leave')
}
