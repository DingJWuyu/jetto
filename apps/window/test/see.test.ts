import assert from 'node:assert/strict'
import { cpSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, truncateSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { at } from '../../../ui/src/bridge.ts'
import { Refusal, unavailable } from '../src/contract.ts'
import { Folders } from '../src/folders.ts'
import { pageBytes } from '../src/html.ts'
import { previews } from '../src/see.ts'
import { site } from '../src/site.ts'

function setup(t: TestContext, scripts = true) {
  const root = mkdtempSync(join(realpathSync.native(tmpdir()), 'jetto-see-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  cpSync(join(import.meta.dirname, '../src/see'), join(root, 'see'), { recursive: true })
  const folders = new Folders(root), task = 'T1', top = folders.task(task)!
  const { see_file, see_page, serve, frame, internet } = previews(folders, root, scripts)
  const write = (name: string, text: string | Buffer = 'contents') => {
    const path = join(top, name)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, text)
    return path
  }
  const begin = (path: string, scripts = false, net = false) => see_page({ task, path, scripts, net })
  const get = (url: string, range?: string) => serve(new Request(url, { headers: range ? { Range: range } : {} }))
  const whole = (path: string) => see_file({ task, path })
  return { root, top, write, begin, get, whole, see_file, see_page, serve, frame, internet }
}

const reason = (text: string) => (error: unknown) =>
  error instanceof Refusal && error.problem.kind === 'other' && error.problem.text === text && error.problem.detail === null
const policy = (r: Response) => r.headers.get('Content-Security-Policy')!

test('a web page gets its own folder and nothing else', async t => {
  const { write, begin, get } = setup(t)
  const source = '<!doctype html><p>Hi'
  write('site/a b.html', source)
  write('site/more.html', '<p>More')
  write('site/draw.svg', '<svg/>')
  write('site/.env')
  write('site/notes.txt')
  write('top.css')
  write('site/private/.secret.css')
  write('site/.hidden/parts.js')
  write('site/CrEdEnTiAlS.json')
  write('site/AUTH.JSON')
  write('site/data.json', '{}')
  const first = await begin('site/a b.html')
  assert.match(first, /^doc:\/\/localhost\/page\/[a-f0-9]{40}\/site\/a%20b\.html$/)
  const here = first.split('site/')[0], ask = (name: string) => get(here + name)
  const page = await get(first), rules = policy(page)
  assert.equal(page.status, 200)
  assert.equal(page.headers.get('Content-Type'), 'text/html; charset=utf-8')
  assert.equal(page.headers.get('Referrer-Policy'), 'no-referrer')
  assert.equal(page.headers.get('X-DNS-Prefetch-Control'), 'off')
  assert.equal(page.headers.get('Access-Control-Allow-Origin'), '*')
  for (const rule of ["default-src 'none'", "script-src 'nonce-", "worker-src 'none'", "form-action 'none'", 'sandbox allow-scripts']) {
    assert.ok(rules.includes(rule), rule)
  }
  assert.doesNotMatch(rules, /https:|same-origin|\{/)
  const nonce = /'nonce-([a-f0-9]{40})'/.exec(rules)![1]
  assert.equal(await page.text(), '<!doctype html><script nonce="' + nonce + '" src="' + here + '.jetto.js" data-still></script>')
  const text = await ask('.jetto/site/a%20b.html')
  assert.equal(text.headers.get('Content-Type'), 'text/plain; charset=utf-8')
  assert.equal(await text.text(), source)
  assert.equal((await get(here + '.jetto/site/a%20b.html', 'bytes=0-')).status, 404)
  for (const path of ['site/draw.svg', 'site/.env', 'site/notes.txt', 'top.css', 'site/../top.css', '.jetto.js', '']) {
    assert.equal((await ask('.jetto/' + path)).status, 404, path)
  }
  assert.notEqual(policy(await get(first)), rules)
  for (const name of ['site/more.html', 'site/draw.svg', 'site/.env']) assert.match(policy(await ask(name)), /sandbox/)
  assert.equal((await ask('site/more.html')).headers.get('Content-Disposition'), null)
  assert.equal((await ask('site/draw.svg')).headers.get('Content-Disposition'), 'attachment')
  assert.equal((await get(first, 'bytes=0-')).headers.get('Content-Disposition'), 'attachment')
  assert.match(await (await ask('.jetto.js')).text(), /parent.postMessage/)
  assert.equal(await (await ask('site/data.json')).text(), '{}')
  for (const name of ['site/.env', 'site/notes.txt', 'top.css', 'site/../top.css', 'site/%2e%2e/top.css', 'site/..%2ftop.css',
    'site/%2ehidden/parts.js', 'site/private/.secret.css', 'site/CrEdEnTiAlS.json', 'site/%41UTH.JSON', 'site/%ff', 'site/%00', '']) {
    for (const range of [undefined, 'bytes=0-0']) assert.equal((await get(here + name, range)).status, 404, name)
  }
  assert.equal((await get(at.files + 'page/0000/site/a%20b.html')).status, 404)
  assert.equal((await get(first.replace('doc:', 'run:'))).status, 404)
  const run = await begin('site/a b.html', true)
  assert.match(run, /^run:\/\/([a-f0-9]{40})\.localhost\/page\/\1\/site\/a%20b\.html$/)
  const next = new URL(await begin('site/a b.html', true))
  assert.notEqual(new URL(run).hostname, next.hostname)
  assert.equal((await get(run.replace(new URL(run).hostname, next.hostname))).status, 404)
  assert.equal((await get(run.replace('run:', 'doc:'))).status, 404)
  assert.match(await (await get(run)).text(), /<\/script><p>Hi$/)
  assert.notEqual(first, await begin('site/a b.html', false, true))
  for (const name of ['site/notes.txt', '../x.html', 'site/gone.html', 'site', '']) await assert.rejects(begin(name))
  write('none.html', '')
  await assert.rejects(begin('none.html'), reason('This file is empty.'))
  truncateSync(write('large.html'), (20 << 20) + 1)
  await assert.rejects(begin('large.html'), reason('This page is too large to show here.'))
})

test('what the user allows is what the page gets, for one visit', async t => {
  const { write, begin, get, frame, internet } = setup(t)
  const name = 'café #%.htm'
  write(name, '<p>Yes')
  const old = await begin(name, true, true)
  for (const scripts of [true, false]) for (const net of [true, false]) {
    const url = await begin(name, scripts, net), rules = policy(await get(url))
    const here = url.slice(0, url.lastIndexOf('/') + 1)
    const part = (key: string) => rules.split('; ').find(rule => rule.startsWith(key + ' '))!.slice(key.length + 1)
    assert.equal(part('img-src'), here + ' data: blob:' + (net ? ' https:' : ''))
    assert.equal(part('connect-src'), !scripts ? here : net ? 'https: wss:' : "'none'")
    assert.equal(part('worker-src'), scripts ? 'blob: data:' : "'none'")
    if (scripts) assert.equal(part('script-src'), here + " 'unsafe-inline' 'unsafe-eval' data: blob:" + (net ? ' https:' : ''))
    else assert.match(part('script-src'), /^'nonce-[a-f0-9]{40}'$/)
    assert.doesNotMatch(rules, / http:|ipc|jetto:|pic:|same-origin/)
    assert.match(rules, /sandbox allow-scripts$/)
    assert.equal(internet(url), net)
    assert.ok(frame(url, at.page) && frame(here + 'more.html', url))
    assert.ok(!frame(old, url) && !frame('https://example.org/', url) && !frame(at.page, url))
  }
  assert.ok(frame('about:srcdoc', at.page) && frame(at.files + 'pdf/frame.html', at.page))
  assert.ok(frame(at.files + 'pdf/frame.html', at.page + '?chat=abc123#here'))
  for (const query of ['?chat=', '?chat=a&b', '?chat=../x', '?chat=' + 'x'.repeat(65), 'other?chat=a']) {
    assert.ok(!frame(at.files + 'pdf/frame.html', at.page + query))
  }
  assert.ok(!internet(at.page) && !internet('about:srcdoc') && !internet(at.files + 'pdf/frame.html'))
  for (let i = 5; i < 50; i++) await begin(name)
  assert.equal((await get(old)).status, 200)
  await begin(name)
  assert.equal((await get(old)).status, 404)
  assert.equal(internet(old), false)
})

test('our script comes first in any page and the browser knows its encoding', () => {
  const put = (input: string | Buffer<ArrayBuffer>) => {
    const { bytes, type } = pageBytes(typeof input === 'string' ? Buffer.from(input) : input, 'h/', 'n', true, false)
    const parts = bytes.toString().split('<script nonce="n" src="h/.jetto.js"></script>')
    assert.equal(parts.length, 2)
    return [parts.join('|'), type.endsWith('charset=utf-8')]
  }
  for (const [text, expected] of [
    ['<!DOCTYPE html>\n<p>a', '<!DOCTYPE html>|\n<p>a'],
    [' <!-- <!doctype x> --> <!doctype html><p>', ' <!-- <!doctype x> --> <!doctype html>|<p>'],
    ['<p>a', '|<p>a'], ['<!-- never ends', '|<!-- never ends'], ['<!doctype html', '|<!doctype html'],
    ['\ufeff<!doctype html>é', '<!doctype html>|é'], ['é', '|é'],
  ]) assert.deepEqual(put(text), [expected, true])
  const wide = Buffer.from('\ufeff<p>é', 'utf16le')
  assert.deepEqual(put(wide), ['|<p>é', true])
  assert.deepEqual(put(wide.swap16()), ['|<p>é', true])
  assert.equal(put(Buffer.from('café', 'latin1'))[1], false)
})

test('without scripts only the doctype stays of the page itself', () => {
  const still = (text: string) => pageBytes(Buffer.from(text), 'h/', 'n', false, false).bytes.toString().split('<script nonce="n"')[0]
  const old = '<!DOCTYPE HTML PUBLIC "-//W3C//DTD HTML 4.01 Transitional//EN">'
  assert.equal(still(old + '<table height=100%>'), old, 'an old page keeps its older rules')
  assert.equal(still('<!-- saved --> <!doctype html><p>'), '<!doctype html>')
  for (const text of ['<link rel=preconnect href=//a>', '<!doctype html', '<!-- never ends']) assert.equal(still(text), '', text)
  // The browser ends this comment and this doctype earlier than their last letter suggests.
  assert.equal(still('<!--><link rel=preconnect href=//a>--><!doctype html>'), '<!doctype html>')
  assert.equal(still('<!doctype html "><link rel=preconnect href=//a>">'), '<!doctype html ">')
})

test('sound and film come in parts, including the first request for a long film', async t => {
  const { write, get } = setup(t)
  write('a.mp3', '0123456789')
  write('evil.mp3', 'MZ\x90\0rest')
  write('none.mp4', '')
  write('a.exe', '0123456789')
  const ask = (name: string, range?: string) => get(at.files + 'play/T1/' + name, range)
  const all = await ask('a.mp3')
  assert.equal(all.status, 200)
  assert.equal(all.headers.get('Content-Type'), 'audio/mpeg')
  assert.equal(all.headers.get('Accept-Ranges'), 'bytes')
  assert.equal(await all.text(), '0123456789')
  const part = await ask('a.mp3?stamp', 'bytes=2-4')
  assert.equal(part.status, 206)
  assert.equal(part.headers.get('Content-Range'), 'bytes 2-4/10')
  assert.equal(await part.text(), '234')
  for (const name of ['evil.mp3', 'none.mp4', 'a.exe', '../a.mp3', 'gone.mp3', 'a%2f.mp3', '']) {
    assert.equal((await ask(name)).status, 404, name)
  }
  for (const range of ['bytes=20-', 'bytes=9-1', 'bytes=-3', 'bytes=0-1,4-5']) assert.equal((await ask('a.mp3', range)).status, 404)
  const long = (64 << 20) + 1
  truncateSync(write('long.mp4', '\0\0\0\x18ftyp'), long)
  for (const range of [undefined, 'bytes=0-9999999']) {
    const film = await ask('long.mp4', range)
    assert.equal(film.status, 206)
    assert.equal(film.headers.get('Content-Range'), 'bytes 0-4194303/' + long)
    assert.equal((await film.arrayBuffer()).byteLength, 4 << 20)
  }
  const stream = await ask('long.mp4', 'bytes=0-')
  assert.equal(stream.status, 206)
  assert.equal(stream.headers.get('Content-Length'), String(long))
  assert.equal(stream.headers.get('Content-Range'), 'bytes 0-67108864/' + long)
  const reader = stream.body!.getReader()
  try {
    const first = (await reader.read()).value!
    assert.equal(Buffer.from(first.subarray(4, 8)).toString(), 'ftyp')
    assert.ok(first.length <= 4 << 20)
    assert.ok((await reader.read()).value!.length <= 4 << 20)
  } finally { await reader.cancel() }
  assert.equal((await ask('long.mp4', 'bytes=67108864-')).headers.get('Content-Range'), 'bytes 67108864-67108864/' + long)
})

test('a PDF comes whole or says why', async t => {
  const { write, whole } = setup(t)
  write('a.PDF', '%PDF-1.7 rest')
  write('b.pdf', '<html>')
  write('c.pdf', '')
  write('d.txt', 'mine')
  truncateSync(write('e.pdf'), (150 << 20) + 1)
  assert.equal(Buffer.from(await whole('a.PDF')).toString(), '%PDF-1.7 rest')
  await assert.rejects(whole('b.pdf'), reason("This isn't a PDF, whatever its name says."))
  await assert.rejects(whole('c.pdf'), reason('This file is empty.'))
  await assert.rejects(whole('d.txt'), reason("Jetto can't show this kind of file."))
  await assert.rejects(whole('e.pdf'), reason('This file is too large to show here.'))
  for (const path of ['../a.PDF', 'gone.pdf']) await assert.rejects(whole(path), reason("This file isn't there anymore."))
})

test('only the PDF viewer and its parts come from the archive, under their own rules', async t => {
  const { root, get, serve } = setup(t)
  mkdirSync(join(root, 'ui/pdf/wasm'), { recursive: true })
  for (const [path, type] of [['frame.html', 'text/html'], ['frame.js', 'text/javascript'], ['wasm/openjpeg.wasm', 'application/wasm']]) {
    writeFileSync(join(root, 'ui/pdf', path), 'test')
    const url = at.files + 'pdf/' + path
    const asset = await get(url)
    assert.equal(await asset.text(), 'test')
    assert.equal(asset.headers.get('Content-Type'), type)
    assert.equal(asset.headers.get('Access-Control-Allow-Origin'), '*')
    assert.match(policy(asset), /connect-src doc:\/\/localhost\/pdf\/;/)
    assert.match(policy(asset), /sandbox allow-scripts$/)
    assert.doesNotMatch(policy(asset), /same-origin|https?:|jetto:|pic:|run:|unsafe-inline.*script-src/)
    assert.equal((await get(url.replace('doc:', 'run:'))).status, 404)
    assert.equal((await serve(new Request(url, { method: 'POST' }))).status, 404)
  }
  for (const path of ['pdf/%2e%2e%2fsee/page.js', 'pdf/..\\see/page.js', 'pdf/missing', 'other']) {
    assert.equal((await get(at.files + path)).status, 404)
  }
})

test('a visit needs a task, a relative path and two explicit choices, with scripts only where allowed', async t => {
  const { write, see_file, see_page, begin } = setup(t, false)
  write('page.html')
  for (const args of [null, true, {}, { task: 1, path: 'page.html' }, { task: 'T1', path: [] }]) {
    await assert.rejects(see_file(args), e => e === unavailable)
    await assert.rejects(see_page(args), e => e === unavailable)
  }
  for (const scripts of [undefined, 1, 'true', true]) {
    await assert.rejects(see_page({ task: 'T1', path: 'page.html', scripts, net: false }), e => e === unavailable)
  }
  await assert.rejects(see_page({ task: 'T1', path: 'page.html', scripts: false, net: 'true' }), e => e === unavailable)
  await assert.rejects(see_file({ task: '../', path: 'a.pdf' }), reason("This file isn't there anymore."))
  assert.ok((await begin('page.html')).startsWith(at.files))
})

test('the site checks real names and a checked handle, including for a range', async t => {
  const { top, write } = setup(t)
  write('index.html', 'home')
  write('a b/index.html', 'deep')
  write('a b/app.js', '0123456789')
  write('a b/page#2.htm', 'second')
  write('elsewhere/private.js')
  write('a b/.git/config')
  write('a b/.env')
  write('a b/secret.pem')
  const ask = (name: string, range: string | null = null) => site(top, 'a b', name, range)
  assert.equal((await site(top, '', '/', null)).bytes.toString(), 'home')
  assert.equal((await ask('/a%20b/')).bytes.toString(), 'deep')
  assert.equal((await ask('/a%20b/page%232.htm')).bytes.toString(), 'second')
  const part = await ask('a%20b/app.js', 'bytes=2-4')
  assert.equal(part.bytes.toString(), '234')
  assert.equal(part.headers.get('Content-Range'), 'bytes 2-4/10')
  symlinkSync(join(top, 'elsewhere'), join(top, 'a b/link'), 'junction')
  for (const name of ['/', '/index.html', '/a%20b/link/private.js', '../x', 'a b/.git/config', 'a b/.env', 'a b/secret.pem',
    'a b/%2e%2e/index.html', 'a b%2fapp.js', 'a b%5capp.js', 'a b/app.js:$DATA', 'C:/file', '%ff']) {
    assert.equal((await ask(name)).status, 404, name)
  }
  truncateSync(write('a b/large.wasm'), (64 << 20) + 1)
  for (const range of [null, 'bytes=-5', 'bytes=99999999999-', 'lines=1-2']) assert.equal((await ask('a b/large.wasm', range)).status, 413)
  const wasm = await ask('a b/large.wasm', 'bytes=0-')
  assert.ok(Buffer.isBuffer(wasm.bytes))
  assert.equal(wasm.bytes.length, 4 << 20)
})
