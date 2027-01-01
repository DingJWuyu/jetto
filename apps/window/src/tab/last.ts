import type { WebContents } from 'electron'
import { mkdir, readdir, stat, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { read, replace } from '../save.ts'
import type { state } from './state.ts'

const month = 30 * 24 * 3600 * 1000
const folder = (data: string) => join(data, 'browser', 'last')
const name = (data: string, task: string) => join(folder(data), task + '.json')

export async function sweep(data: string) {
  const dir = folder(data)
  for (const file of await readdir(dir).catch(() => [])) {
    if (!/^[a-zA-Z0-9]+\.json$/.test(file)) continue
    const path = join(dir, file)
    try {
      if (Date.now() - (await stat(path)).mtimeMs > month) await unlink(path)
    } catch { /* A page can have replaced its picture meanwhile. */ }
  }
}

export function last(data: string, task: string) {
  const bytes = read(name(data, task))
  if (bytes) try { return JSON.parse(bytes.toString()) } catch { /* A partial picture is of no use. */ }
  return null
}

// The first capture after moving a view to the hidden window can lose its surface while
// Chromium is replacing the document. Ask for the frame of the new document once.
// While a view changes windows it can have nothing to show. What the page says still counts then.
export async function capture(page: WebContents) {
  async function again(error: unknown) {
    if (!(error instanceof Error) || error.message !== 'UnknownVizError') return null
    await wait(50)
    return page.capturePage().catch(() => null)
  }
  const image = await page.capturePage().catch(again)
  if (page.isDestroyed()) throw new Error('The page is gone')
  return image && !image.isEmpty() ? image : null
}

export async function picture(page: WebContents) {
  const image = await capture(page)
  return image && 'data:image/jpeg;base64,' + image.toJPEG(88).toString('base64')
}

export async function remember(data: string, task: string, page: WebContents,
    current: ReturnType<typeof state>, still: () => boolean) {
  const { url, file, title, error } = current.now()
  if (!url || url === 'about:blank' || error) return
  const same = () => still() && !page.isDestroyed() && page.getURL() === url
  // The same call of webContents waits for the last slow file of the page.
  const scroll = await page.mainFrame.executeJavaScript('[window.scrollX,window.scrollY]')
  // The page itself answers here and can have names of its own.
  const place = Array.isArray(scroll) && scroll.length === 2 && scroll.every(Number.isFinite) ? scroll : undefined
  await mkdir(folder(data), { recursive: true, mode: 0o700 })
  function save(picture: string) {
    if (same()) replace(name(data, task), JSON.stringify({ url, file, title, scroll: place, at: Date.now(), picture }))
  }
  // A view that has just changed windows can have nothing to show for a moment, or never answer.
  for (let tries = 0; tries < 3 && same(); tries++) {
    if (tries) await wait(100)
    const shot = await Promise.race([picture(page).catch(() => null), wait(1000, null)])
    if (shot) return save(shot)
    // The new place goes with the older picture of the same address until there is a new one.
    const before = tries ? undefined : last(data, task)
    if (before?.url === url) save(before.picture)
  }
}
