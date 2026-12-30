import { readFile } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { plainPage } from './crash.ts'
import { origin } from './contract.ts'

// The page uses IPC, never fetch, to talk to the window. Spelling and permissions stay off until they are available locally.
export const policy = [
  "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob: pic://localhost",
  "media-src blob: pic://localhost doc:", "worker-src 'self' blob:", "connect-src 'none'", "frame-src doc: run:",
  "frame-ancestors 'none'", "object-src 'none'", "base-uri 'none'", "form-action 'none'",
].join('; ')

const kinds = new Map(Object.entries({
  '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml', '.wasm': 'application/wasm',
}))

// Serve only the interface from the archive. Its files have simple names on every system.
export async function serve(root: string, request: Request) {
  const url = new URL(request.url)
  const path = url.pathname === '/' ? '/index.html' : url.pathname
  const type = kinds.get(extname(path))
  if (request.method !== 'GET' || url.protocol + '//' + url.host !== origin || url.username || url.password ||
      !type || !/^\/(?:[\w.-]+\/)*[\w.-]+$/.test(path) || path.split('/').some(s => s.startsWith('.'))) {
    return new Response(null, { status: 404 })
  }
  try {
    const bytes = await readFile(join(root, path))
    const plain = path === '/stopped.html'
    return new Response(plain ? plainPage(bytes.toString(), process.platform) : bytes, { headers: {
      'Content-Type': type, 'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': plain ? policy.replace("script-src 'self'", "script-src 'none'") : policy,
    } })
  } catch { return new Response(null, { status: 404 }) }
}
