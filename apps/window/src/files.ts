// The page can name a file relative to a folder the engine knows. It cannot choose the folder itself.
import { constants } from 'node:fs'
import type { FileHandle } from 'node:fs/promises'
import { isAbsolute, join, parse, relative, resolve, sep } from 'node:path'
import { lstat, open, readlink, realpath, stat } from './disk.ts'

const windows = process.platform === 'win32'

// Even in a folder, Windows reads COM1.png as a device. It also ignores trailing spaces and dots.
function device(name: string) {
  return /^(?:CON|PRN|AUX|NUL|CONIN\$|CONOUT\$|(?:COM|LPT)[1-9¹²³])$/i.test(name.split('.')[0].trimEnd())
}

export function ordinary(name: string) {
  return !!name && name !== '.' && name !== '..' && !/[\\/:\0]/.test(name) && name.toLowerCase() !== '.git' &&
    !(windows && (device(name) || /[. ]$/.test(name)))
}

// Other programs often cannot use the prefix Windows adds to an absolute path.
export const plain = (path: string) => path.replace(/^\\\\\?\\(?=[a-z]:\\)/i, '')

function inside(top: string, file: string) {
  const rest = relative(top, file)
  return !isAbsolute(rest) && (!rest || rest.split(sep).every(ordinary))
}

// On Windows even resolving a link to another computer can identify the user to it.
// Check the targets of directory links one component at a time, including a link in a target.
async function local(path: string, seen = new Set<string>()): Promise<boolean> {
  const root = parse(path).root
  let here = root
  for (const part of path.slice(root.length).split(sep)) {
    here = join(here, part)
    if (!(await lstat(here)).isSymbolicLink()) continue
    if (seen.has(here)) return false
    seen.add(here)
    const to = plain((await readlink(here)).replaceAll('/', '\\'))
    if (to.startsWith('\\\\') || !await local(resolve(here, '..', to), seen)) return false
  }
  return true
}

// Showing a file may cross a local directory link, but the last name must be the item itself.
// A picture can load without a click, so for a read we refuse every link below the chosen folder.
async function locate(top: string, parts: string[], links: boolean) {
  if (!parts.every(ordinary)) return
  let here = top
  for (const [i, part] of parts.entries()) {
    here = join(here, part)
    if (!(await lstat(here)).isSymbolicLink()) continue
    if (!links || i === parts.length - 1 || (windows && !await local(here))) return
  }
  return here
}

export async function find(top: string, path: string) {
  const parts = path.split(/[\\/]/).filter(s => s && s !== '.')
  try {
    const file = await locate(top, parts, true)
    if (!file) return
    const real = await realpath(file)
    if (inside(await realpath(top), real)) return plain(real)
  } catch { /* Missing or unreadable. */ }
}

// A path can be replaced between the first check and open. Check the actual file before reading a byte.
// Use bigint on both sides: a Windows file number need not fit in a JavaScript number.
export async function checked(handle: FileHandle, file: string, top: string) {
  const opened = await handle.stat({ bigint: true })
  if (!opened.isFile()) return
  const real = await realpath(file)
  if (!inside(await realpath(top), real)) return
  const there = await stat(real, { bigint: true })
  if (there.dev === opened.dev && there.ino === opened.ino) return { path: plain(real), size: Number(opened.size), links: Number(opened.nlink) }
}

// The caller closes the handle. O_NONBLOCK keeps a pipe in a task from stopping the reader.
export async function opened(top: string, parts: string[]) {
  let handle: FileHandle | undefined
  try {
    const file = await locate(top, parts, false)
    if (!file) return
    handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
    const info = await checked(handle, file, top)
    if (info) return { handle, ...info }
  } catch { /* A file which went away or could not be checked stays closed. */ }
  await handle?.close()
}

// An agent can still be writing the file, so its size is what it holds now, not what stat said a moment ago.
export async function whole(file: FileHandle, most: number) {
  const parts: Buffer[] = []
  for (let size = 0; size <= most;) {
    const part = await first(file, 1 << 20, size)
    if (!part.length) return Buffer.concat(parts)
    parts.push(part)
    size += part.length
  }
}

// The file can shrink after stat, and then there is less.
export async function first(file: FileHandle, size: number, from = 0) {
  const bytes = Buffer.alloc(size)
  let used = 0
  while (used < size) {
    const { bytesRead } = await file.read(bytes, used, size - used, from + used)
    if (!bytesRead) break
    used += bytesRead
  }
  return bytes.subarray(0, used)
}
