// All programs started by the window leave the desktop alone, including console programs on Windows. Only an editor shows itself.
import { spawn, spawnSync, type SpawnOptions, type SpawnSyncOptions } from 'node:child_process'
import { join } from 'node:path'

const gtk = process.geteuid?.() === 0 ? undefined : process.env.GTK_THEME

// Before Chromium starts, a child has to answer synchronously.
export function run(program: string, args: string[], options: SpawnSyncOptions = {}) {
  return spawnSync(program, args, { stdio: ['ignore', 'pipe', 'ignore'], ...options, encoding: 'utf8', windowsHide: true, shell: false })
}

// GTK must have the right colour before Electron's ready event, when the portal can still be starting.
// Not every desktop keeps its choice where GNOME does. The portal knows it for the others, such as KDE.
export function desktopScheme() {
  const ask = (program: string, ...args: string[]) => spawnSync(program, args, {
    encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true, timeout: 300,
  }).stdout?.trim()
  const choice = ask('gsettings', 'get', 'org.gnome.desktop.interface', 'color-scheme')
  if (choice === "'prefer-dark'") return 'dark'
  if (choice === "'prefer-light'") return 'light'
  const portal = ask('gdbus', 'call', '--session', '--dest', 'org.freedesktop.portal.Desktop', '--object-path', '/org/freedesktop/portal/desktop',
    '--method', 'org.freedesktop.portal.Settings.Read', 'org.freedesktop.appearance', 'color-scheme')
  const number = /uint32 (\d)/.exec(portal ?? '')?.[1]
  // Chromium takes no preference for light too.
  if (number) return number === '1' ? 'dark' : 'light'
}

export function start(program: string, args: string[], options: SpawnOptions) {
  // A concurrently starting engine must inherit the user's theme, including when no override was set.
  if (process.env.GTK_THEME !== gtk) options = { ...options, env: { ...options.env ?? process.env, GTK_THEME: gtk } }
  return spawn(program, args, { windowsHide: true, ...options, shell: false })
}

export function answer(program: string, args: string[], env?: NodeJS.ProcessEnv, timeout = 3000) {
  return new Promise<string>(done => {
    const child = start(program, args, { stdio: ['ignore', 'pipe', 'ignore'], timeout, env })
    let said = ''
    child.stdout!.on('data', bytes => { said += bytes })
    child.on('error', () => done(''))
    child.on('close', code => done(code === 0 ? said.trim() : ''))
  })
}

export const regExe = () => join(process.env.SystemRoot!, 'System32', 'reg.exe')

export function powershell(script: string): [string, string[]] {
  return [join(process.env.SystemRoot!, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
    ['-NoProfile', '-NonInteractive', '-Command', script]]
}

export function regNow(args: string[]) {
  const out = spawnSync(regExe(), args, { windowsHide: true, stdio: 'ignore', timeout: 3000 })
  // No answer in time says nothing about what is there.
  if (out.status === null) throw out.error ?? new Error('The registry program was stopped.')
  return out.status === 0
}

export async function registry(key: string, name: string) {
  const text = await answer(regExe(), ['query', 'HKCU\\' + key, '/v', name])
  return /\sREG_(?:SZ|DWORD)\s+([^\r\n]+)/i.exec(text)?.[1] ?? ''
}

// Linux flock locks the open file description. File 3 in the child is our descriptor, so the lock
// lasts until the window closes it, even though the system command exits at once.
export function lockOnLinux(fd: number) {
  return spawnSync('flock', ['--nonblock', '3'], { stdio: ['ignore', 'ignore', 'ignore', fd], windowsHide: true })
}
