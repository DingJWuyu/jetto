// Only the main connection reports news. Remember each occurrence before checking focus or sound preferences.
import type { Events } from '../../../ui/src/bridge.ts'
import type { AgentInfo, AgentKind, Automation, Lines, Push, Question, Task } from '../../../ui/src/protocol.ts'
import { History } from './history.ts'
import { waits } from './waiting.ts'

type Inside = Events['jetto-news']
export type Announcement = Inside & (
  | { kind: 'asked'; question: Question; answers: boolean }
  | { kind: 'done'; lines: Lines; by: string; merges: boolean }
  | { kind: 'failed' | 'automation'; text: string }
)
export type Notice = Announcement | { kind: 'over'; task: string }

export function inside(n: Notice): Inside | undefined {
  if (n.kind !== 'over') return { task: n.task, title: n.title, kind: n.kind, first: n.first }
}

// A command must fit whole, with no hidden part or look-alike letters. Width is in thirds of the widest letter.
export function fits(q: Question) {
  const part = q.parts[0], step = q.step
  if (q.kind !== 'permission' || q.parts.length !== 1 || part.title !== 'Run this command?' ||
      step?.kind !== 'command' || step.more.length || q.steps.length) return false
  const line = step.title
  if (/[^ -~]/.test(line) || line.trim() !== line || line.includes('  ')) return false
  let width = 0
  for (const c of line) {
    width += " ilj.,:;'|!`".includes(c) ? 1 : /[A-Zmw@%&#]/.test(c) ? 3 : 2
    if (width > 60) return false
  }
  // Permission for later steps is offered only in the window.
  const choices = part.answers.filter(a => a.id !== 'allow_task' && a.id !== 'allow_project')
  return choices.length === 2 && choices[0].id === 'allow' && choices[1].id === 'deny'
}

function agentName(kind: AgentKind) {
  switch (kind) {
    case 'claude': return 'Claude'
    case 'codex': return 'Codex'
    case 'opencode': return 'OpenCode'
    case 'fake': return 'The test agent'
    default: return kind.slice(4).replaceAll('-', ' ').replace(/^[a-z]/, c => c.toUpperCase())
  }
}

// Keep just enough to recognise a change, even for thousands of old chats.
function last(t: Task) {
  const { chat, state, since, seq, deleted } = t, head = t.queue[0]
  const scheduled = head?.schedule != null || (head?.offline === true && since === t.created)
  return { chat, state, since, seq, deleted, question: t.question?.id, scheduled }
}
type Last = ReturnType<typeof last>
type LastAuto = { run?: string; paused: boolean; idle: boolean }

export class News {
  private tasks = new Map<string, Last>()
  private autos = new Map<string, LastAuto>()
  private readonly names = new Map<AgentKind, string>()
  private readonly finished = new Map<string, number>()
  readonly history = new History()

  private agents(agents: AgentInfo[]) {
    this.names.clear()
    for (const a of agents) if (a.kind.startsWith('acp:') && a.acp) this.names.set(a.kind, a.acp.name)
  }

  private task(said: Notice[], t: Task, before?: Last) {
    const { id: task, title, state, question, chat, since, seq } = t, now = last(t)
    this.tasks.set(task, now)
    const end = this.finished.get(task)
    this.finished.delete(task)
    if (t.deleted !== null || (before && waits(before) && (before.state !== state || before.question !== now.question))) {
      said.push({ kind: 'over', task })
    }
    if (t.deleted !== null) return
    if (state === 'question' && question && before?.question !== question.id) {
      const first = this.history.first(task, ['question', chat, question.id])
      said.push({ kind: 'asked', task, title, question, answers: fits(question), first })
      return
    }
    const same = before?.state === state
    const first = () => this.history.first(task, ['result', chat, since, seq, state])
    if (state === 'failed') {
      // A scheduled retry may fail before writing a single event. A cancelled or stale draft cannot prove a retry.
      const retried = before && before.deleted === null && before.chat === chat && before.scheduled && since > before.since &&
        (seq > before.seq || (seq === before.seq && now.scheduled))
      if (same && !retried) return
      said.push({ kind: 'failed', task, title, text: t.problem?.text ?? '', first: first() })
      return
    }
    if (state !== 'ready' && state !== 'answered' && state !== 'done') return
    if (state === 'answered' && (t.put.from?.on === false || now.scheduled)) return
    if (same) {
      // A batch can skip Working. On reconnect the changed interval also proves a scheduled first answer.
      if (before.chat !== chat) return
      const scheduled = state === 'answered' && before.scheduled && since !== before.since && seq > before.seq
      const completed = before.deleted === null && end !== undefined && before.seq < end && end <= seq
      if (!scheduled && !completed) return
    }
    const by = this.names.get(t.agent) ?? agentName(t.agent)
    said.push({ kind: 'done', task, title, by, lines: t.lines, merges: state === 'ready', first: first() })
  }

  private auto(said: Notice[], a: Automation, before?: LastAuto) {
    const last = a.runs.at(-1)
    this.autos.set(a.id, { run: last?.id, paused: a.paused !== null, idle: !a.on && a.running === null })
    if (!before) return
    const run = last?.id !== before.run ? last : undefined
    // Run now also works while paused. Only an automatic run after the last one proves a missed resume.
    const resumed = run && before.idle && !a.on && ['time', 'task', 'files'].includes(run.why.is) &&
      before.run !== undefined && a.runs.some(r => r.id === before.run)
    let text: string
    if (a.paused !== null && (!before.paused || resumed)) text = a.paused
    else if (run && ((run.state === 'failed' && run.task === null) ||
      (run.state === 'stopped' && run.text.startsWith('Stopped at your limit')))) text = run.text
    else return
    const task = 'auto:' + a.id
    // A pause on its own has no event id.
    const first = !run || this.history.first(task, ['run', run.id])
    said.push({ kind: 'automation', task, title: a.plan.name, text, first })
  }

  announcements(push: Push) {
    const said: Notice[] = []
    if (push.t === 'snapshot') {
      const { tasks, autos, agents } = push.snapshot
      this.finished.clear()
      this.agents(agents)
      const old = this.tasks, previous = this.autos
      this.tasks = new Map()
      this.autos = new Map()
      // The first list establishes what was already there. Only a change since an earlier list can make news.
      for (const t of tasks) {
        const before = old.get(t.id)
        if (before) this.task(said, t, before)
        else this.tasks.set(t.id, last(t))
      }
      for (const a of autos) this.auto(said, a, previous.get(a.id))
      for (const task of old.keys()) if (!this.tasks.has(task)) said.push({ kind: 'over', task })
    } else if (push.t === 'changes') {
      for (const change of push.changes) {
        switch (change.is) {
          case 'event': {
            // The receipt and its task can come in different writes. Keep at most one per known chat.
            const e = change.event
            if (e.type !== 'turn.done' || e.helper !== null) break
            const t = this.tasks.get(e.task)
            if (t && t.deleted === null && t.chat === e.chat && t.seq < e.seq) this.finished.set(e.task, e.seq)
            break
          }
          case 'task': this.task(said, change.task, this.tasks.get(change.task.id)); break
          case 'agents': this.agents(change.agents); break
          case 'auto': this.auto(said, change.auto, this.autos.get(change.auto.id)); break
          case 'auto_gone':
            this.autos.delete(change.id)
            this.history.forget('auto:' + change.id)
            break
          case 'task_gone':
            this.finished.delete(change.id)
            this.tasks.delete(change.id)
            this.history.forget(change.id)
            said.push({ kind: 'over', task: change.id })
        }
      }
    }
    return said
  }
}
