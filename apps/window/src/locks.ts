import { closeSync, constants, openSync, readdirSync, readFileSync, readlinkSync, realpathSync, statSync } from 'node:fs'
import { join } from 'node:path'

// Darwin's O_EXLOCK and libuv's UV_FS_O_EXLOCK (no sharing on Windows).
const exclusive = process.platform === 'darwin' ? 0x20 | constants.O_NONBLOCK : 0x10000000

// Setup opens window.lock before it swaps programs. Its open fails while we hold this descriptor.
// On Linux the single instance lock belongs to Chromium, in the profile.
export function windowLock(data: string) {
  return openSync(join(data, 'window.lock'), constants.O_CREAT | constants.O_RDWR |
    (process.platform === 'linux' ? constants.O_NOFOLLOW : exclusive), 0o600)
}

export function engineLives(data: string) {
  const file = join(data, 'engine.lock')
  const info = statSync(file, { bigint: true, throwIfNoEntry: false })
  if (!info) return false
  if (process.platform !== 'linux') {
    try { closeSync(openSync(file, constants.O_RDWR | exclusive)); return false }
    catch (e) { return (e as NodeJS.ErrnoException).code !== 'ENOENT' }
  }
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
