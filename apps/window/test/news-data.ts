// These are the tasks, questions and receipts from the tests of news.rs.
import type { Automation, AutoRun, Change, Push, Question, Task, TaskState, World } from '../../../ui/src/protocol.ts'

export function task(id: string, state: TaskState): Task {
  const since = '2026-12-15T00:00:00.000Z'
  return {
    id, project: 'p', chat: 'c', title: 'task ' + id, agent: 'fake', model: null, effort: null, setting: 'ask_me',
    state, since, created: since, lines: { files: 0, added: 0, removed: 0 }, question: null, problem: null, queue: [],
    context: null, merge: null, seq: 0, now: null, deleted: null, checks: [], works: 'copy', also: [], no_undo: [],
    subagents: 0, put: { pinned: false },
  }
}

export function asking(id: string, command: string) {
  const answer = (id: string, label: string) => ({ id, label, line: null, main: false })
  const question: Question = {
    id: 'q' + command, kind: 'permission', asked: '', steps: [],
    step: { id: 's', kind: 'command', title: command, why: null, file: null, diff: null, more: [] },
    parts: [{ title: 'Run this command?', line: null, many: false, free: false,
      answers: [answer('allow', 'Allow'), answer('deny', 'Decline')] }],
  }
  return { ...task(id, 'question'), question }
}

export function world(...tasks: Task[]) {
  const snapshot: World = { projects: [], tasks, agents: [], allowed: [], terms: [], autos: [], skills: [], git: null, waits: [] }
  return { t: 'snapshot' as const, snapshot }
}

export const changes = (...changes: Change[]) => ({ t: 'changes' as const, changes })
export const update = (task: Task): Change => ({ is: 'task', task })
export const change = (task: Task): Push => changes(update(task))
export const done = (t: Task, helper: string | null = null): Change => ({
  is: 'event', event: { v: 1, seq: t.seq, at: t.since, task: t.id, chat: t.chat, turn: 2, helper,
    type: 'turn.done', data: { ms: 10, lines: t.lines } },
})

export function scheduled() {
  const t = task('later', 'answered')
  t.queue.push({ id: 'first', text: 'Check the change', files: [], when: 'when_done',
    schedule: { at: 1_800_000_000_000, revision: 'approved', review: false } })
  return t
}

export const finished = () => ({ ...scheduled(), queue: [], seq: 5, since: '2026-12-15T12:00:02.000Z' })

export function automation(runs: AutoRun[], paused: string | null = null): Automation {
  return {
    id: 'x', on: true, created: '', next: null, running: null, waiting: 0, fails: 0, paused, deleted: null, runs, github: null,
    plan: { name: 'Look <here>', project: 'p', text: 't', agent: 'fake', model: null, effort: null, setting: 'ask_me',
      starts: { on: 'hand' }, first: null, catch_up: true, limit: { minutes: null, percent: null }, pause_after: null, posts: false },
  }
}
