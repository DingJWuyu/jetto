import { closeSync, constants, openSync, readdirSync, readFileSync, readlinkSync, realpathSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { noAccess, StartupError } from './data.ts'
import { lockOnLinux } from './process.ts'

// Darwin's O_EXLOCK and libuv's UV_FS_O_EXLOCK (no sharing on Windows).
const exclusive = process.platform === 'darwin' ? 0x20 | constants.O_NONBLOCK : 0x10000000

export class WindowInUse extends StartupError {}

// The helper of an update holds this one in its own folder.
export const working = 'working.lock'

// Chromium keeps two Electron windows out of one profile. Windows setup also checks window.lock.
export function windowLock(data: string, name = 'window.lock') {
  let fd: number
  try {
    fd = openSync(join(data, name), constants.O_CREAT | constants.O_RDWR |
      (process.platform === 'linux' ? constants.O_NOFOLLOW : exclusive), 0o600)
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code
    if (code === 'EBUSY' || code === 'EAGAIN' || code === 'EWOULDBLOCK') throw new WindowInUse(noAccess)
    throw e
  }
  if (process.platform === 'linux') {
    const result = lockOnLinux(fd)
    if (result.status !== 0) {
      closeSync(fd)
      if (result.error && 'code' in result.error && result.error.code === 'ENOENT') throw new StartupError('Jetto needs the flock command. Install util-linux and try again.')
      if (result.status === 1) throw new WindowInUse('Another program is using this Jetto data folder. Close it and try again.')
      throw new StartupError("Jetto can't lock its data folder. Check your permissions and try again.")
    }
  }
  return fd
}

// A start takes Chromium's lock and then window.lock. Two starts in the same moment could each get one of them, and both ended.
// So they take turns. After ten seconds a start goes on without its turn.
export function turn(folder: string): () => void {
  const pause = new Int32Array(new SharedArrayBuffer(4))
  for (const end = performance.now() + 10_000; performance.now() < end; Atomics.wait(pause, 0, 0, 25)) {
    try {
      const fd = windowLock(folder, 'start.lock')
      return () => closeSync(fd)
    } catch (e) { if (!(e instanceof WindowInUse)) throw e }
  }
  return () => {}
}

export function engineLives(data: string) {
  const file = join(data, 'engine.lock')
  if (process.platform !== 'linux') {
    try { closeSync(openSync(file, constants.O_RDWR | exclusive)); return false }
    catch (e) { return (e as NodeJS.ErrnoException).code !== 'ENOENT' }
  }
  const info = statSync(file, { bigint: true, throwIfNoEntry: false })
  if (!info) return false
  // btrfs gives stat and /proc/locks different device numbers. Look for this inode among the holder's open files.
  const path = realpathSync.native(file)
  for (const line of readFileSync('/proc/locks', 'utf8').split('\n')) {
    const lock = / FLOCK\s+\S+\s+\S+\s+(\d+) \S+:(\d+) /.exec(line)
    if (lock?.[2] !== String(info.ino)) continue
    const dir = `/proc/${lock[1]}/fd`
    try {
      for (const fd of readdirSync(dir)) {
        try { if (readlinkSync(join(dir, fd)) === path) return true } catch { /* It just closed. */ }
      }
    } catch { /* The holder is gone or belongs to another account. */ }
  }
  return false
}
