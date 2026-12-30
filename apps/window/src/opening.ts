// The agent may have written the file. Its usual program can be allowed to show it, never to run it.
import { realpath } from 'node:fs/promises'
import { extname, relative, sep } from 'node:path'
import { find, first, opened, plain } from './files.ts'

const letters = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'pdf', 'docx', 'xlsx', 'pptx'])
const documents = new Set(['txt', 'md', 'markdown', 'log', 'csv', 'tsv', 'json', 'yaml', 'yml', 'toml'])
const media = new Set(['mp4', 'm4v', 'mov', 'webm', 'mkv', 'avi', 'mp3', 'wav', 'm4a', 'aac', 'ogg', 'oga', 'opus', 'flac'])
const shortcuts = new Set(['lnk', 'url', 'pif', 'scf', 'website', 'appref-ms'])
const settings = new Set(['.vscode', '.idea', '.devcontainer', '.fleet', '.zed', '.cursor', '.theia', '.vs'])

function special(names: string[]) {
  const name = names.at(-1)!
  return names.some(n => settings.has(n)) || name === '.devcontainer.json' ||
    /\.(code-workspace|code-profile|sublime-project|sublime-workspace)$/.test(name)
}

export function startsProgram(bytes: Buffer) {
  const start = bytes.subarray(0, 4).toString('hex')
  return start.startsWith('4d5a') || start.startsWith('2321') ||
    ['7f454c46', 'feedface', 'feedfacf', 'cefaedfe', 'cffaedfe', 'cafebabe'].includes(start)
}

function text(bytes: Buffer) {
  // UTF-16 has zeros, but begins with its mark.
  return (bytes[0] === 255 && bytes[1] === 254) || (bytes[0] === 254 && bytes[1] === 255) || !bytes.includes(0)
}

export async function opening(top: string, path: string) {
  const found = await find(top, path)
  if (!found) return
  const root = await realpath(top).then(plain, () => undefined)
  if (!root) return
  const file = await opened(root, relative(root, found).split(sep))
  if (!file) return
  try {
    // Judge the real names. Even the usual program for a JSON file can be the editor itself.
    const settingsFile = special(relative(root, file.path).toLowerCase().split(sep))
    const ext = extname(file.path).slice(1).toLowerCase()
    const ordinary = !settingsFile && (documents.has(ext) || letters.has(ext))
    const start = ordinary ? Buffer.alloc(0) : await first(file.handle, Math.min(file.size, 8192))
    // A playlist or a program can have the name of a film.
    const plays = !settingsFile && media.has(ext) && !text(start) && !startsProgram(start)
    const kind = ordinary || plays ? 'plain' : !shortcuts.has(ext) && text(start) ? 'notepad' : 'folder'
    const own = kind === 'plain' || (kind === 'notepad' && !settingsFile && (ext === 'html' || ext === 'htm'))
    const editor = !settingsFile && !letters.has(ext) && !media.has(ext)
    return { path: file.path, kind, own, editor }
  } finally { await file.handle.close() }
}
