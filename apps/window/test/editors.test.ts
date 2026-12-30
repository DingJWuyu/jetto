import assert from 'node:assert/strict'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { installed, unixEditors, windowsEditors, type Editor } from '../src/editor-places.ts'
import { asText, chosen, command, launch, place } from '../src/editors.ts'

const windows = process.platform === 'win32'
const ids = (all: Editor[]) => all.map(e => e.id)
function fixture(t: TestContext) {
  const top = mkdtempSync(join(realpathSync.native(tmpdir()), 'jetto-editors-'))
  t.after(() => rmSync(top, { recursive: true, force: true }))
  const put = (path: string, text = '') => {
    const file = join(top, path)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, text)
    chmodSync(file, 0o755)
    return file
  }
  const win = (PATH = '') => windowsEditors({ PATH, LOCALAPPDATA: join(top, 'local'), ProgramFiles: join(top, 'programs') })
  const unix = (mac: boolean, PATH = '') => unixEditors(mac, { PATH, HOME: join(top, 'home') }, join(top, 'root'))
  return { top, put, win, unix }
}

test('Windows editors are found without PATH', async t => {
  const { put, win } = fixture(t)
  assert.deepEqual(await win(), [])
  put('local/Programs/cursor/resources/app/bin/cursor.cmd')
  put('programs/Microsoft VS Code/bin/code.cmd')
  put('programs/Notepad++/notepad++.exe')
  put('programs/Sublime Text/subl.exe')
  put('local/Programs/Zed/bin/zed.exe')
  put('programs/Microsoft Visual Studio/2019/Community/Common7/IDE/devenv.exe')
  const vs = put('programs/Microsoft Visual Studio/2022/Professional/Common7/IDE/devenv.exe')
  put('programs/JetBrains/WebStorm 2025.9/bin/webstorm64.exe')
  const storm = put('programs/JetBrains/WebStorm 2025.10/bin/webstorm64.exe')
  put('local/JetBrains/Toolbox/scripts/rider.cmd')
  const all = await win()
  assert.deepEqual(ids(all), ['vscode', 'cursor', 'zed', 'sublime', 'notepad++', 'visualstudio', 'webstorm', 'rider'])
  assert.equal(chosen(all, 'visualstudio').program, vs)
  assert.equal(chosen(all, 'webstorm').program, storm)
  assert.equal(chosen(all, 'zed').id, 'zed')
  assert.equal(chosen(all, 'emacs').id, 'vscode')
  assert.equal(chosen(all, null).id, 'vscode')
})

test('a relative folder in PATH never counts', async t => {
  const { put, win } = fixture(t)
  const code = put('bin/code.cmd')
  assert.equal((await win('.;bin;' + dirname(code)))[0].program, code)
  assert.deepEqual(await win('.;bin'), [])
})

test('a project never opens in a program that runs it', t => {
  const { top } = fixture(t)
  const vs = { id: 'visualstudio', name: 'VS', program: 'devenv.exe', ide: true }
  const code = { id: 'vscode', name: 'VS Code', program: 'code.cmd', ide: false }
  for (const path of ['x.sln', 'x.CSPROJ', 'pom.xml', 'build.gradle', 'Directory.Build.props', 'Cargo.toml', 'CMakeLists.txt',
    'settings.gradle.kts', 'x.slnf', 'x.slnx', 'a.targets', 'a.iml', 'a.ipr', 'a.sbt']) {
    const file = join(top, path)
    assert.equal(command(vs, file), undefined)
    assert.ok(command(code, file))
  }
  const file = join(top, 'x.cs')
  assert.deepEqual(command(vs, file)?.args, ['/Edit', file])
  assert.equal(command(code, 'x.ts'), undefined)
})

test('each editor opens at the line its own way', t => {
  const file = join(fixture(t).top, 'a/src/x.ts')
  const args = (id: string, program: string, ide = false) => (line?: number, column?: number) =>
    command({ id, program, name: id, ide }, file, place(line, column))?.args
  for (const code of [args('vscode', 'code.cmd'), args('cursor', 'cursor.exe')]) {
    assert.deepEqual(code(), ['--', file])
    assert.deepEqual(code(12), ['--goto', file + ':12'])
    assert.deepEqual(code(12, 3), ['--goto', file + ':12:3'])
  }
  const storm = args('webstorm', 'webstorm64.exe', true)
  assert.deepEqual(storm(), [file])
  assert.deepEqual(storm(12), ['--line', '12', file])
  assert.deepEqual(storm(12, 3), ['--line', '12', '--column', '3', file])
  for (const id of ['zed', 'sublime']) {
    const ed = args(id, id + '.exe')
    assert.deepEqual(ed(), [file])
    assert.deepEqual(ed(12), [file + ':12'])
    assert.deepEqual(ed(12, 3), [file + ':12:3'])
  }
  const npp = args('notepad++', 'notepad++.exe')
  assert.deepEqual(npp(), [file])
  assert.deepEqual(npp(12, 3), ['-n12', '-c3', file])
  assert.deepEqual(args('visualstudio', 'devenv.exe', true)(12, 3), ['/Edit', file])
  assert.deepEqual(args(windows ? 'vscode' : 'unknown', 'code')(12, 3), [file])
})

test('a line starts at one', () => {
  assert.equal(place(undefined, 3), undefined)
  assert.equal(place(0, 3), undefined)
  assert.deepEqual(place(7, 0), { line: 7 })
})

test('the apps of a Mac are found without PATH', { skip: windows }, async t => {
  const { top, put, unix } = fixture(t)
  assert.deepEqual(await unix(true), [])
  const code = put('root/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code')
  put('home/Applications/Cursor.app/Contents/Resources/app/bin/cursor')
  put('root/Applications/Zed.app/Contents/MacOS/cli')
  put('root/Applications/PyCharm CE.app/Contents/MacOS/pycharm')
  put('home/Applications/WebStorm 2025.9.app/Contents/MacOS/webstorm')
  put('home/Applications/WebStorm 2025.10.app/Contents/MacOS/webstorm')
  put('root/Applications/Rider Helper.app/Contents/MacOS/x')
  chmodSync(put('root/usr/local/bin/subl'), 0o600)
  const all = await unix(true)
  assert.deepEqual(ids(all), ['vscode', 'cursor', 'zed', 'webstorm', 'pycharm'])
  assert.equal(all[0].program, code)
  const storm = all[3], file = join(top, 'x.ts')
  assert.ok(storm.program.endsWith('WebStorm 2025.10.app'))
  assert.deepEqual(command(storm, file, place(12, 3)), { program: '/usr/bin/open', args: ['-na', storm.program, '--args', '--line', '12', '--column', '3', file] })
  assert.equal(command(storm, join(top, 'pom.xml')), undefined)
})

test('the places of Linux are found without PATH', { skip: windows }, async t => {
  const { put, unix } = fixture(t)
  assert.deepEqual(await unix(false), [])
  put('root/snap/bin/code')
  put('root/var/lib/flatpak/exports/bin/com.vscodium.codium')
  put('home/.local/bin/zeditor')
  put('home/.local/share/JetBrains/Toolbox/scripts/idea')
  put('root/opt/WebStorm-251.9/bin/webstorm.sh')
  const storm = put('root/opt/WebStorm-251.10/bin/webstorm.sh')
  const all = await unix(false)
  assert.deepEqual(ids(all), ['vscode', 'vscodium', 'zed', 'idea', 'webstorm'])
  assert.equal(all[4].program, storm)
  const own = put('own/code')
  assert.equal((await unix(false, dirname(own)))[0].program, own)
})

test('the pretend editor gets the file as one argument', async t => {
  const { put, win, unix } = fixture(t)
  const program = windows
    ? put('bin & tools/code.cmd', '@echo off\r\nset "received1=%~1"\r\nset "received2=%~2"\r\nset received > "%~f0.said"\r\n')
    : put('root/snap/bin/code', '#!/bin/sh\nprintf \'%s\\n\' "$@" > "$0.said"\n')
  const file = put("a $(b) 'c & %TEMP% !.ts")
  const [editor] = windows ? await win(dirname(program)) : await unix(false)
  assert.equal(editor.program, program)
  assert.ok(await launch(command(editor, file, place(12, 3))!, true))
  const said = readFileSync(program + '.said', 'utf8').replaceAll('\r', '')
  assert.equal(said, windows ? `received1=--goto\nreceived2=${file}:12:3\n` : `--goto\n${file}:12:3\n`)
})

test('Linux opens text in the program the user chose, also when its entry lies in folders', { skip: process.platform !== 'linux' }, async t => {
  const { top, put } = fixture(t), before = { ...process.env }
  t.after(() => { process.env = before })
  Object.assign(process.env, { HOME: top, XDG_DATA_HOME: join(top, 'data'), XDG_DATA_DIRS: join(top, 'none'), XDG_CONFIG_HOME: join(top, 'config'), LANG: 'zh_CN.UTF-8', LC_ALL: 'zh_CN.UTF-8', LANGUAGE: 'zh_CN' })
  const editor = put('writer', '#!/bin/sh\nprintf \'%s\' "$2" > "$0.$1.said"\n'), file = put('garden.code-workspace', '{}')
  assert.ok(!await asText(file), 'no program for text')
  const program = (path: string, id: string, more = '') =>
    put('data/applications/' + path, `[Desktop Entry]\nType=Application\nName=${id}\nExec=${editor} "${id}" %f\n${more}`)
  // This one says that it takes text. The user chose another.
  program('ide.desktop', 'ide', 'MimeType=text/plain;\n')
  for (const path of ['write.desktop', 'Team write.desktop', 'vendor/new-write.desktop', 'kde-tools/write.desktop', 'local/vendor/write.desktop']) {
    const id = path.replaceAll('/', '-')
    program(path, id)
    put('config/mimeapps.list', '[Default Applications]\ntext/plain=' + id + '\n')
    assert.ok(await asText(file), id)
    const said = editor + '.' + id + '.said'
    // The shell makes the file before it writes.
    const heard = () => existsSync(said) ? readFileSync(said, 'utf8') : ''
    for (let i = 0; i < 100 && !heard(); i++) await wait(20)
    assert.equal(heard(), file)
  }
  assert.ok(!existsSync(editor + '.ide.said'))
})

test('what this computer has can run', async t => {
  const all = await installed()
  t.diagnostic('Editors here: ' + ids(all).join(', '))
  for (const editor of all) assert.ok(existsSync(editor.program), editor.id)
})
