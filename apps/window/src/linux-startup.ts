// Only a complete entry of our own may be changed. A desktop can add fields to turn a program off.
import { closeSync, constants, fstatSync, fsyncSync, linkSync, lstatSync, mkdirSync, openSync, readSync, statSync, unlinkSync, writeFileSync, type Stats } from 'node:fs'
import { dirname, isAbsolute, join } from 'node:path'
import type { Entry } from './startup.ts'

const head = '[Desktop Entry]\nType=Application\nName=Jetto\nTerminal=false\nX-Jetto-Managed=true\nExec='
const other = 'Check your desktop’s Startup Applications. Another entry is already there.'
const unsafe = 'Jetto can’t safely use this folder for sign-in.'
type Use = 'ancestor' | 'personal' | 'program'

export function trusted(user: number, owner: number, mode: number, usage: Use) {
  // A sticky system folder like /tmp protects its users' entries. Check the next owner too.
  return (owner === user || (owner === 0 && usage !== 'personal')) &&
    (!(mode & 0o022) || (usage === 'ancestor' && !!(mode & 0o1000)))
}

function safe(info: Stats, usage: Use, image: boolean) {
  const user = process.geteuid!()
  // Ubuntu lets the user's own group write to downloads. This exception is only for an AppImage and its parents.
  const own = image && user !== 0 && user === info.uid && user === info.gid
  return trusted(user, info.uid, own ? info.mode & ~0o020 : info.mode, usage)
}

function folders(path: string, config?: string, create = false, image = false) {
  // Check the original components before join or normalize can take a parent reference out.
  if (!isAbsolute(path) || path.split('/').includes('..')) throw new Error(unsafe)
  path = join(path, '.')
  let dir = '/', personal = false
  for (const part of path.split('/')) {
    dir = join(dir, part)
    if (dir === config) personal = true
    let info = lstatSync(dir, { throwIfNoEntry: false })
    if (!info && create) {
      mkdirSync(dir, { mode: 0o700 })
      info = lstatSync(dir)
    }
    if (!info) return false
    if (!info.isDirectory() || !safe(info, personal ? 'personal' : dir === path ? 'program' : 'ancestor', image)) throw new Error(unsafe)
  }
  return true
}

export function config(env: NodeJS.ProcessEnv) {
  const { XDG_CONFIG_HOME: xdg, HOME: home } = env
  if (xdg && isAbsolute(xdg)) return xdg
  if (home && isAbsolute(home)) return home + '/.config'
}

// A terminal distributed as an AppImage can pass its own mount to everything it starts.
export function appImage(exe: string, { APPIMAGE: file, APPDIR: mount }: NodeJS.ProcessEnv) {
  if (!file || !mount || !isAbsolute(file) || !isAbsolute(mount) || !exe.startsWith(join(mount, '/'))) return
  try { if (statSync(file).isFile()) return file } catch { /* Its mount has gone. */ }
}

// Desktop files have two layers of escaping and field codes. Accept only one literal, quoted absolute path.
function executable(line: string) {
  const path = /^"(\/[^"\\$`%=\p{Cc}]+)" --tray$/u.exec(line)?.[1]
  if (path && !path.includes('/.mount_')) return path
}

function check(line: string, image: boolean) {
  const path = executable(line)
  if (!path) throw new Error('Choose a permanent program folder with a simpler name.')
  if (!folders(dirname(path), undefined, false, image)) throw new Error(unsafe)
  const info = lstatSync(path)
  if (!info.isFile() || !(info.mode & 0o111) || !safe(info, 'program', image)) throw new Error(unsafe)
}

export function desktopEntry(root: string, image: boolean, wrapped?: string): Entry {
  const folder = root + '/autostart', path = join(folder, 'dev.jetto.desktop')
  const config = join(root, '.')
  function read() {
    if (!folders(folder, config)) return
    const info = lstatSync(path, { throwIfNoEntry: false })
    if (!info) return
    if (!info.isFile() || !safe(info, 'personal', false)) throw new Error(other)
    const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
    try {
      const opened = fstatSync(fd)
      if (opened.dev !== info.dev || opened.ino !== info.ino || !safe(opened, 'personal', false)) throw new Error(other)
      const bytes = Buffer.alloc(8193)
      let n = 0
      while (n < bytes.length) {
        const got = readSync(fd, bytes, n, bytes.length - n, null)
        if (!got) break
        n += got
      }
      const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes.subarray(0, n))
      const line = text.slice(head.length, -1)
      if (n > 8192 || !text.startsWith(head) || !text.endsWith('\n') || !executable(line)) throw new Error(other)
      return line
    } finally { closeSync(fd) }
  }

  function keep(line?: string) {
    if (line !== undefined) {
      check(line, image)
      if (wrapped) check(`"${wrapped}" --tray`, false)
    }
    const old = read()
    if (old === line) return
    if (old !== undefined) {
      if (line !== undefined && (!image || statSync(executable(old)!, { throwIfNoEntry: false }))) throw new Error(other)
      unlinkSync(path)
    }
    if (line === undefined) return
    folders(folder, config, true)
    // Publish without replacing anything that arrived in the meantime. A stale temporary name belongs to its creator.
    const tmp = join(folder, `dev.jetto.${process.pid}.tmp`)
    const fd = openSync(tmp, 'wx', 0o600)
    try {
      writeFileSync(fd, head + line + '\n')
      fsyncSync(fd)
      linkSync(tmp, path)
    } finally {
      closeSync(fd)
      unlinkSync(tmp)
    }
  }

  return { read, keep, follows: image }
}
