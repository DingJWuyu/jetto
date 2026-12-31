// A web page gets only the files below its own folder, and only the kinds a page needs.
// The preview and the browser tab use the same rules for a task's files.
import { extname, isAbsolute, relative, sep } from 'node:path'
import { Readable } from 'node:stream'
import { stat } from './disk.ts'
import { find, first, opened, ordinary, whole } from './files.ts'
import { startsProgram } from './opening.ts'

const piece = 4 << 20, largest = 64 << 20
const media = {
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.mp3': 'audio/mpeg', '.wav': 'audio/wav',
  '.ogg': 'audio/ogg', '.m4a': 'audio/mp4', '.flac': 'audio/flac',
}
const playable = new Map(Object.entries({
  ...media, '.m4v': 'video/mp4', '.mov': 'video/quicktime', '.mkv': 'video/x-matroska',
  '.aac': 'audio/aac', '.oga': 'audio/ogg', '.opus': 'audio/ogg',
}))
const html = 'text/html; charset=utf-8', script = 'text/javascript; charset=utf-8'
const kinds = new Map(Object.entries({
  ...media, '.html': html, '.htm': html, '.js': script, '.mjs': script, '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.map': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.avif': 'image/avif',
  '.ico': 'image/x-icon', '.bmp': 'image/bmp', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf',
  '.otf': 'font/otf', '.wasm': 'application/wasm', '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json',
}))

export const plays = (path: string) => playable.get(extname(path).toLowerCase())

export function answer<T extends Buffer<ArrayBuffer> | ReadableStream>(type: string, bytes: T, status = 200) {
  const headers = new Headers({ 'Content-Type': type, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' })
  return { status, headers, bytes }
}
const nothing = () => answer('text/plain; charset=utf-8', Buffer.from("This file isn't part of this page."), 404)

function publicName(name: string) {
  return ordinary(name) && !name.startsWith('.') && !/^(auth|credentials)\.json$/i.test(name)
}

// A local directory link or a Windows short name can give a file another name.
function partOfPage(root: string, folder: string, path: string) {
  const below = relative(folder, path)
  if (isAbsolute(below) || !below.split(sep).every(publicName) ||
      !relative(root, path).split(sep).every(publicName)) return
  return kinds.get(extname(path).toLowerCase())
}

function wanted(range: string, size: number, media: boolean) {
  const match = /^bytes=\s*(\d+)\s*-\s*(\d*)\s*$/.exec(range)
  if (!match) return
  const from = Number(match[1])
  const end = media && !match[2] ? size : Math.min(size, from + piece, match[2] ? Number(match[2]) + 1 : size)
  if (from < end) return { from, end }
}

// The player gets a selected recording. A page gets only the public parts of its own folder.
async function read(top: string, names: string[], range: string | null, folder?: string) {
  const saved = await opened(top, names)
  if (!saved) return
  const { handle, size, path } = saved
  let streaming = false
  try {
    const player = folder === undefined
    const type = player ? plays(path) : partOfPage(top, folder, path)
    if (!type) return
    if (player) {
      const start = await first(handle, Math.min(4, size))
      if (start.length < 4 || startsProgram(start)) return
    }
    let part = range === null ? undefined : wanted(range, size, /^(audio|video)\//.test(type))
    if (player && range !== null && !part) return
    // A large film can start without a Range. Other large files must be asked for in parts.
    if (!part && size > largest && player) part = { from: 0, end: piece }
    let result
    if (part) {
      const { from, end } = part
      let length = end - from
      if (length > piece) {
        // Chromium takes an open range to be the rest of the recording. A short answer cuts it off.
        // The stream owns the handle until the last piece or until the player cancels it.
        const stream = handle.createReadStream({ start: from, end: end - 1, highWaterMark: 256 << 10 })
        result = answer(type, Readable.toWeb(stream, { strategy: { highWaterMark: 1 } }) as ReadableStream, 206)
        streaming = true
      } else {
        const bytes = await first(handle, length, from)
        length = bytes.length
        if (!length) return
        result = answer(type, bytes, 206)
      }
      result.headers.set('Content-Length', String(length))
      result.headers.set('Content-Range', 'bytes ' + from + '-' + (from + length - 1) + '/' + size)
    } else {
      const bytes = size <= largest && await whole(handle, largest)
      result = bytes ? answer(type, bytes) :
        answer('text/plain; charset=utf-8', Buffer.from('This file is too large to give as a whole.'), 413)
    }
    result.headers.set('Accept-Ranges', 'bytes')
    return result
  } finally { if (!streaming) await handle.close() }
}

export function play(top: string, names: string[], range: string | null) {
  if (plays(names.at(-1) ?? '')) return read(top, names, range)
}

export async function site(top: string, base: string, path: string, range: string | null) {
  try {
    const names = path.split('/').map(decodeURIComponent).filter(n => n && n !== '.')
    if (!names.every(publicName)) return nothing()
    const root = await find(top, '')
    if (!root) return nothing()
    let found = await find(root, names.join('/'))
    if (!found) return nothing()
    if ((await stat(found)).isDirectory()) found = await find(root, [...names, 'index.html'].join('/'))
    const folder = await find(root, base)
    if (!found || !folder) return nothing()
    return await read(root, relative(root, found).split(sep), range, folder) ?? nothing()
  } catch { /* Bad escapes, missing files and refused names have the same answer. */ }
  return nothing()
}
