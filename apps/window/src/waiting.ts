import type { Push, Task } from '../../../ui/src/protocol.ts'

export type Waiting = Pick<Task, 'id' | 'title'>
type Entry = Waiting & Pick<Task, 'since'>

export function waits({ state, deleted }: Pick<Task, 'state' | 'deleted'>) {
  return deleted === null && (state === 'question' || state === 'failed' || state === 'ready')
}

// Keep only what the menu needs. The page knows which answers were read, so 'answered' is left to it.
export function waiting(show: (list: Waiting[]) => void) {
  const tasks = new Map<string, Entry>()
  let last: Entry[] = []

  function update(task: Task) {
    const { id, title, since } = task
    if (!waits(task)) return tasks.delete(id)
    const old = tasks.get(id)
    if (old?.title === title && old.since === since) return false
    tasks.set(id, { id, title, since })
    return true
  }

  return (push: Push) => {
    if (push.t === 'snapshot') {
      tasks.clear()
      for (const task of push.snapshot.tasks) update(task)
    } else if (push.t === 'changes') {
      let changed = false
      for (const change of push.changes) {
        if (change.is === 'task' && update(change.task)) changed = true
        if (change.is === 'task_gone' && tasks.delete(change.id)) changed = true
      }
      if (!changed) return
    } else return

    const list = [...tasks.values()].sort((a, b) => a.since > b.since ? -1 : a.since < b.since ? 1 : 0)
    if (last.length === list.length && last.every(({ id, title }, i) => list[i].id === id && list[i].title === title)) return
    last = list
    show(list)
  }
}
