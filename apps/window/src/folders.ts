// Learn folders only from the engine. A task with no folder of its own works in its managed copy.
import { join } from 'node:path'
import type { Push, Task } from '../../../ui/src/protocol.ts'

export const isId = (id: string) => /^[a-zA-Z0-9]+$/.test(id)

export class Folders {
  readonly data: string
  private readonly projects = new Map<string, string>()
  private readonly profiles = new Map<string, string>()
  private readonly tasks = new Map<string, string>()
  private readonly watching = new Map<string, () => void>()

  constructor(data: string) { this.data = data }

  private learnTask(task: Task) {
    if (task.deleted) this.profiles.delete(task.id)
    else this.profiles.set(task.id, task.project || task.id)
    if (task.folder) this.tasks.set(task.id, task.folder)
    else this.tasks.delete(task.id)
  }

  // A chat without a project names its folder only when the first file appears.
  watchTask(id: string, close: () => void) {
    const project = this.profile(id)
    let folder = this.tasks.get(id)
    this.watching.set(id, () => {
      const next = this.tasks.get(id)
      if (this.profile(id) !== project || (folder !== undefined && next !== folder)) close()
      else folder = next
    })
    return () => this.watching.delete(id)
  }

  learn(push: Push) {
    if (push.t === 'snapshot') {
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
