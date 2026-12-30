// All programs started by the window leave the desktop alone, including console programs on Windows.
import { spawn, type SpawnOptions } from 'node:child_process'

export function start(program: string, args: string[], options: SpawnOptions) {
  return spawn(program, args, { ...options, windowsHide: true, shell: false })
}
