import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Socket } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { TestContext } from 'node:test'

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
