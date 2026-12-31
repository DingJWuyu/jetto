// Windows and macOS remember where something was chosen. Electron starts in Downloads each time unless it is given a folder.
import { dirname, isAbsolute, join } from 'node:path'
import { read, replace } from './save.ts'

type What = 'folder' | 'files'

export function picked(data: string) {
  const file = join(data, 'picked.json'), at: { [what in What]?: string } = {}
  try {
    const kept = JSON.parse(read(file)!.toString())
    for (const what of ['folder', 'files'] as const) if (typeof kept[what] === 'string' && isAbsolute(kept[what])) at[what] = kept[what]
  } catch { /* Nothing was chosen yet. */ }
  return {
    from: (what: What) => at[what],
    // The next project often lies beside the last one.
    keep(what: What, path: string) {
      if (at[what] === dirname(path)) return
      at[what] = dirname(path)
      replace(file, JSON.stringify(at))
    },
  }
}
