import { constants } from 'node:fs'
import { basename, extname, join } from 'node:path'
import { at } from '../../../ui/src/bridge.ts'
import { origin } from './contract.ts'
import { copyFile, lstat, mkdir, mkdtemp, rm, stat } from './disk.ts'
import { opened, ordinary, whole } from './files.ts'
import { type Folders, isId } from './folders.ts'

export const largestPicture = 25 << 20
const kinds = new Map(Object.entries({
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
  '.webp': 'image/webp', '.bmp': 'image/bmp', '.ico': 'image/x-icon', '.avif': 'image/avif',
}))
const svg = 'image/svg+xml'
const svgRules = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; sandbox"

// Only the dialog and files from the isolated preload reach here. SVG goes to the agent as text.
// Keep each picture separately, so two with the same name can go in one message.
async function keep(data: string, file: string) {
  const name = basename(file)
  if (!kinds.has(extname(name).toLowerCase())) return file
  let dir: string | undefined
  try {
    if (!(await stat(file)).isFile()) return file
    const files = join(data, 'files')
    await mkdir(files, { recursive: true, mode: 0o700 })
    if (!(await lstat(files)).isDirectory()) return file
    dir = await mkdtemp(join(files, 'P'))
    const kept = join(dir, name)
    await copyFile(file, kept, constants.COPYFILE_EXCL)
    return kept
  } catch {
    if (dir) await rm(dir, { recursive: true, force: true }).catch(() => {})
    return file
  }
}

export async function keepChosen(data: string, paths: string[]) {
  const kept = []
  for (const file of paths) kept.push(await keep(data, file))
  return kept
}

export async function dropped(data: string, paths: string[]) {
  if (paths.length === 1 && (await stat(paths[0]).catch(() => null))?.isDirectory()) {
    return { folder: paths[0], files: paths }
  }
  return { folder: null, files: await keepChosen(data, paths) }
}

// The same lookup supplies the image on the page and Save as. Decode one component at a time.
export async function picture(folders: Folders, src: string) {
  if (!src.startsWith(at.pictures)) return
  try {
    const [kind, id, ...parts] = src.slice(at.pictures.length).split(/[?#]/, 1)[0].split('/').map(decodeURIComponent)
    const name = parts.at(-1)
    if (!id || !isId(id) || !name || !ordinary(name)) return
    const kept = kind === 'files'
    const top = kept ? join(folders.data, 'files') : kind === 'copies' ? folders.task(id) : undefined
    if (!top) return
    const ext = extname(name).toLowerCase()
    const type = ext === '.svg' ? svg : kept && ext === '.mp3' ? 'audio/mpeg' : kinds.get(ext)
    if (!type) return
    const file = await opened(top, kept ? [id, ...parts] : parts)
    if (!file) return
    try {
      const bytes = file.size <= largestPicture && await whole(file.handle, largestPicture)
      if (bytes) return { name, type, bytes }
    } finally { await file.handle.close() }
  } catch { /* Bad escapes and files which went away have no picture. */ }
}

// The player of speech made in Jetto asks for a single range when the user jumps ahead.
export function part(range: string, size: number) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(range)
  if (!match) return
  const [, a, b] = match
  const from = a ? Number(a) : Math.max(0, size - Number(b))
  const end = a && b ? Math.min(size, Number(b) + 1) : size
  if (from < end) return { from, end }
}

export async function servePicture(folders: Folders, request: Request) {
  const found = request.method === 'GET' && await picture(folders, request.url)
  if (!found) return new Response(null, { status: 404 })
  const { bytes, type } = found
  const headers = new Headers({ 'Content-Type': type, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' })
  if (type === 'audio/mpeg') {
    headers.set('Accept-Ranges', 'bytes')
    const range = part(request.headers.get('Range') ?? '', bytes.length)
    if (range) {
      const { from, end } = range
      headers.set('Content-Range', 'bytes ' + from + '-' + (end - 1) + '/' + bytes.length)
      return new Response(bytes.subarray(from, end), { status: 206, headers })
    }
  } else {
    // Only the interface can copy an image into a canvas. An SVG has no script or network access.
    headers.set('Access-Control-Allow-Origin', origin)
    if (type === svg) headers.set('Content-Security-Policy', svgRules)
  }
  return new Response(bytes, { headers })
}
