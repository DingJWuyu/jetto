import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { opening } from '../src/opening.ts'

function copy(t: TestContext) {
  const root = mkdtempSync(join(realpathSync.native(tmpdir()), 'jetto-open-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const top = join(root, 'task')
  const put = (path: string, bytes: string | Buffer = 'text') => {
    const file = join(top, path)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, bytes)
    return file
  }
  return { root, top, put, how: (path: string) => opening(top, path) }
}

test('a web page opens in the browser and nothing that runs', async t => {
  const { put, how } = copy(t)
  const names = ['a.html', 'B.HTM', 'c.docx', 'd.csv', 'e.hta', 'f.js', 'g.bat', 'h.html.lnk', 'i.docm',
    'j.mhtml', 'k.svg', '.vscode/l.html', 'm.ps1', 'n.xlsm']
  const opens = []
  for (const name of names) {
    put(name, '<p>Hi')
    if ((await how(name))?.own) opens.push(name)
  }
  assert.deepEqual(opens, ['a.html', 'B.HTM', 'c.docx', 'd.csv'])
  put('zero.html', 'MZ\0\0')
  assert.equal((await how('zero.html'))?.own, false)
  assert.equal(await how('../a.html'), undefined)
})

test('a letter opens in its own program, ordinary text can go to a code editor', async t => {
  const { put, how } = copy(t)
  for (const name of ['Letter.docx', 'Budget.XLSX', 'a.b/start.png', 'x.pdf']) {
    put(name)
    const result = await how(name)
    assert.equal(result?.own, true, name)
    assert.equal(result.editor, false, name)
  }
  for (const name of ['main.rs', 'notes.md', 'Makefile', 'data.csv']) {
    put(name)
    assert.equal((await how(name))?.editor, true, name)
  }
})

test('sound and film play and nothing else starts', async t => {
  const { put, how } = copy(t)
  const film = '\0\0\0\x18ftypmp42'
  for (const name of ['a.mp4', 'B.MP3', 'c.wav', 'd.webm', 'tool.exe.mp3']) {
    const path = put(name, film)
    assert.deepEqual(await how(name), { path, kind: 'plain', own: true, editor: false })
  }
  for (const name of ['song.mp3.exe', 'song.mp3.lnk', 'song.mp4.scr', 'song.wav.com', 'a.wmv', 'a.zip', 'a.7z', 'a.iso', 'a.msi', 'a.jar']) {
    put(name, film)
    const result = await how(name)
    assert.equal(result?.kind, 'folder', name)
    assert.equal(result.own, false, name)
  }
  for (const head of ['4d5a900003', '7f454c4600', '23212f62696e2f73680a00', 'cffaedfe00', 'feedface00', 'feedfacf00', 'cefaedfe00', 'cafebabe00']) {
    put('evil.mp3', Buffer.from(head, 'hex'))
    assert.equal((await how('evil.mp3'))?.kind, 'folder', head)
  }
  for (const name of ['list.mp4', 'list.m3u', 'a.svg']) {
    put(name, name.endsWith('svg') ? '<svg/>' : '#EXTM3U\nhttp://x.example/')
    const result = await how(name)
    assert.equal(result?.kind, 'notepad', name)
    assert.equal(result.own, false, name)
  }
})

test('editor settings go to the plain text editor even under another name', async t => {
  const { top, put, how } = copy(t)
  for (const name of ['open-me.code-workspace', '.vscode/tasks.json', '.devcontainer/tasks.json', '.idea/tasks.json',
    '.VSCode/tasks.json', 'x.sublime-project', '.devcontainer.json', 'x.code-profile', 'x.sublime-workspace', '.vs/page.html']) {
    put(name, '{"tasks":[]}')
    const result = await how(name)
    assert.equal(result?.kind, 'notepad', name)
    assert.equal(result.editor, false, name)
    assert.equal(result.own, false, name)
  }
  symlinkSync(join(top, '.vscode'), join(top, 'alias'), process.platform === 'win32' ? 'junction' : 'dir')
  assert.equal((await how('alias/tasks.json'))?.editor, false)
  const path = put('data.json', '{"tasks":[]}')
  assert.deepEqual(await how('data.json'), { path, kind: 'plain', editor: true, own: true })
})

test('only plain kinds open with their own program', async t => {
  const { root, top, put, how } = copy(t)
  for (const [name, bytes, kind] of [
    ['README.md', '# Hi', 'plain'], ['report.docx', 'PK\x03\x04\0zip', 'plain'],
    ['src/app.ts', 'export {}', 'notepad'], ['run.bat', '@echo off\r\n', 'notepad'],
    ['macro.docm', 'PK\x03\x04\0zip', 'folder'], ['tool.exe', 'MZ\x90\0\x03', 'folder'],
    ['song.mp3.lnk', 'L\0\0', 'folder'], ['home.lnk', 'L\0\0', 'folder'],
    ['site.url', '[InternetShortcut]\r\nURL=file:///C:/x.bat', 'folder'],
  ]) {
    put(name, bytes)
    assert.equal((await how(name))?.kind, kind, name)
  }
  put('utf16.ts', Buffer.from([0xff, 0xfe, 90, 0]))
  assert.equal((await how('utf16.ts'))?.kind, 'notepad')
  const outside = put('../outside/secret.txt')
  symlinkSync(join(root, 'outside'), join(top, 'out'), process.platform === 'win32' ? 'junction' : 'dir')
  try { symlinkSync(outside, join(top, 'link.txt'), 'file') }
  catch (error) { if (process.platform !== 'win32' || (error as NodeJS.ErrnoException).code !== 'EPERM') throw error }
  put('.git/config')
  for (const name of ['README.md:evil.exe', 'a.txt:evil.exe', 'src', '../x.txt', 'gone.txt', 'link.txt', 'out/secret.txt', 'out',
    '.git/config', '.git./config', '.git /config', 'GIT~1/config', '.GIT./config', '.GIT/config']) {
    assert.equal(await how(name), undefined, name)
  }
  assert.equal((await how('README.md'))?.path, join(top, 'README.md'))
})
