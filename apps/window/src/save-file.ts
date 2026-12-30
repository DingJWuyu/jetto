// A suggestion for a name must not choose a folder for the user.
import { randomUUID } from 'node:crypto'
import { open, rename, unlink } from 'node:fs/promises'
import { dirname, join } from 'node:path'

export function onlyName(name: string) {
  const last = name.split(/[\\/]/).at(-1)!
  const clean = last.replace(/[\p{Cc}<>:"|?*]/gu, '')
  return Array.from(clean).slice(0, 120).join('').replace(/^[ .]+|[ .]+$/g, '') || 'Chat.md'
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
