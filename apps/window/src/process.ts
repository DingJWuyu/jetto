// All programs started by the window leave the desktop alone, including console programs on Windows.
import { spawn, spawnSync, type SpawnOptions } from 'node:child_process'

export function start(program: string, args: string[], options: SpawnOptions) {
  return spawn(program, args, { ...options, windowsHide: true, shell: false })
}

// Linux flock locks the open file description. File 3 in the child is our descriptor, so the lock
// lasts until the window closes it, even though the system command exits at once.
export function lockOnLinux(fd: number) {
  return spawnSync('flock', ['--nonblock', '3'], { stdio: ['ignore', 'ignore', 'ignore', fd], windowsHide: true })
}
