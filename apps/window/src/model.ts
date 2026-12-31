// The same files as apps/desktop/src/dictation.rs. The version is part of each address.
import { createHash } from 'node:crypto'
import { lstatSync } from 'node:fs'
import { lstat, mkdir, open, rename, statfs, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import type { Missed } from '../../../ui/src/dictation.ts'
import { type Get, Miss } from './fetch.ts'

export type Model = { id: string; at: string; file: string; size: number; sha256: string; asks: boolean }
export const models: Model[] = [
  {
    id: 'parakeet', asks: false, size: 486_280_096, file: 'parakeet-ultra-Q4_K_M.gguf',
    at: 'https://huggingface.co/handy-computer/parakeet-ultra-gguf/resolve/a1539be1b849ea7463b88343e5277b373d0c4ea9/',
    sha256: 'c69b7a5f9071a7afd8a1818ef7ae542c386c4b01ed0cac380c19a99947646bf9',
  },
  {
    id: 'whisper', asks: true, size: 193_749_056, file: 'whisper-small-Q5_K_M.gguf',
    at: 'https://huggingface.co/handy-computer/whisper-small-gguf/resolve/4afdc7942ecf1997f359deae48a63506b062eac4/',
    sha256: '326cd00c3e7217c751667c7c1600eaf7e0de174e186ca2c16b4bf590251c3c3b',
  },
]

export function present(folder: string, model: Model) {
  try {
    const info = lstatSync(join(folder, model.file))
    return lstatSync(folder).isDirectory() && info.isFile() && info.size === model.size
  } catch { return false }
}

export function trouble(error: unknown): Missed {
  if (error instanceof Miss) {
    if (error.kind === 'offline') return 'away'
    if (error.kind === 'unsigned') return 'wrong'
    if (error.kind === 'room' || error.kind === 'save') return error.kind
    return 'broken'
  }
  return ['ENOSPC', 'EDQUOT'].includes((error as NodeJS.ErrnoException)?.code ?? '') ? 'room' : 'save'
}

// Keep half a GB for the rest of the computer. A disk that can't say has the last word when we write.
async function free(folder: string) {
  try {
    const { bsize, bavail } = await statfs(folder)
    return bsize * bavail
  } catch { return }
}

export async function download(folder: string, model: Model, get: Get, signal: AbortSignal, tell: (part: number) => void) {
  const file = join(folder, model.file), part = file + '.part'
  await mkdir(folder, { recursive: true, mode: 0o700 })
  if (!(await lstat(folder)).isDirectory()) throw new Miss('save')
  // A crash may have left a partial download. Never follow a link or write through an existing file.
  try { await unlink(part) } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error }
  const room = await free(folder)
  if (room !== undefined && room < model.size + 500_000_000) throw new Miss('room')
  signal.throwIfAborted()
  const sum = createHash('sha256'), to = await open(part, 'wx', 0o600)
  let size = 0, told = 0
  try {
    try {
      await get(model.at + model.file, async bytes => {
        size += bytes.length
        if (size > model.size) throw new Miss('unsigned')
        sum.update(bytes)
        for (let at = 0; at < bytes.length;) {
          const { bytesWritten } = await to.write(bytes, at, bytes.length - at)
          if (!bytesWritten) throw new Miss('save')
          signal.throwIfAborted()
          at += bytesWritten
        }
        const percent = Math.floor(size * 100 / model.size)
        if (percent > told) tell(told = percent)
      }, signal)
      if (size !== model.size) throw new Miss('broken')
      if (sum.digest('hex') !== model.sha256) throw new Miss('unsigned')
      await to.sync()
    } finally { await to.close() }
    signal.throwIfAborted()
    await rename(part, file)
  } catch (error) {
    try { await unlink(part) } catch { /* A later download can try again. */ }
    throw error
  }
}
