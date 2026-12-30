// All programs started by the window leave the desktop alone, including console programs on Windows.
import { spawn, spawnSync, type SpawnOptions } from 'node:child_process'

const gtk = process.env.GTK_THEME

// GTK must have the right colour before Electron's ready event, when the portal can still be starting.
export function desktopScheme() {
  const result = spawnSync('gsettings', ['get', 'org.gnome.desktop.interface', 'color-scheme'], {
    encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true, timeout: 300,
  })
  const choice = result.stdout?.trim()
  if (choice === "'prefer-dark'") return 'dark'
  if (choice === "'prefer-light'") return 'light'
}

export function start(program: string, args: string[], options: SpawnOptions) {
  // A concurrently starting engine must inherit the user's theme, including when no override was set.
  if (process.env.GTK_THEME !== gtk) options = { ...options, env: { ...options.env ?? process.env, GTK_THEME: gtk } }
  return spawn(program, args, { ...options, windowsHide: true, shell: false })
}

// Linux flock locks the open file description. File 3 in the child is our descriptor, so the lock
// lasts until the window closes it, even though the system command exits at once.
export function lockOnLinux(fd: number) {
  return spawnSync('flock', ['--nonblock', '3'], { stdio: ['ignore', 'ignore', 'ignore', fd], windowsHide: true })
}
