// A PDF goes to our own viewer over a port. A web page gets a fresh address for each choice of permissions.
// Only the main process knows which folder belongs to that address.
import { randomBytes } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { at } from '../../../ui/src/bridge.ts'
import { interfaceUrl, Refusal, unavailable } from './contract.ts'
import { opened, whole } from './files.ts'
import type { Folders } from './folders.ts'
import { pageBytes, rules } from './html.ts'
import { answer, play, plays, site } from './site.ts'
import { drive, trace } from './test.ts'

const largest = 150 << 20, largestPage = 20 << 20
const gone = () => new Refusal("This file isn't there anymore.")
const word = () => randomBytes(20).toString('hex')
const pdf = at.files + 'pdf/', player = at.files + 'play/'
const pdfRules = [
  "default-src 'none'", "script-src " + pdf + " 'wasm-unsafe-eval'", 'worker-src blob:', 'connect-src ' + pdf,
  "style-src " + pdf + " 'unsafe-inline'", 'img-src blob: data:', 'font-src ' + pdf + ' blob: data:',
  "base-uri 'none'", "form-action 'none'", "webrtc 'block'", 'sandbox allow-scripts',
].join('; ')
const assets = new Map(Object.entries({
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm',
}))

async function viewer(root: string, path: string) {
  if (!/^[\w./-]+$/.test(path) || path.includes('..')) return
  const bytes = await readFile(join(root, 'ui/pdf', path))
  const result = answer(assets.get(extname(path)) ?? 'application/octet-stream', bytes)
  result.headers.set('Content-Security-Policy', pdfRules)
  result.headers.set('Access-Control-Allow-Origin', '*')
  return result
}

type Page = { here: string; top: string; base: string; scripts: boolean; net: boolean }

export function previews(folders: Folders, root: string, allowScripts: boolean) {
  const pages: Page[] = []
  const visit = (url: string) => pages.find(p => url.startsWith(p.here))
  let policy: Promise<string> | undefined, script: Promise<Buffer<ArrayBuffer>> | undefined

  function file(args: unknown, source: Folders) {
    if (!args || typeof args !== 'object' || !('task' in args) || typeof args.task !== 'string' ||
        !('path' in args) || typeof args.path !== 'string') throw unavailable
    const top = source.task(args.task)
    if (!top) throw gone()
    return { top, path: args.path, names: args.path.split('/') }
  }

  async function see_file(args: unknown, source = folders) {
    const { top, path, names } = file(args, source)
    const document = extname(path).toLowerCase() === '.pdf'
    if (!document && !plays(path)) throw new Refusal("Jetto can't show this kind of file.")
    const saved = await opened(top, names)
    if (!saved) throw gone()
    try {
      const bytes = saved.size <= largest && await whole(saved.handle, largest).catch(() => { throw new Refusal("Jetto can't read this file.") })
      if (!bytes) throw new Refusal('This file is too large to show here.')
      if (!bytes.length) throw new Refusal('This file is empty.')
      if (document && !bytes.subarray(0, 1024).includes('%PDF-')) throw new Refusal("This isn't a PDF, whatever its name says.")
      return bytes.length === bytes.buffer.byteLength ? bytes.buffer : bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length)
    } finally { await saved.handle.close() }
  }

  async function see_page(args: unknown, source = folders) {
    if (!args || typeof args !== 'object' || !('scripts' in args) || typeof args.scripts !== 'boolean' ||
        !('net' in args) || typeof args.net !== 'boolean') throw unavailable
    const { scripts, net } = args
    if (scripts && !allowScripts) throw unavailable
    const { top, path, names } = file(args, source)
    if (!['.html', '.htm'].includes(extname(path).toLowerCase())) throw new Refusal("This isn't a web page.")
    const saved = await opened(top, names)
    if (!saved) throw gone()
    await saved.handle.close()
    if (!saved.size) throw new Refusal('This file is empty.')
    if (saved.size > largestPage) throw new Refusal('This page is too large to show here.')
    try {
      const id = word(), root = new URL(scripts ? at.scripts : at.files)
      // On Windows the previous renderer can still be running a loop when its frame is gone.
      // A new site keeps Chromium from giving the next visit to that same renderer.
      if (scripts) root.hostname = id + '.' + root.hostname
      const here = root.href + 'page/' + id + '/'
      const address = here + names.map(encodeURIComponent).join('/')
      pages.push({ here, top, base: names.slice(0, -1).join('/'), scripts, net })
      if (pages.length > 50) pages.shift()
      return address
    } catch { throw new Refusal("Jetto can't show this page now.") }
  }

  async function page(p: Page, path: string, range: string | null) {
    const { top, base, here, scripts, net } = p
    let result
    if (path === '.jetto.js') {
      script ??= readFile(join(root, 'see/page.js'))
      result = answer('text/javascript', await script)
    } else {
      const text = path.startsWith('.jetto/'), nonce = word()
      if (text && range !== null) return
      policy ??= readFile(join(root, 'see/policy.txt'), 'utf8')
      const csp = rules(await policy, here, nonce, scripts, net)
      result = await site(top, base, text ? path.slice('.jetto/'.length) : path, range)
      if (result.status === 200 && Buffer.isBuffer(result.bytes) && result.headers.get('Content-Type')?.startsWith('text/html')) {
        const body = pageBytes(result.bytes, here, nonce, scripts, text)
        result.bytes = body.bytes
        result.headers.set('Content-Type', body.type)
      } else if (text) result = answer('text/plain; charset=utf-8', Buffer.alloc(0), 404)
      result.headers.set('Content-Security-Policy', csp)
    }
    const { headers, status } = result
    // A drawing can have scripts too. Only a complete HTML page with our script in front may fill the frame.
    if (status < 300 && (status !== 200 || !headers.get('Content-Type')?.startsWith('text/html'))) {
      headers.set('Content-Disposition', 'attachment')
    }
    headers.set('Access-Control-Allow-Origin', '*')
    headers.set('X-DNS-Prefetch-Control', 'off')
    headers.set('Referrer-Policy', 'no-referrer')
    return result
  }

  async function get(request: Request) {
    if (request.method !== 'GET') return
    const url = request.url.split(/[?#]/, 1)[0], range = request.headers.get('Range')
    if (url.startsWith(pdf)) return viewer(root, url.slice(pdf.length))
    if (url.startsWith(player)) {
      const [task, ...names] = url.slice(player.length).split('/').map(decodeURIComponent)
      const top = folders.task(task)
      if (top) return play(top, names, range)
    }
    const p = visit(url)
    if (p) return page(p, url.slice(p.here.length), range)
  }

  async function serve(request: Request) {
    const found = await get(request).catch(() => undefined)
    if (!found) return new Response(null, { status: 404 })
    if (drive && found.status === 206 && request.url.startsWith(player)) {
      trace('206 ' + found.headers.get('Content-Type') + ' ' + found.headers.get('Content-Range'))
    }
    return new Response(found.bytes, { status: found.status, headers: found.headers })
  }

  // Only the interface can choose a different page. A script can navigate inside its own visit.
  function frame(url: string, from: string) {
    if (interfaceUrl(from)) return url === 'about:srcdoc' || url === pdf + 'frame.html' || !!visit(url)
    const p = visit(from)
    return !!p && url.startsWith(p.here)
  }

  return { see_file, see_page, serve, frame, internet: (from: string) => visit(from)?.net === true }
}
