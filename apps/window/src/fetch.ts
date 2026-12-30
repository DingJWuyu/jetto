// The update session is separate from every page. Only the test build can start on plain HTTP.
// A redirect, including one from the test server, must lead to HTTPS.
import type { ClientRequest, ClientRequestConstructorOptions } from 'electron'
import { pipeline, type Readable, Writable } from 'node:stream'

export class Miss extends Error {
  readonly kind: 'offline' | 'missing' | 'broken' | 'unsigned' | 'room' | 'save'
  constructor(kind: Miss['kind'], reason?: string) {
    super(reason)
    this.kind = kind
  }
}

// The request owns the block until the consumer has finished with it.
export type Get = (address: string, take: (bytes: Buffer) => void | Promise<void>, signal: AbortSignal) => Promise<void>
type Start = (options: ClientRequestConstructorOptions) => ClientRequest

export function requests(start: Start, test = false): Get {
  return (address, take, signal) => new Promise((resolve, reject) => {
    const url = URL.parse(address)
    if (!url || url.username || url.password || (url.protocol !== 'https:' &&
        !(test && url.protocol === 'http:' && url.hostname === '127.0.0.1'))) return reject(new Miss('broken'))
    url.search = url.hash = ''
    if (signal.aborted) return reject(new Miss('broken'))
    const request = start({
      url: url.href, headers: { 'User-Agent': 'Jetto' }, credentials: 'omit', redirect: 'manual', cache: 'no-store',
    })
    let redirects = 0, answered = false, ended = false
    const lost = () => finish(new Miss(answered ? 'broken' : 'offline'))
    const stop = () => finish(new Miss('broken'))
    let clock = setTimeout(lost, 30_000)
    function finish(error?: unknown) {
      if (ended) return
      ended = true
      clearTimeout(clock)
      signal.removeEventListener('abort', stop)
      if (error) {
        reject(error)
        request.abort()
      } else resolve()
    }
    signal.addEventListener('abort', stop, { once: true })
    // Electron 45 can close the writable side before a response has even arrived.
    request.on('error', lost)
    request.on('redirect', (_code, _method, location) => {
      const to = URL.parse(location)
      if (++redirects > 10 || to?.protocol !== 'https:' || to.username || to.password) return stop()
      request.followRedirect()
    })
    request.once('response', response => {
      answered = true
      response.on('error', stop)
      response.once('aborted', stop)
      if (response.statusCode !== 200) return finish(new Miss(response.statusCode === 404 ? 'missing' : 'broken'))
      // A pipe keeps Electron's blocks separate. Wait for each write before taking the
      // next block, and count only the time spent waiting for the server.
      async function store(bytes: Buffer) {
        if (ended) return
        clearTimeout(clock)
        await take(bytes)
        // Release a block's own storage now instead of holding a large part of the installer
        // until V8 collects it. Leave a shared buffer pool alone.
        const block = bytes.buffer
        if (block instanceof ArrayBuffer && bytes.length === block.byteLength) block.transfer(0)
        if (!ended) clock = setTimeout(lost, 30_000)
      }
      const sink = new Writable({
        highWaterMark: 1,
        write(bytes, _, done) {
          store(bytes).then(() => done(), error => { finish(error); done(error) })
        },
      })
      pipeline(response as typeof response & Readable, sink, error => error ? stop() : finish())
    })
    request.end()
  })
}
