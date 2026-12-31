// A window opened from the Dock or a menu often inherits a short PATH.
import { readdir, stat } from 'node:fs/promises'
import { basename, delimiter, isAbsolute, join } from 'node:path'
import { plain } from './files.ts'
import { answer, regExe } from './process.ts'

export type Editor = { id: string; name: string; program: string; ide: boolean }

const known = [
  ['vscode', 'VS Code', 'code', ['Microsoft VS Code/bin/code.cmd']],
  ['cursor', 'Cursor', 'cursor', ['cursor/resources/app/bin/cursor.cmd', 'cursor/resources/app/bin/code.cmd']],
  ['windsurf', 'Windsurf', 'windsurf', ['Windsurf/bin/windsurf.cmd']],
  ['insiders', 'VS Code Insiders', 'code-insiders', ['Microsoft VS Code Insiders/bin/code-insiders.cmd']],
  ['vscodium', 'VSCodium', 'codium', ['VSCodium/bin/codium.cmd']],
  ['zed', 'Zed', 'zed', ['Zed/bin/zed.exe']],
  ['sublime', 'Sublime Text', 'subl', ['Sublime Text/subl.exe', 'Sublime Text 3/subl.exe']],
  ['notepad++', 'Notepad++', 'notepad++', ['Notepad++/notepad++.exe']],
] as const

const jetBrains = [
  ['idea', 'IntelliJ IDEA'], ['webstorm', 'WebStorm'], ['pycharm', 'PyCharm'],
  ['phpstorm', 'PhpStorm'], ['rider', 'Rider'], ['goland', 'GoLand'], ['clion', 'CLion'],
  ['rubymine', 'RubyMine'], ['rustrover', 'RustRover'],
] as const

const apps: Record<string, string[]> = {
  vscode: ['Visual Studio Code.app/Contents/Resources/app/bin/code'],
  cursor: ['Cursor.app/Contents/Resources/app/bin/cursor', 'Cursor.app/Contents/Resources/app/bin/code'],
  windsurf: ['Windsurf.app/Contents/Resources/app/bin/windsurf'],
  insiders: ['Visual Studio Code - Insiders.app/Contents/Resources/app/bin/code-insiders', 'Visual Studio Code - Insiders.app/Contents/Resources/app/bin/code'],
  vscodium: ['VSCodium.app/Contents/Resources/app/bin/codium'],
  zed: ['Zed.app/Contents/MacOS/cli'],
  sublime: ['Sublime Text.app/Contents/SharedSupport/bin/subl'],
}

const flatpaks: Record<string, string[]> = {
  vscode: ['com.visualstudio.code'], vscodium: ['com.vscodium.codium'], zed: ['dev.zed.Zed'], sublime: ['com.sublimetext.three'],
  idea: ['com.jetbrains.IntelliJ-IDEA-Ultimate', 'com.jetbrains.IntelliJ-IDEA-Community'],
  pycharm: ['com.jetbrains.PyCharm-Professional', 'com.jetbrains.PyCharm-Community'],
}

// A relative folder would let the current project supply its own editor.
function absolute(folder: string | undefined): folder is string {
  return !!folder && isAbsolute(folder) && (process.platform !== 'win32' || /^(?:[a-z]:[\\/]|\\\\)/i.test(folder))
}

const below = (folders: string[], names: readonly string[]) => folders.flatMap(f => names.map(n => join(f, n)))

async function executable(paths: string[], windows = false) {
  for (const path of paths) {
    const info = await stat(path).catch(() => undefined)
    if (info?.isFile() && (windows || info.mode & 0o111)) return plain(path)
  }
}

// Compare version numbers as numbers, so 2025.10 comes before 2025.9.
function newest(a: string, b: string) {
  const x = a.match(/\d+/g) ?? [], y = b.match(/\d+/g) ?? []
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    const difference = Number(y[i]) - Number(x[i])
    if (difference) return difference
  }
  return y.length - x.length || b.localeCompare(a)
}

async function folders(places: string[]) {
  return (await Promise.all(places.map(async place => {
    const entries = await readdir(place, { withFileTypes: true }).catch(() => [])
    return entries.filter(e => e.isDirectory()).map(e => e.name).sort(newest).map(n => join(place, n))
  }))).flat()
}

const found = (editors: (Editor | undefined)[]) => editors.filter(e => e !== undefined)

export async function windowsEditors(env: NodeJS.ProcessEnv) {
  const local = [env.LOCALAPPDATA].filter(absolute)
  const shared = [...new Set([env.ProgramFiles, env.ProgramW6432, env['ProgramFiles(x86)']].filter(absolute))]
  const bases = [...below(local, ['Programs']), ...shared]
  const path = (env.PATH ?? '').split(';').map(p => p.replace(/^"|"$/g, '')).filter(absolute)
  const simple = await Promise.all(known.map(async ([id, name, cmd, usual]) => {
    const program = await executable([...below(path, [cmd + '.cmd', cmd + '.exe', cmd]), ...below(bases, usual)], true)
    if (program) return { id, name, program, ide: false }
  }))
  const years = await folders(below(shared, ['Microsoft Visual Studio']))
  const vs = await executable(below(await folders(years), ['Common7/IDE/devenv.exe']), true)
  const places = await folders([...bases, ...below(bases, ['JetBrains'])])
  const more = await Promise.all(jetBrains.map(async ([id, name]) => {
    const toolbox = below(local, [`JetBrains/Toolbox/scripts/${id}.cmd`])
    const program = await executable([...toolbox, ...below(places, [`bin/${id}64.exe`])], true)
    if (program) return { id, name, program, ide: true }
  }))
  return found([...simple, vs ? { id: 'visualstudio', name: 'Visual Studio', program: vs, ide: true } : undefined, ...more])
}

function appFor(app: string, name: string) {
  const base = basename(app)
  if (!base.endsWith('.app')) return false
  const title = base.slice(0, -4)
  // A helper can start with the same name as the editor.
  return (name === 'Rider' ? [name, 'JetBrains Rider'] : [name]).some(prefix => {
    if (!title.startsWith(prefix)) return false
    const rest = title.slice(prefix.length).trim()
    return ['', 'CE', 'Ultimate', 'Community Edition', 'Professional Edition'].includes(rest) || /^\d/.test(rest)
  })
}

export async function unixEditors(mac: boolean, env: NodeJS.ProcessEnv, root = '/') {
  const home = [env.HOME].filter(absolute)
  const usual = mac ? ['opt/homebrew/bin', 'usr/local/bin'] : ['usr/local/bin', 'usr/bin', 'snap/bin']
  const toolbox = (mac ? 'Library/Application Support' : '.local/share') + '/JetBrains/Toolbox/'
  const path = [...new Set([...(env.PATH ?? '').split(delimiter).filter(absolute), ...below([root], usual),
    ...below(home, ['.local/bin', toolbox + 'scripts'])])]
  const applications = below([root, ...home], ['Applications'])
  const exports = [...below(home, ['.local/share/flatpak/exports/bin']), join(root, 'var/lib/flatpak/exports/bin')]
  const simple = await Promise.all(known.map(async ([id, name, cmd]) => {
    const commands = below(path, [cmd])
    if (id === 'zed' && !mac) commands.push(...below(path, ['zeditor']))
    const program = await executable(mac ? [...below(applications, apps[id] ?? []), ...commands] :
      [...commands, ...below(exports, flatpaks[id] ?? [])])
    if (program) return { id, name, program, ide: false }
  }))
  const places = await folders(mac ? applications : [...below(home, [toolbox + 'apps']), join(root, 'opt')])
  const more = await Promise.all(jetBrains.map(async ([id, name]) => {
    const program = await executable(below(path, [id])) ?? (mac ? places.find(p => appFor(p, name)) :
      await executable([...below(places, ['bin/' + id, `bin/${id}.sh`]), ...below(exports, flatpaks[id] ?? ['com.jetbrains.' + name])]))
    if (program) return { id, name, program, ide: true }
  }))
  return found([...simple, ...more])
}

export async function installed() {
  if (process.platform !== 'win32') return unixEditors(process.platform === 'darwin', process.env)
  // A newly installed editor may already be in the registry but absent from this process's PATH.
  const saved = await Promise.all(['HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment', 'HKCU\\Environment']
    .map(key => answer(regExe(), ['query', key, '/v', 'Path'])))
  const paths = saved.map(s => /\sREG_(?:EXPAND_)?SZ\s+([^\r\n]+)/i.exec(s)?.[1] ?? '')
  const extra = paths.join(';').replace(/%([^%]+)%/g, (_, key) => process.env[key] ?? '')
  const PATH = [...new Set([process.env.PATH ?? '', extra].join(';').split(';'))].join(';')
  return windowsEditors({ ...process.env, PATH })
}
