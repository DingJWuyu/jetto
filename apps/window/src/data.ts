// Keep this in step with crates/engine/src/place.rs. No profile, log, lock or address before these checks.
import { closeSync, constants, fchmodSync, fstatSync, lstatSync, mkdirSync, openSync, readdirSync, realpathSync, type Stats } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'

// Only startup messages written for the user may reach a system dialog.
export class StartupError extends Error {}
export const noAccess = "Jetto can't open its data folder. Check your permissions and try again."
const privateFolder = "Jetto can't open a private data folder. "
function denied(): never { throw new StartupError(privateFolder + 'Choose a private Jetto folder without shared files or links.') }

const uid = () => process.geteuid!()
const entry = (path: string | Buffer) => lstatSync(path, { throwIfNoEntry: false })
function create(path: string) {
  try { mkdirSync(path, { mode: 0o700 }) }
  catch (e) { if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e }
}

// A relocated home is fine. Use the real parents from now on, including the ones behind /tmp on a Mac.
function realParent(path: string): string {
  try { return realpathSync.native(path) }
  catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT' || path === dirname(path)) throw e
    return join(realParent(dirname(path)), basename(path))
  }
}

function checkParents(parent: string, given: boolean) {
  const ancestors = [parent]
  for (let p = parent; dirname(p) !== p; p = dirname(p)) ancestors.unshift(dirname(p))
  for (const path of ancestors) {
    if (given && !entry(path)) create(path)
    const info = lstatSync(path), home = !given && path === parent
    if (!info.isDirectory() || (info.uid !== uid() && (home || info.uid !== 0))) denied()
    // A sticky folder like /tmp protects the next entry, except when that folder itself is our home.
    if ((info.mode & 0o022) && (home || !(info.mode & 0o1000))) denied()
  }
}

const files = ['engine.lock', 'engine.log', 'engine.address', 'window.lock', 'window.name', 'window.json',
  'windows.json', 'format.json', 'format-copy.json', 'started.json', 'list.jsonl', 'closed.once', 'outside.txt']
const folders = ['chats', 'files', 'copies', 'webview', 'browser', 'update']
if (process.platform === 'linux') {
  files.push('accounts.json', 'allowed.json')
  folders.push('accounts', 'aside', 'auto')
}

function kind(name: string, info: Stats) {
  if (name === 'engine.sock') return info.isSocket() && info.nlink === 1
  if (info.isDirectory()) return !files.includes(name)
  return !folders.includes(name) && info.isFile() && info.nlink === 1
}

function checkEntries(data: string, migrate: boolean, tries = 3): void {
  const names = new Set<string>()
  const prefix = Buffer.from(data + '/')
  for (const bytes of readdirSync(data, { encoding: 'buffer' })) {
    // Decoding first can turn a non-UTF-8 name into the name of a different file.
    const info = entry(Buffer.concat([prefix, bytes]))
    // The engine may have just renamed a temporary file.
    if (!info && !migrate) continue
    const name = bytes.toString()
    if (!info || info.uid !== uid() || !kind(name, info) || (migrate && (info.mode & 0o022))) denied()
    names.add(name)
  }
  // Where case or accents fold together, a lookup can succeed for a different name.
  for (const slot of [...files, ...folders, 'engine.sock']) {
    if (names.has(slot) || !entry(join(data, slot))) continue
    // The running engine may have renamed a file into place since the listing.
    // Check the spelling and the new entry itself, just as on the first pass.
    if (tries > 1) return checkEntries(data, migrate, tries - 1)
    denied()
  }
  if (migrate && !(names.has('list.jsonl') && names.has('chats'))) {
    for (const name of names) if (name !== 'engine.log' && name !== 'engine.lock') denied()
  }
}

function privateData(given: string | undefined, home: string | undefined) {
  if (!given && (!home || !isAbsolute(home))) throw new StartupError(privateFolder + 'Set HOME or JETTO_DATA.')
  const path = given || home + '/.jetto'
  const refused = () => new StartupError(privateFolder + 'Choose a folder with a single-line UTF-8 path and no .. components.')
  if (/[\r\n\0\uFFFD]/.test(path) || path.split('/').includes('..')) throw refused()
  const absolute = resolve(path), parent = realParent(dirname(absolute)), data = join(parent, basename(absolute))
  // A link can lead to a name that isn't UTF-8. Decoded, it would be the name of another folder.
  if (parent.includes('\uFFFD')) throw refused()
  // sockaddr_un reserves a byte for the terminator. The first line of engine.address must fit before anything is made.
  if (data === '/' || /[\r\n]/.test(data) || Buffer.byteLength(join(data, 'engine.sock')) >= (process.platform === 'darwin' ? 104 : 108)) {
    throw new StartupError(privateFolder + 'Choose a shorter folder name on one line.')
  }
  checkParents(parent, !!given)
  create(data)
  const leaf = Buffer.from(basename(data))
  if (!readdirSync(parent, { encoding: 'buffer' }).some(name => name.equals(leaf))) denied()
  const fd = openSync(data, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW)
  try {
    const info = fstatSync(fd)
    if (info.uid !== uid() || (info.mode & 0o022)) denied()
    if ((info.mode & 0o700) !== 0o700) throw new StartupError(privateFolder + 'Give your account permission to read and write in it.')
    const migrate = !!(info.mode & 0o077)
    if (migrate && (given || (info.mode & 0o7000))) denied()
    checkEntries(data, migrate)
    if (migrate) fchmodSync(fd, 0o700)
  } finally { closeSync(fd) }
  return data
}

// Setup keeps its lock and recovery program here even when a profile has its own JETTO_DATA.
export const windowsData = (env: NodeJS.ProcessEnv) => resolve(env.LOCALAPPDATA || tmpdir(), 'Jetto')

export function dataFolder(env: NodeJS.ProcessEnv) {
  if (process.platform !== 'win32') return privateData(env.JETTO_DATA, env.HOME)
  const data = env.JETTO_DATA ? resolve(env.JETTO_DATA) : windowsData(env)
  mkdirSync(data, { recursive: true })
  return data
}

export function profile(data: string) {
  const webview = join(data, 'webview'), chromium = join(webview, 'chromium')
  const blocked = "Jetto can't open its window profile. Give your account permission to read and write in the profile folder."
  for (const path of [webview, chromium]) {
    let info: Stats
    try { create(path); info = lstatSync(path) }
    catch { throw new StartupError(blocked) }
    if (!info.isDirectory()) throw new StartupError("Jetto can't open its window profile. A file or link is in the way.")
    if (process.platform !== 'win32' && (info.uid !== uid() || (info.mode & 0o700) !== 0o700)) throw new StartupError(blocked)
  }
  // Chromium uses a link for its lock. On a Mac it can open the profile even with a regular file there.
  if (process.platform !== 'win32') {
    const lock = entry(join(chromium, 'SingletonLock'))
    if (lock && !lock.isSymbolicLink()) {
      throw new StartupError("Jetto can't open its window profile. The lock file name SingletonLock is already taken.")
    }
  }
  return chromium
}

// A copied address must not send the secret to another profile.
export function localSocket(data: string, name: string) {
  if (process.platform === 'win32') return /^\\\\\.\\pipe\\jetto-[a-f0-9]{32}$/.test(name)
  if (name !== join(data, 'engine.sock')) return false
  const info = entry(name)
  return !!info && info.uid === uid() && kind('engine.sock', info)
}
