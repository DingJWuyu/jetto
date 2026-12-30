import { closeSync, constants, fstatSync, ftruncateSync, lstatSync, openSync, writeSync } from 'node:fs'

// An exception can contain an address, a secret or a chat. Record only the time and the kind of failure.
export function logError(file: string) {
  try {
    const info = lstatSync(file, { throwIfNoEntry: false })
    if (info && !info.isFile()) return
    const flags = constants.O_WRONLY | constants.O_CREAT
    const fd = openSync(file, process.platform === 'win32' ? flags : flags | constants.O_NOFOLLOW, 0o600)
    try {
      const opened = fstatSync(fd)
      if (!opened.isFile() || opened.nlink !== 1 || (process.geteuid && opened.uid !== process.geteuid())) return
      const line = `${new Date().toISOString()} Unexpected error in the window.\n`
      const full = opened.size + line.length > 1_000_000
      if (full) ftruncateSync(fd)
      writeSync(fd, line, full ? 0 : opened.size)
    } finally { closeSync(fd) }
  } catch { /* An error writing the log must not cause another one. */ }
}
