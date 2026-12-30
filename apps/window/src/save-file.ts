// A suggestion for a name must not choose a folder for the user.
import { randomUUID } from 'node:crypto'
import { dirname, join } from 'node:path'
import { open, rename, unlink } from './disk.ts'
import { ordinary } from './files.ts'

// The title of a chat becomes a name that every system takes.
export function onlyName(name: string) {
  return Array.from(clean(name)).slice(0, 120).join('').replace(/^[ .]+|[ .]+$/g, '') || 'Chat.md'
}

// A file has a name already, such as .editorconfig, or on a Mac and Linux one with a question mark.
export function sameName(name: string, windows = process.platform === 'win32') {
  const own = windows ? clean(name) : name.split('/').at(-1)!.replaceAll('\0', '')
  return windows ? ordinary(own) ? own : onlyName(own) : /^\.*$/.test(own) ? onlyName(own) : own
}

const clean = (name: string) => name.split(/[\\/]/).at(-1)!.replace(/[\p{Cc}<>:"|?*]/gu, '')

// Only the final rename replaces an existing file. A failed write removes just its own temporary file.
export async function put(path: string, content: string | Uint8Array) {
  const half = join(dirname(path), '.jetto-' + randomUUID() + '.part')
  const file = await open(half, 'wx', 0o600)
  try {
    try {
      await file.writeFile(content)
      await file.sync()
    } finally { await file.close() }
    await rename(half, path)
  } catch (error) {
    await unlink(half).catch(() => {})
    throw error
  }
}
