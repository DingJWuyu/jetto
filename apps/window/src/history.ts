// Remember only the identity of each alert this session. The chat can change without changing the task id.
import type { TaskState } from '../../../ui/src/protocol.ts'

type Occurrence = ['question', string, string] | ['result', string, string, number, TaskState] | ['run', string]

export class History {
  private readonly seen = new Map<string, Set<string>>()

  first(subject: string, event: Occurrence) {
    let events = this.seen.get(subject)
    if (!events) this.seen.set(subject, events = new Set())
    const key = JSON.stringify(event)
    if (events.has(key)) return false
    events.add(key)
    return true
  }

  forget(subject: string) { this.seen.delete(subject) }
  get size() { return this.seen.size }
}
