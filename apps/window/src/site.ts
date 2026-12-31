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
export const nothing = () => answer('text/plain; charset=utf-8', Buffer.from("This file isn't part of this page."), 404)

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
async function read(top: string, names: string[], range: string | null, folder?: string, stream = true) {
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
    let part = range === null ? undefined : wanted(range, size, stream && /^(audio|video)\//.test(type))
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

export async function site(top: string, base: string, path: string, range: string | null, stream = true) {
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
    return await read(root, relative(root, found).split(sep), range, folder, stream) ?? nothing()
  } catch { /* Bad escapes, missing files and refused names have the same answer. */ }
  return nothing()
}

// An element may name the source file it came from. Treat that name as a suggestion, even when it is absolute.
export async function known(top: string, named: string, decoded = false) {
  const root = await find(top, '')
  if (!root) return
  const clean = (decoded ? named : named.split(/[?#]/, 1)[0]).replaceAll('\\', '/')
  const front = root.replaceAll('\\', '/') + '/'
  const rest = clean.slice(0, front.length).toLowerCase() === front.toLowerCase() ? clean.slice(front.length) : clean.replace(/^\//, '')
  const names = rest.split('/')
  if (!names.every(publicName)) return
  const file = await opened(root, names)
  if (!file) return
  await file.handle.close()
  const parts = relative(root, file.path).split(sep)
  if (parts.every(publicName)) return parts.join('/')
}

// The tag or its words identify a line only if they occur once.
export async function lineOf(top: string, path: string, tag: string, words: string) {
  const names = path.split('/')
  if (!names.every(publicName)) return
  const file = await opened(top, names)
  if (!file) return
  try {
    if (file.size > piece) return
    const text = (await whole(file.handle, piece))?.toString()
    if (!text) return
    for (const [part, least] of [[tag.trim(), 5], [words.trim(), 4]] as const) {
      if (Buffer.byteLength(part) < least) continue
      const at = text.indexOf(part)
      if (at >= 0 && text.indexOf(part, at + part.length) < 0) return text.slice(0, at).split('\n').length
    }
  } finally { await file.handle.close() }
}

// When the page's tools have no usable answer, try the HTML file at this address.
export async function placeOf(top: string, said: unknown, url: string, tag: string, words: string) {
  if (said && typeof said === 'object' && 'file' in said && typeof said.file === 'string') {
    const file = await known(top, said.file)
    if (file) {
      const line = 'line' in said && typeof said.line === 'number' ? said.line : 0
      return { file, line: Number.isInteger(line) && line > 0 && line < 10_000_000 ? line : null }
    }
  }
  let path: string
  try { path = decodeURIComponent(new URL(url).pathname) } catch { return null }
  for (const name of [path, path.replace(/\/?$/, '/index.html'), 'public' + path]) {
    const file = await known(top, name, true)
    if (!file || !/\.html?$/.test(file)) continue
    const line = await lineOf(top, file, tag, words)
    if (line) return { file, line }
  }
  return null
}
