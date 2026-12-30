import assert from 'node:assert/strict'
import { appendFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, truncateSync, unlinkSync, writeFileSync } from 'node:fs'
import { open } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { at } from '../../../ui/src/bridge.ts'
import type { Push } from '../../../ui/src/protocol.ts'
import { checked, find, opened, ordinary, plain, whole } from '../src/files.ts'
import { Folders } from '../src/folders.ts'
import { dropped, keepChosen, largestPicture, part, picture, servePicture } from '../src/pictures.ts'

const windows = process.platform === 'win32'
function folder(t: TestContext) {
  const data = mkdtempSync(join(realpathSync.native(tmpdir()), 'jetto-files-'))
  t.after(() => rmSync(data, { recursive: true, force: true }))
  const folders = new Folders(data), top = folders.task('T1')!
  const write = (path: string, text: string | Buffer = 'png') => {
    const file = join(data, path)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, text)
    return file
  }
  const get = (name: string) => picture(folders, at.pictures + name)
  return { data, folders, top, write, get }
}

test('a file opened outside stays outside when the path is replaced before the check', async t => {
  const { top, write } = folder(t)
  const out = write('out/a.txt', 'x'), file = write('copies/T1/a.txt', 'x')
  if (!windows) {
    unlinkSync(file)
    symlinkSync(out, file)
  }
  const wrong = await open(windows ? out : file)
  try {
    unlinkSync(file)
    writeFileSync(file, 'x')
    assert.equal(await checked(wrong, file, top), undefined)
    const right = await open(file)
    try { assert.deepEqual(await checked(right, file, top), { path: file, size: 1, links: 1 }) }
    finally { await right.close() }
  } finally { await wrong.close() }
})

test('only pictures in our own folders and task folders reach the page', async t => {
  const { data, top, folders, write, get } = folder(t)
  write('files/01AB/a b.png')
  const photo = write('copies/T1/docs/x.JPG', 'jpg')
  write('copies/T1/.env', 'no')
  write('copies/T1/x.svg', '<svg/>')
  write('secret.png')
  write('project/art/p.png')
  folders.learn({ t: 'changes', changes: [{ is: 'task', task: { id: 'T9', folder: join(data, 'project') } }] } as Push)
  assert.deepEqual(await get('files/01AB/a%20b.png?read'), { name: 'a b.png', type: 'image/png', bytes: Buffer.from('png') })
  assert.equal((await get('copies/T1/docs/x.JPG'))?.type, 'image/jpeg')
  assert.equal((await get('copies/T1/x.svg'))?.type, 'image/svg+xml')
  assert.ok(await get('copies/T9/art/p.png'))
  for (const path of [
    'copies/T9/../secret.png', 'copies/T9/%2e%2e/secret.png', 'copies/T1/.env', 'copies/T1/x.svg.html',
    'copies/T1/COM1.png', 'copies/T1/nul', 'copies/T1/%5C%5Cserver%5Cshare%5Cx.png', 'copies/T1//server/share/x.png',
    'copies/T1/x.png:evil.png', 'copies/T1/../../secret.png', 'copies/T1/%2e%2e/%2e%2e/secret.png',
    'copies/T1/..%5C..%5Csecret.png', 'copies/..%2F/secret.png', 'secret.png', 'files/01AB/missing.png',
    'copies/T1/C:%5Csecret.png', 'copies/T1/%FF.png', 'copies/T1/%6.png', 'copies/T1/docs%2Fx.JPG',
  ]) assert.equal(await get(path), undefined, path)
  if (windows) for (const dev of ['nul', 'CON.png', 'com1.png', 'LPT²', 'aux .png']) assert.ok(!ordinary(dev), dev)
  for (const normal of ['console.png', 'com10.png']) assert.ok(ordinary(normal))
  assert.equal(await find(top, 'docs/x.JPG'), photo)
  assert.equal(await find(top, 'docs'), dirname(photo))
  for (const path of ['../../secret.png', 'C:\\Windows', 'docs/../../..', '.git', 'missing.txt']) {
    assert.equal(await find(top, path), undefined, path)
  }
  assert.equal(await picture(folders, 'file:///files/01AB/a%20b.png'), undefined)
  assert.equal(await picture(folders, 'pic://other/files/01AB/a%20b.png'), undefined)
})

test('a picture behind any link stays closed, even a junction within the task', async t => {
  const { data, top, write, get } = folder(t)
  write('copies/T1/in/a.png')
  write('out/a.png', 'no')
  const link = (name: string, to: string) => symlinkSync(to, join(top, name), windows ? 'junction' : 'dir')
  link('near', join(top, 'in'))
  link('out', join(data, 'out'))
  assert.ok(await get('copies/T1/in/a.png'))
  assert.equal(await get('copies/T1/out/a.png'), undefined)
  assert.equal(await get('copies/T1/near/a.png'), undefined)
  assert.equal(await find(top, 'out/a.png'), undefined)
  assert.equal(await find(top, 'out'), undefined)
  assert.equal(await find(top, 'near/a.png'), join(top, 'in/a.png'))
  if (!windows) return
  try { symlinkSync('\\\\jetto.invalid\\share\\a.png', join(top, 'far.png'), 'file') }
  catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'EPERM') throw e
    t.diagnostic('Windows does not allow this account to create a file link to another computer.')
    return
  }
  const start = performance.now()
  assert.equal(await get('copies/T1/far.png'), undefined)
  assert.equal(await find(top, 'far.png'), undefined)
  assert.ok(performance.now() - start < 500)
})

test('Git by another name stays closed', async t => {
  const { top, write, get } = folder(t)
  write('copies/T1/.git/config', '[core]')
  write('copies/T1/.git/a.png')
  for (const dir of ['.git', '.git.', '.git ', 'GIT~1', '.GIT.', '.GIT']) {
    assert.equal(await find(top, dir + '/config'), undefined, dir)
    assert.equal(await get('copies/T1/' + dir + '/a.png'), undefined, dir)
  }
})

test('a huge picture is refused before reading it', async t => {
  const { write, get } = folder(t)
  const file = write('files/01AB/big.png')
  truncateSync(file, largestPicture + 1)
  assert.equal(await get('files/01AB/big.png'), undefined)
  truncateSync(file, largestPicture)
  assert.equal((await get('files/01AB/big.png'))?.bytes.length, 25 << 20)
})

test('a picture that an agent is still writing is read to its end, up to the limit', async t => {
  const { top, write } = folder(t)
  const path = write('copies/T1/chart.png', 'first')
  const file = await opened(top, ['chart.png'])
  assert.ok(file)
  t.after(() => file.handle.close())
  appendFileSync(path, ' and the rest')
  assert.equal(file.size, 5)
  assert.equal((await whole(file.handle, 18))?.toString(), 'first and the rest')
  assert.equal(await whole(file.handle, 17), undefined)
})

test('Save as takes only the last decoded name of a picture', async t => {
  const { write, get } = folder(t)
  write('copies/T1/a/my chart.png')
  assert.equal((await get('copies/T1/a/my%20chart.png'))?.name, 'my chart.png')
  for (const odd of ['copies/T1/..', 'copies/T1/a%5Cb.png', 'copies/T1/a%2Fb.png', 'copies/T1/c%3Ab.png', '']) {
    assert.equal(await get(odd), undefined)
  }
})

test('only a chosen picture is kept, and it stays the same when the original changes', async t => {
  const { data, write, get } = folder(t)
  const given = [write('shot one.PNG'), write('notes.txt'), write('logo.svg', '<svg/>'), join(data, 'folder.png'), join(data, 'gone.png')]
  mkdirSync(given[3])
  const [first, ...rest] = await keepChosen(data, given)
  assert.equal(dirname(dirname(first)), join(data, 'files'))
  assert.equal(basename(first), 'shot one.PNG')
  assert.deepEqual(rest, given.slice(1))
  writeFileSync(given[0], 'changed')
  const id = basename(dirname(first))
  assert.equal((await get('files/' + id + '/shot%20one.PNG'))?.bytes.toString(), 'png')
  assert.notEqual((await keepChosen(data, [given[0]]))[0], first)
  assert.deepEqual(await dropped(data, [given[3]]), { folder: given[3], files: [given[3]] })
  assert.deepEqual(await dropped(data, rest), { folder: null, files: rest })
})

test('Windows prefixes go away for a drive and stay for a share', () => {
  assert.equal(plain('\\\\?\\C:\\a\\b.ts'), 'C:\\a\\b.ts')
  assert.equal(plain('\\\\?\\UNC\\s\\x'), '\\\\?\\UNC\\s\\x')
})

test('the picture handler serves only GET and protects a drawing even when opened by itself', async t => {
  const { folders, write } = folder(t)
  write('copies/T1/art.svg', '<svg/>')
  const get = (method: string) => servePicture(folders, new Request('pic://localhost/copies/T1/art.svg', { method }))
  assert.equal((await get('POST')).status, 404)
  const response = await get('GET')
  assert.equal(response.headers.get('Content-Type'), 'image/svg+xml')
  assert.equal(response.headers.get('X-Content-Type-Options'), 'nosniff')
  assert.equal(response.headers.get('Cache-Control'), 'no-store')
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), 'jetto://app')
  assert.equal(response.headers.get('Content-Security-Policy'), "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; sandbox")
  assert.equal(await response.text(), '<svg/>')
})

test('the player gets a range of kept speech only', async t => {
  const { folders, write, get } = folder(t)
  write('files/P9/said.mp3', Buffer.from([1, 2, 3]))
  write('copies/T1/said.mp3', 'no')
  assert.equal(await get('copies/T1/said.mp3'), undefined)
  for (const [range, from, end] of [['bytes=0-', 0, 10], ['bytes=3-5', 3, 6], ['bytes=8-99', 8, 10], ['bytes=-4', 6, 10]] as const) {
    assert.deepEqual(part(range, 10), { from, end })
  }
  for (const range of ['bytes=10-', 'bytes=5-3', 'bytes=0-1,4-5', 'lines=1-2', 'bytes=-']) assert.equal(part(range, 10), undefined)
  const response = await servePicture(folders, new Request('pic://localhost/files/P9/said.mp3', { headers: { Range: 'bytes=1-' } }))
  assert.equal(response.status, 206)
  assert.equal(response.headers.get('Content-Range'), 'bytes 1-2/3')
  assert.deepEqual([...new Uint8Array(await response.arrayBuffer())], [2, 3])
})
