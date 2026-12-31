// The Tauri and Electron windows must find and remove each other's entry.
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

export function startup(data: string, env = process.env, exe = process.execPath) {
  const image = process.platform === 'linux' ? appImage(exe, env) : undefined
  // In the Linux archive the launcher beside add-to-menu must run before Electron.
  const script = process.platform === 'linux' && exe.endsWith('/app/jetto') && !image ? join(exe, '../../jetto') : undefined
  const program = script && existsSync(script) ? script : image ?? exe
  if (env.JETTO_DATA !== undefined || env.JETTO_POS !== undefined) return choice(inFile(data), program)
  if (process.platform === 'win32') return runKey(exe)
  if (process.platform === 'darwin') {
    const home = env.HOME
    return choice(home && isAbsolute(home) && stays(exe) ? launchAgent(home) : undefined, exe)
  }
  const root = config(env)
  const available = root && env.FLATPAK_ID === undefined && env.SNAP === undefined
  return choice(available ? desktopEntry(root, !!image, program === script ? exe : undefined) : undefined, program)
}
