// Find and remove the sign-in entry even when an earlier version wrote it.
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import { appImage, config, desktopEntry } from './linux-startup.ts'
import { launchAgent, stays } from './mac-startup.ts'
import { runKey } from './windows-startup.ts'

export type Entry = {
  read(): string | undefined
  keep(line?: string): void
  follows: boolean
}

function inFile(data: string): Entry {
  const path = join(data, 'startup.txt')
  return {
    read: () => existsSync(path) ? readFileSync(path, 'utf8') : undefined,
    keep(line) {
      if (line === undefined) rmSync(path, { force: true })
      else writeFileSync(path, line, { mode: 0o600 })
    },
    follows: true,
  }
}

export function choice(entry: Entry | undefined, exe: string) {
  const line = `"${exe}" --tray`
  function set(on: boolean) {
    if (!entry) throw new Error('This system can’t do that yet')
    if (on && process.platform === 'linux' && exe.includes('\uFFFD')) throw new Error("The program folder name isn't valid text.")
    entry.keep(on ? line : undefined)
  }
  return {
    on() {
      if (!entry) return null
      try { return entry.read() !== undefined }
      catch { return false }
    },
    set,
    follow() {
      if (!entry?.follows) return
      try {
        const old = entry.read()
        if (old !== undefined && !existsSync(/^"([^"]*)"/.exec(old)?.[1] ?? '')) set(true)
      } catch { /* A missing or unsafe entry stays as it was. */ }
    },
    uninstall() { entry?.keep() },
  }
}

// Sign-in and a restart both go through the script. AppArmor sees the executable itself.
export function portable(exe: string, env: NodeJS.ProcessEnv) {
  const image = appImage(exe, env)
  if (image) return { launcher: image, path: image }
  if (!exe.endsWith('/app/jetto')) return
  const launcher = join(exe, '../../jetto')
  if (existsSync(launcher)) return { launcher, path: exe }
}

export function startup(data: string, env = process.env, exe = process.execPath) {
  const copy = process.platform === 'linux' ? portable(exe, env) : undefined
  const program = copy?.launcher ?? exe
  if (env.JETTO_DATA !== undefined || env.JETTO_POS !== undefined) return choice(inFile(data), program)
  if (process.platform === 'win32') return runKey(exe)
  if (process.platform === 'darwin') {
    const home = env.HOME
    return choice(home && isAbsolute(home) && stays(exe) ? launchAgent(home) : undefined, exe)
  }
  const root = config(env)
  const available = root && env.FLATPAK_ID === undefined && env.SNAP === undefined
  const image = copy?.path === program
  return choice(available ? desktopEntry(root, image, copy && !image ? exe : undefined) : undefined, program)
}
