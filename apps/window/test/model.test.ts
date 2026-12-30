import type { ClientRequest } from 'electron'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { Miss, requests } from '../src/fetch.ts'
import { download, models, present, trouble } from '../src/model.ts'

test('both models name a fixed version, size and sum', () => {
  assert.deepEqual(models.map(m => [m.id, m.size]), [['parakeet', 486_280_096], ['whisper', 193_749_056]])
  for (const m of models) {
    assert.match(m.at, /^https:\/\/huggingface\.co\/handy-computer\/[\w-]+\/resolve\/[0-9a-f]{40}\/$/)
    assert.match(m.sha256, /^[0-9a-f]{64}$/)
    assert.match(m.file, /^[\w.-]+\.gguf$/)
  }
})

test('only a whole model reaches its name and a stopped download leaves no part', async t => {
  const top = mkdtempSync(join(tmpdir(), 'jetto-model-')), folder = join(top, 'dictation')
  const file = join(folder, 'small.gguf')
  let body = 'words', calls = 0, long = 5
  const server = createServer((req, res) => {
    calls++
    assert.equal(req.url, '/small.gguf')
    assert.equal(req.headers['user-agent'], 'Jetto')
    res.writeHead(200, { 'Content-Length': long, Connection: 'close' })
    res.end(body)
  })
  t.after(() => { server.close(); server.closeAllConnections(); rmSync(top, { recursive: true, force: true }) })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const addr = server.address()
  assert.ok(addr && typeof addr !== 'string')
  const model = { id: 'small', at: 'http://127.0.0.1:' + addr.port + '/', file: 'small.gguf', size: 5,
    sha256: createHash('sha256').update(body).digest('hex'), asks: false }
  const get = requests(opts => request(opts.url!, { headers: { 'User-Agent': 'Jetto' } }) as unknown as ClientRequest, true)
  const active = new AbortController(), progress: number[] = []
  const take = () => download(folder, model, get, active.signal, p => progress.push(p))
  await take()
  assert.deepEqual(progress, [100])
  assert.equal(readFileSync(file, 'utf8'), 'words')
  assert.ok(present(folder, model))
  rmSync(file)
  writeFileSync(file + '.part', 'old')
  for (const [bytes, length, why] of [['wards', 5, 'wrong'], ['wor', 3, 'broken'], ['wor', 5, 'broken'], ['words and more', 14, 'wrong']] as const) {
    body = bytes
    long = length
    await assert.rejects(take(), error => trouble(error) === why)
    assert.deepEqual(readdirSync(folder), [])
  }
  body = 'words'
  long = 5
  await assert.rejects(download(folder, model, get, active.signal, () => active.abort()))
  assert.deepEqual(readdirSync(folder), [])
  assert.equal(calls, 6)
  const signal = new AbortController().signal
  await assert.rejects(download(folder, { ...model, size: Number.MAX_SAFE_INTEGER }, get, signal, () => {}), { kind: 'room' })
  assert.equal(calls, 6, 'no connection when the disk is full')
  assert.deepEqual(readdirSync(folder), [])
  assert.equal(trouble({ code: 'ENOSPC' }), 'room')
  assert.equal(trouble({ code: 'EACCES' }), 'save')
  assert.equal(trouble(new Miss('offline')), 'away')
  assert.equal(trouble(new Miss('missing')), 'broken')
})
