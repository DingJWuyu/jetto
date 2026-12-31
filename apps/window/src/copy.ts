// What an installer put here, and which part an update may replace.
import { accessSync, constants, lstatSync, readFileSync, statSync } from 'node:fs'
import { basename, dirname, extname, isAbsolute, join } from 'node:path'
import { appImage } from './linux-startup.ts'

export type Copy =
  | { kind: 'none' | 'package' }
  | { kind: 'windows' | 'bundle' | 'appimage' | 'folder'; target: string }
  | { kind: 'deb'; target: string; tools?: { pkexec: string; apt: string } }

function file(path: string) {
  try { return statSync(path).isFile() } catch { return false }
}
function writable(path: string) {
  try { accessSync(path, constants.W_OK); return true } catch { return false }
}

// The link in /usr/bin or an engine on the list does not establish ownership of the window.
export function owned(exe: string, info = '/var/lib/dpkg/info') {
  return isAbsolute(exe) && ['jetto.list', 'jetto:amd64.list'].some(name => {
    try { return readFileSync(join(info, name), 'utf8').split(/\r?\n/).includes(exe) }
    catch { return false }
  })
}

function runs(path: string) {
  try {
    const entry = statSync(path)
    return entry.isFile() && !!(entry.mode & 0o111)
  } catch { return false }
}
export function tools(available = runs) {
  const find = (program: string) => ['/usr/bin/', '/bin/'].map(dir => dir + program).find(available)
  const pkexec = find('pkexec'), apt = find('apt-get')
  if (pkexec && apt) return { pkexec, apt }
}

// Check the actual archive on disk, not Electron's virtual directory inside it.
export function onlyRootWrites(file: string) {
  if (!isAbsolute(file)) return false
  const previous = process.noAsar
  try {
    process.noAsar = true
    for (let path = file; ; path = dirname(path)) {
      const info = lstatSync(path)
      if (info.uid !== 0 || info.mode & 0o022 || (path === file ? !info.isFile() : !info.isDirectory())) return false
      if (path === dirname(path)) return true
    }
  } catch { return false }
  finally { process.noAsar = previous }
}

// The launcher and app alone can be in a folder of the user's own. Check the same marks on both sides of an update.
const marks = ['jetto', 'app/jetto', 'app/jetto-engine', 'app/resources/app.asar', 'LICENSE.txt', 'third-party.txt']
export function completeFolder(folder: string) {
  const previous = process.noAsar
  try {
    process.noAsar = true
    const at = (part: string) => lstatSync(join(folder, part))
    return at('.').isDirectory() && at('app').isDirectory() && at('app/resources').isDirectory() &&
      marks.every(mark => at(mark).isFile())
  } catch { return false }
  finally { process.noAsar = previous }
}

export function detect(exe = process.execPath, system = process.platform, env = process.env, canWrite = writable): Copy {
  const bin = dirname(exe), outer = dirname(bin)
  const can = (path: string) => canWrite(path) && canWrite(dirname(path))
  if (system === 'win32') return file(join(bin, 'uninstall.exe')) ? { kind: 'windows', target: bin } : { kind: 'none' }
  if (system === 'darwin') {
    const bundle = dirname(outer)
    if (basename(bin) !== 'MacOS' || basename(outer) !== 'Contents' || extname(bundle) !== '.app' ||
        !file(join(outer, 'Info.plist'))) return { kind: 'none' }
    return can(bundle) ? { kind: 'bundle', target: bundle } : { kind: 'package' }
  }
  if (system !== 'linux') return { kind: 'none' }
  const image = appImage(exe, env)
  if (image) return can(image) ? { kind: 'appimage', target: image } : { kind: 'package' }
  if (basename(exe) !== 'jetto' || !file(join(bin, 'jetto-engine'))) return { kind: 'none' }
  if (/^\/(usr|opt)\//.test(exe)) {
    if (!owned(exe)) return { kind: 'package' }
    const safe = onlyRootWrites(exe) && onlyRootWrites(join(bin, 'resources/app.asar'))
    return { kind: 'deb', target: exe, tools: safe ? tools() : undefined }
  }
  // The archive's outer script stays at the address recorded by the desktop and starts app/jetto.
  if (basename(bin) !== 'app' || !completeFolder(outer)) return { kind: 'none' }
  return can(outer) ? { kind: 'folder', target: outer } : { kind: 'package' }
}
