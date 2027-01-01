// node --test packaging/test-speech.mjs   Reads the scripts only. Nothing is built, installed or started.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { speechArgs, speechEnv } from './speech.mjs'
import { payload } from './windows-files.mjs'

const read = (file) => readFileSync(join(import.meta.dirname, '..', file), 'utf8').replaceAll('\r\n', '\n')
const programs = ['jetto', 'jetto-engine', 'jetto-dictation']
const tauri = [...programs.map(name => name + '.exe'), 'LICENSE.txt', 'third-party.txt']

test('setup, its uninstaller and the repair after a power cut know the same files, the window last', () => {
  const setup = read('packaging/setup.nsi'), mend = read('apps/desktop/src/update/mend.rs')
  const { names: each, header } = payload(tauri, false)
  assert.deepEqual([...header.matchAll(/StrCpy \$R0 "([^"]+)"/g)].map(m => m[1]), each)
  for (const step of ['CheckName', 'Keep', 'Swap', 'PutBack', 'Mend', 'un.RemoveFile']) assert(setup.includes('!insertmacro Each ' + step))
  const speech = /const SPEECH: &str = "([^"]+)"/.exec(mend)[1]
  const others = [.../const OTHERS: \[&str; \d+\] = \[(.*?)\];/s.exec(mend)[1].matchAll(/"([^"]+)"|SPEECH/g)].map((m) => m[1] ?? speech)
  assert.deepEqual(each, [...others, 'jetto.exe'])
  const unpack = /Function Unpack\n(.*?)FunctionEnd/s.exec(setup)[1].replace('!insertmacro UnpackFiles', header)
  for (const file of each.filter((f) => f !== 'uninstall.exe')) assert.ok(unpack.includes('File "${FILES}\\' + file + '"'), file)
  for (const name of programs) {
    assert.ok(each.includes(name + '.exe'), name)
    assert.ok(setup.includes(`!insertmacro InUse "${name}.exe"`), 'setup waits for ' + name)
  }
})

test('the Electron list includes every payload file, itself and the uninstaller, with the window last', () => {
  const extra = ['LICENSE', 'LICENSES.chromium.html', 'resources\\app.asar', 'resources\\dictionaries\\LICENSE', 'locales\\de.pak']
  const { header, names, inventory } = payload([...tauri, ...extra], true)
  assert.equal(inventory, ['Jetto files 1', ...names, ''].join('\r\n'))
  assert.equal(names.at(-1), 'jetto.exe')
  assert.deepEqual([...names].sort(), [...tauri, ...extra, 'jetto-files.txt', 'uninstall.exe'].sort())
  for (const file of [...extra, 'jetto-files.txt']) assert(header.includes('File "${FILES}\\' + file + '"'))
  const child = header.indexOf('${how} "resources\\dictionaries"')
  assert(child >= 0 && child < header.indexOf('${how} "resources"'))
  for (const missing of [...tauri, 'resources\\app.asar', 'LICENSE', 'LICENSES.chromium.html'])
    assert.throws(() => payload([...tauri, ...extra].filter(f => f !== missing), true), /Missing/)
  assert.throws(() => payload([...tauri, 'jetto-files.txt'], false), /reserved/)
})

test('every installer and its hashes have all three programs', () => {
  const list = (file, pattern) => pattern.exec(read(file))?.[1].match(/jetto[\w-]*/g)
  assert.deepEqual(list('packaging/build.mjs', /const PROGRAMS = \[(.*)\]/), ['jetto', 'jetto-engine', 'jetto-dictation'])
  assert.deepEqual(list('packaging/mac/bundle.mjs', /const programs = \[(.*)\]/), programs)
  assert.deepEqual(list('packaging/linux/bundle.sh', /\nprograms=\((.*)\)/), programs)
  assert.deepEqual(list('packaging/linux/package.py', /\nPROGRAMS = \((.*)\)/), programs)
  const release = read('.github/workflows/release.yml')
  for (const line of ['cp target/packaging/app/{jetto,jetto-engine,jetto-dictation}.exe keep/programs/',
    'programs/{jetto,jetto-engine,jetto-dictation}.exe > SHA256SUMS.txt']) assert.equal(release.split(line).length, 3, 'both builds: ' + line)
})

test('C++ gets the flag that leaves out the folder of its source, next to what was asked', () => {
  const win = speechEnv('win32', { CXXFLAGS: '/W3' }, 'C:\\Users\\someone')
  assert.deepEqual(win, { CFLAGS: '/d1trimfile:C:\\Users\\someone\\.cargo\\', CXXFLAGS: '/W3 /d1trimfile:C:\\Users\\someone\\.cargo\\', CMAKE_ARGS: '-DCMAKE_MSVC_RUNTIME_LIBRARY=MultiThreaded' })
  assert.equal(speechEnv('win32', { CARGO_HOME: 'D:/cargo' }, 'C:\\x').CFLAGS, '/d1trimfile:D:\\cargo\\')
  assert.equal(speechEnv('linux', {}, '/home/someone').CXXFLAGS, '-ffile-prefix-map=/home/someone/.cargo=cargo')
  assert.throws(() => speechEnv('win32', {}, 'C:\\Users\\some one'), /space/)
})

test('it is built with its recogniser and the lock file, for the right system', () => {
  assert.ok(speechArgs().includes('--locked') && speechArgs().includes('dictation/speech'))
  assert.deepEqual(speechArgs('x86_64-apple-darwin').slice(-2), ['--target', 'x86_64-apple-darwin'])
})
