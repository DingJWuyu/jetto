// Learn folders only from the engine. A task with no folder of its own works in its managed copy.
import { EventEmitter, once } from 'node:events'
import { join } from 'node:path'
import type { Push, Task } from '../../../ui/src/protocol.ts'

export type Location = { project?: string; folder?: string }
export const isId = (id: string) => /^[a-zA-Z0-9]+$/.test(id)

export class Folders {
  readonly data: string
  private readonly projects = new Map<string, string>()
  private readonly profiles = new Map<string, string>()
  private readonly tasks = new Map<string, string>()
  private received = false
  private readonly watching = new Map<string, () => void>()
  private waiting?: EventEmitter

  constructor(data: string) { this.data = data }

  private learnTask(task: Task) {
    if (task.deleted) this.profiles.delete(task.id)
    else this.profiles.set(task.id, task.project || task.id)
    if (task.folder) this.tasks.set(task.id, task.folder)
    else this.tasks.delete(task.id)
    this.waiting?.emit('task:' + task.id)
  }

  // An agent that was ready before Send can ask for the page before the first batch with its task.
  async waitForTask(id: string, signal: AbortSignal) {
    if (!this.profiles.has(id)) await once(this.waiting ??= new EventEmitter(), 'task:' + id, { signal })
  }

  // A page keeps the project and folder the engine gave it, also when its chat changes windows. A chat without a project
  // names its folder only when the first file appears.
  location(id: string): Location { return { project: this.profile(id), folder: this.tasks.get(id) } }
  watchTask(id: string, close: () => void, location = this.location(id)) {
    const changed = () => {
      const next = this.tasks.get(id)
      if (this.profile(id) !== location.project || (location.folder !== undefined && next !== location.folder)) return true
      location.folder = next
      return false
    }
    // A new chat window still has to hear its first snapshot. When returning, the main window already has it.
    if (this.received && changed()) { close(); return () => {} }
    this.watching.set(id, () => { if (changed()) close() })
    return () => this.watching.delete(id)
  }

  learn(push: Push) {
    if (push.t === 'snapshot') {
      this.received = true
      this.projects.clear()
      this.tasks.clear()
      this.profiles.clear()
      for (const p of push.snapshot.projects) this.projects.set(p.id, p.folder)
      for (const t of push.snapshot.tasks) this.learnTask(t)
      for (const check of this.watching.values()) check()
    } else if (push.t === 'changes') {
      for (const c of push.changes) {
        if (c.is === 'task') {
          this.learnTask(c.task)
          this.watching.get(c.task.id)?.()
        }
        if (c.is === 'task_gone') {
          this.tasks.delete(c.id)
          this.profiles.delete(c.id)
          this.waiting?.emit('task:' + c.id)
          this.watching.get(c.id)?.()
        }
        if (c.is === 'project') this.projects.set(c.project.id, c.project.folder)
        if (c.is === 'project_gone') this.projects.delete(c.id)
      }
    }
  }

  profile(task: string) { return this.profiles.get(task) }
  project(id: string) { return this.projects.get(id) }
  task(id: string) {
    if (isId(id)) return this.tasks.get(id) ?? join(this.data, 'copies', id)
  }
}
