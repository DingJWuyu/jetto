// Only the id of an installed editor comes from the page. The program and arguments are chosen here.
import { stat } from 'node:fs/promises'
import { basename, isAbsolute, join } from 'node:path'
import type { Editor } from './editor-places.ts'
import { answer, start } from './process.ts'

type At = { line: number; column?: number }
type Command = { program: string; args: string[] }

export const chosen = (all: Editor[], id?: string | null) => all.find(e => e.id === id) ?? all[0]
export function place(line?: number, column?: number): At | undefined {
  if (line && line > 0) return column && column > 0 ? { line, column } : { line }
}

// An IDE can load and run a whole project even when it was given a single file.
function project(file: string) {
  const name = basename(file).toLowerCase(), kind = name.split('.').at(-1)!
  return kind.endsWith('proj') || ['sln', 'slnx', 'slnf', 'props', 'targets', 'iml', 'ipr', 'gradle', 'sbt'].includes(kind) ||
    ['pom.xml', 'build.gradle.kts', 'settings.gradle.kts', 'cargo.toml', 'cmakelists.txt'].includes(name)
}

function argsFor({ id, program, ide }: Editor, file: string, at?: At) {
  const after = at ? file + ':' + at.line + (at.column ? ':' + at.column : '') : file
  if (id === 'visualstudio') return ['/Edit', file]
  if (id === 'zed' || id === 'sublime') return [after]
  if (id === 'notepad++') return at ? ['-n' + at.line, ...at.column ? ['-c' + at.column] : [], file] : [file]
  if (ide) return at ? ['--line', String(at.line), ...at.column ? ['--column', String(at.column)] : [], file] : [file]
  if (/\.(cmd|exe)$/i.test(program) || (process.platform !== 'win32' && ['vscode', 'cursor', 'windsurf', 'insiders', 'vscodium'].includes(id))) {
    return at ? ['--goto', after] : ['--', file]
  }
  return [file]
}

export function command(editor: Editor, file: string, at?: At): Command | undefined {
  if (!isAbsolute(file) || (editor.ide && project(file))) return
  const { program } = editor, args = argsFor(editor, file, at)
  if (program.endsWith('.app')) return { program: '/usr/bin/open', args: ['-na', program, '--args', ...args] }
  return { program, args }
}

// The Windows launchers for VS Code and Toolbox are batch files. Only fixed variable names go in
// the command line. Expand their values once, inside quotes, with delayed expansion turned off.
function run({ program, args }: Command) {
  if (process.platform === 'win32' && /\.cmd$/i.test(program)) {
    const env = { ...process.env }
    const words = [program, ...args].map((word, index) => {
      if (/["\r\n]/.test(word)) throw new Error('Invalid file name')
      const key = 'JETTO_EDITOR_' + index
      env[key] = word
      return '"%' + key + '%"'
    })
    return start(join(process.env.SystemRoot!, 'System32', 'cmd.exe'), ['/d', '/v:off', '/s', '/c', '"' + words.join(' ') + '"'],
      { env, windowsVerbatimArguments: true, stdio: 'ignore' })
  }
  // On Windows `windowsHide` hides the first window of the editor itself, and Node ends what isn't detached together with Jetto.
  return start(program, args, { stdio: 'ignore', windowsHide: false, detached: true })
}

export function launch(command: Command, wait = false) {
  return new Promise<boolean>(done => {
    const child = run(command)
    child.once('error', () => done(false))
    if (wait) child.once('close', code => done(code === 0))
    else child.once('spawn', () => { child.unref(); done(true) })
  }).catch(() => false)
}

// Asking the system for the handler of a script could run it. Ask explicitly for plain text.
export async function asText(file: string) {
  if (process.platform === 'win32') {
    const root = process.env.SystemRoot
    return !!root && isAbsolute(root) && launch({ program: join(root, 'System32', 'notepad.exe'), args: [file] })
  }
  if (process.platform === 'darwin') return launch({ program: '/usr/bin/open', args: ['-t', file] }, true)
  // The first line names the program of the user. `gio` also starts it below, so both agree. It answers in the user's language, unless
  // it is asked for plain English.
  const said = await answer('gio', ['mime', 'text/plain'], { ...process.env, LC_ALL: 'C.UTF-8', LANGUAGE: '' })
  const app = /: (.+\.desktop)$/.exec(said.split('\n')[0])?.[1]
  if (!app || app.includes('/')) return false
  const { XDG_DATA_HOME, XDG_DATA_DIRS, HOME } = process.env
  const user = XDG_DATA_HOME || (HOME && join(HOME, '.local/share'))
  for (const dir of [user, ...(XDG_DATA_DIRS || '/usr/local/share:/usr/share').split(':')]) {
    const found = dir && isAbsolute(dir) && await entry(join(dir, 'applications'), app)
    if (found) return launch({ program: 'gio', args: ['launch', found, file] }, true)
  }
  return false
}

// A folder is part of the name of an entry: kde/tools/write.desktop is kde-tools-write.desktop.
async function entry(dir: string, name: string): Promise<string | undefined> {
  const info = await stat(dir).catch(() => undefined), file = join(dir, name)
  if (!info?.isDirectory()) return
  if ((await stat(file).catch(() => undefined))?.isFile()) return file
  for (let at = name.indexOf('-'); at > 0; at = name.indexOf('-', at + 1)) {
    const found = await entry(join(dir, name.slice(0, at)), name.slice(at + 1))
    if (found) return found
  }
}
