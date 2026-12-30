// A web page gets only the files below its own folder, and only the kinds a page needs.
// The preview and the browser tab use the same rules for a task's files.
import type { FileHandle } from 'node:fs/promises'
import { extname, isAbsolute, relative, sep } from 'node:path'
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

export function answer(type: string, bytes: Buffer<ArrayBuffer>, status = 200) {
  const headers = new Headers({ 'Content-Type': type, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' })
  return { status, headers, bytes }
}
const nothing = () => answer('text/plain; charset=utf-8', Buffer.from("This file isn't part of this page."), 404)

// A player asks for a start and sometimes a last byte. An open end still gets at most one piece.
function wanted(range: string, size: number) {
  const match = /^bytes=\s*(\d+)\s*-\s*(\d*)\s*$/.exec(range)
  if (!match) return
  const from = Number(match[1]), end = Math.min(size, from + piece, match[2] ? Number(match[2]) + 1 : size)
  if (from < end) return { from, end }
}

async function read(file: FileHandle, size: number, type: string, range: string | null, player: boolean) {
  let part = range === null ? undefined : wanted(range, size)
  if (player && range !== null && !part) return
  // A large film can start without a Range. Other large files must be asked for in parts.
  if (!part && size > largest && player) part = { from: 0, end: piece }
  let result
  if (part) {
    const bytes = await first(file, part.end - part.from, part.from)
    if (!bytes.length) return
    result = answer(type, bytes, 206)
    result.headers.set('Content-Range', 'bytes ' + part.from + '-' + (part.from + bytes.length - 1) + '/' + size)
  } else {
    const bytes = size <= largest && await whole(file, largest)
    result = bytes ? answer(type, bytes) :
      answer('text/plain; charset=utf-8', Buffer.from('This file is too large to give as a whole.'), 413)
  }
  result.headers.set('Accept-Ranges', 'bytes')
  return result
}

export async function play(top: string, names: string[], range: string | null) {
  const type = plays(names.at(-1) ?? '')
  if (!type) return
  const file = await opened(top, names)
  if (!file) return
  try {
    const start = await first(file.handle, Math.min(4, file.size))
    if (start.length === 4 && !startsProgram(start)) return await read(file.handle, file.size, type, range, true)
  } finally { await file.handle.close() }
}

function publicName(name: string) {
  return ordinary(name) && !name.startsWith('.') && !/^(auth|credentials)\.json$/i.test(name)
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
    // A local directory link or a Windows short name can give a file another name.
    const folder = await find(root, base)
    if (!found || !folder) return nothing()
    const file = await opened(root, relative(root, found).split(sep))
    if (!file) return nothing()
    try {
      const below = relative(folder, file.path)
      if (isAbsolute(below) || !below.split(sep).every(publicName) ||
          !relative(root, file.path).split(sep).every(publicName)) return nothing()
      const type = kinds.get(extname(file.path).toLowerCase())
      if (type) return await read(file.handle, file.size, type, range, false) ?? nothing()
    } finally { await file.handle.close() }
  } catch { /* Bad escapes, missing files and refused names have the same answer. */ }
  return nothing()
}
