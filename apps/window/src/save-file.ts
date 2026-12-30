// A suggestion for a name must not choose a folder for the user.
import { randomUUID } from 'node:crypto'
import { dirname, join } from 'node:path'
import { open, rename, unlink } from './disk.ts'
import { ordinary } from './files.ts'

const last = (name: string) => name.split(/[\\/]/).at(-1)!.replace(/[\p{Cc}<>:"|?*]/gu, '')

// The title of a chat becomes a name.
export function onlyName(name: string) {
  return Array.from(last(name)).slice(0, 120).join('').replace(/^[ .]+|[ .]+$/g, '') || 'Chat.md'
}

// A file has a name already, such as .editorconfig.
export function sameName(name: string) {
  const own = last(name)
  return ordinary(own) ? own : onlyName(own)
}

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
