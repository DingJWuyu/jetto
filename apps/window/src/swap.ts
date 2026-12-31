// The helper prepares a complete sibling. No file in the running copy changes until putInPlace.
import { createHash } from 'node:crypto'
import { chmodSync, closeSync, constants, copyFileSync, fstatSync, fsyncSync, lstatSync, mkdtempSync, openSync,
  readdirSync, readSync, renameSync, rmSync, unlinkSync, writeFileSync } from 'node:fs'
import { lstat, readdir, readFile, rm } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { completeFolder } from './copy.ts'
import { run } from './process.ts'
import type { Release } from './release.ts'
import { newer } from './version.ts'

export type Portable = { kind: 'folder' | 'appimage' | 'bundle'; target: string }
export type Staged = Portable & { scratch: string; next: string; was: string }
export class Refusal extends Error {}

export const archiveTop: readonly string[] = ['LICENSE.txt', 'THIRD_PARTY.md', 'add-to-menu', 'app', 'jetto', 'jetto.png', 'third-party.txt']
const name = (target: string) => '.' + basename(target) + '.jetto-new-'

export function program({ kind, target }: Portable | { kind: 'deb'; target: string }) {
  if (kind === 'folder') return join(target, 'jetto')
  if (kind === 'bundle') return join(target, 'Contents/MacOS/jetto')
  return target
}

// The installer runs before Electron's event loop. Check the copy that will actually be opened by tar or run.
export function checkFile(file: string, release: Release, copy?: (bytes: Buffer) => void) {
  const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const info = fstatSync(fd)
    if (!info.isFile() || info.nlink !== 1 || info.size !== release.size) throw new Refusal('changed')
    const hash = createHash('sha256'), bytes = Buffer.allocUnsafe(128 * 1024)
    for (;;) {
      const n = readSync(fd, bytes)
      if (!n) break
      const block = bytes.subarray(0, n)
      hash.update(block)
      copy?.(block)
    }
    if (hash.digest('hex') !== release.sha256) throw new Refusal('changed')
  } finally { closeSync(fd) }
}

function complete({ kind, next }: Staged) {
  if (kind === 'folder') return completeFolder(next)
  const at = (part: string) => lstatSync(join(next, part), { throwIfNoEntry: false })
  if (kind === 'appimage') return at('.')?.isFile()
  return at('.')?.isDirectory() && at('Contents')?.isDirectory() && at('Contents/MacOS')?.isDirectory() &&
    at('Contents/Info.plist')?.isFile() && at('Contents/MacOS/jetto')?.isFile()
}

export function checkMac(id: string, minimum: string, system: string) {
  if (id !== 'dev.jetto.desktop') throw new Refusal('incomplete')
  const three = (v: string) => (v + '.0.0').split('.').slice(0, 3).join('.')
  if (newer(three(minimum), three(system))) throw new Refusal('mac')
}

function checkBundle(app: string) {
  const field = (key: string) => run('/usr/bin/plutil', ['-extract', key, 'raw', '-o', '-', join(app, 'Contents/Info.plist')])
    .stdout?.trim() ?? ''
  checkMac(field('CFBundleIdentifier'), field('LSMinimumSystemVersion'), run('/usr/bin/sw_vers', ['-productVersion']).stdout?.trim() ?? '')
  // As in install.sh, remove quarantine only from this private copy and verify every nested signature.
  const flag = 'com.apple.quarantine'
  if (run('/usr/bin/find', [app, '-xattrname', flag, '-exec', '/usr/bin/xattr', '-d', flag, '{}', '+']).status !== 0)
    throw new Refusal('quarantine')
  if (run('/usr/bin/codesign', ['--verify', '--deep', '--strict', app]).status !== 0) throw new Refusal('signature')
}

// What stands under a name. Another folder or file with the same name has another identity.
function identity(path: string) {
  const entry = lstatSync(path, { bigint: true, throwIfNoEntry: false })
  return entry ? entry.dev + ' ' + entry.ino : ''
}

// The download lives in the data folder. An archive can have been unpacked around that folder.
// Check directory identities so that a difference in case on a Mac cannot hide the same directory.
function protectData(target: string, file: string) {
  const app = identity(target)
  for (let dir = dirname(file); ; dir = dirname(dir)) {
    if (identity(dir) === app) throw new Refusal('data')
    if (dir === dirname(dir)) return
  }
}

// Someone may have copied just the launcher and app into a folder of their own.
// Check the installed version's names. A newer archive may have added others.
function checkFolder(target: string, next?: string) {
  if (!completeFolder(target)) throw new Refusal('foreign')
  for (const name of readdirSync(target)) {
    if (archiveTop.includes(name)) continue
    // Dolphin can change the folder view while the update is unpacking. Copy it just before the exchange.
    const file = join(target, name)
    if (name !== '.directory' || !lstatSync(file).isFile()) throw new Refusal('foreign')
    if (next) copyFileSync(file, join(next, name), constants.COPYFILE_EXCL)
  }
}

export function prepare(copy: Portable, file: string, release: Release, unpacked = () => {}) {
  const { target, kind } = copy
  if (kind !== 'appimage') protectData(target, file)
  const was = identity(target)
  if (kind === 'folder') checkFolder(target)
  const scratch = mkdtempSync(join(dirname(target), name(target)))
  const next = join(scratch, kind === 'bundle' ? 'Jetto.app' : kind === 'folder' ? 'Jetto' : 'Jetto.AppImage')
  const stage = { ...copy, scratch, next, was }
  try {
    writeFileSync(join(scratch, 'owner'), String(process.pid), { flag: 'wx', mode: 0o600 })
    const image = kind === 'appimage', download = image ? next : join(scratch, 'archive')
    const source = lstatSync(file, { throwIfNoEntry: false })
    if (!source?.isFile() || source.nlink !== 1 || source.size !== release.size) throw new Refusal('changed')
    copyFileSync(file, download, constants.COPYFILE_EXCL)
    checkFile(download, release)
    if (image) {
      chmodSync(next, (lstatSync(target).mode & 0o777) | 0o100)
      const fd = openSync(next, 'r')
      try { fsyncSync(fd) } finally { closeSync(fd) }
    } else {
      const result = run('/usr/bin/tar', [kind === 'folder' ? '-xJf' : '-xzf', download, '-C', scratch])
      if (result.status !== 0) throw new Refusal('archive')
      unlinkSync(download)
    }
    if (!complete(stage)) throw new Refusal('incomplete')
    unpacked()
    if (kind === 'bundle') checkBundle(next)
    const said = run(program({ kind, target: next }), ['--version'], { timeout: 60_000, killSignal: 'SIGKILL' })
    if (said.status !== 0 || said.stdout?.trim() !== release.version) throw new Refusal('start')
    return stage
  } catch (error) {
    discard(stage)
    throw error
  }
}

// Perl reaches renameatx_np on macOS and renameat2 even on a Linux with an older C library.
export function exchange(a: string, b: string) {
  if (process.platform === 'darwin')
    return run('/usr/bin/perl', ['-e', 'exit(syscall(488, -2, $ARGV[0], -2, $ARGV[1], 2) != 0)', a, b]).status === 0
  if (process.platform !== 'linux' || process.arch !== 'x64') return false
  return run('/usr/bin/perl', ['-e', 'exit(syscall(316, -100, $ARGV[0], -100, $ARGV[1], 2) != 0)', a, b]).status === 0
}

export function putInPlace(stage: Staged, swap = exchange, move = renameSync) {
  const { kind, target, scratch, next, was } = stage
  if (!complete(stage)) throw new Refusal('incomplete')
  // The user can have moved Jetto away, or Jetto with another data folder can have put in a newer version meanwhile.
  if (identity(target) !== was) throw new Refusal('replaced')
  if (kind === 'folder') checkFolder(target, next)
  if (kind === 'appimage') return move(next, target)
  if (swap(next, target)) return
  const old = join(scratch, 'old')
  move(target, old)
  try { move(next, target) }
  catch (error) {
    move(old, target)
    throw error
  }
}

// Both names together mean the second rename and the restore failed, or the helper stopped between them.
function needsRecovery(names: string[]) {
  return names.includes('old') && (names.includes('Jetto') || names.includes('Jetto.app'))
}

export function discard({ scratch, target }: Staged) {
  try {
    if (needsRecovery(readdirSync(scratch))) return 'recovery'
    if (lstatSync(target, { throwIfNoEntry: false })) rmSync(scratch, { force: true, recursive: true })
  } catch { /* A later start can finish removing it. */ }
}

// Another data folder can have its own helper working on the same installation.
export async function tidyOld(target: string, now = Date.now()) {
  const parent = dirname(target), prefix = name(target)
  await lstat(target)
  for (const entry of await readdir(parent)) {
    if (!entry.startsWith(prefix) || !/^[A-Za-z0-9]{6}$/.test(entry.slice(prefix.length))) continue
    const scratch = join(parent, entry)
    try {
      const info = await lstat(scratch)
      if (!info.isDirectory() || info.uid !== process.geteuid!() || now - info.mtimeMs <= 600_000) continue
      const file = join(scratch, 'owner'), marker = await lstat(file)
      if (!marker.isFile() || marker.uid !== info.uid || marker.nlink !== 1 || marker.size > 10) continue
      const owner = Number(await readFile(file, 'utf8'))
      if (!Number.isSafeInteger(owner) || owner <= 0) continue
      try { process.kill(owner, 0); continue } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ESRCH') continue
      }
      if (needsRecovery(await readdir(scratch))) continue
      await rm(scratch, { recursive: true, force: true })
    } catch { /* Someone else may already have removed it. */ }
  }
}
