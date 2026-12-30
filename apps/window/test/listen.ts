import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { closeSync, constants, mkdtempSync, openSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Socket } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { TestContext } from 'node:test'
import { start } from '../src/process.ts'

export async function listen(t: TestContext, answer: (s: Socket) => void) {
  const data = mkdtempSync(join(realpathSync.native(tmpdir()), 'j-'))
  const name = process.platform === 'win32' ? '\\\\.\\pipe\\jetto-' + randomBytes(16).toString('hex') : join(data, 'engine.sock')
  const server = createServer(socket => {
    socket.on('error', () => {})
    answer(socket)
  })
  t.after(async () => {
    await new Promise<void>(done => server.close(() => done()))
    rmSync(data, { recursive: true, force: true })
  })
  server.listen(name)
  await once(server, 'listening')
  const address = (key: string) => writeFileSync(join(data, 'engine.address'), name + '\n' + key + '\n')
  address('first')
  return { data, address }
}

// Use a real lock. On Linux /proc/locks must be able to find the process that took it.
export async function hold(data: string) {
  const file = join(data, 'engine.lock')
  if (process.platform === 'linux') {
    const lock = start('flock', [file, 'cat'], { stdio: 'pipe' })
    const closed = once(lock, 'close')
    lock.stdin!.write('ready')
    await once(lock.stdout!, 'data')
    return async () => { lock.stdin!.end(); await closed }
  }
  const exclusive = process.platform === 'darwin' ? 0x20 | constants.O_NONBLOCK : 0x10000000
  const fd = openSync(file, constants.O_CREAT | constants.O_RDWR | exclusive, 0o600)
  return async () => closeSync(fd)
}
