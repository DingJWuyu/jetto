import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, win32 } from 'node:path'
import { answer, regExe, regNow } from './process.ts'

const base = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\'
const run = base + 'Run', approved = base + 'Explorer\\StartupApproved\\Run'
const remove = (key: string) => ['delete', key, '/v', 'Jetto', '/f']

// Only the first key in the export is Run. Its subkeys can have values with the same name.
export function registered(bytes: Buffer) {
  const key = bytes.toString('utf16le').split(/\r?\n(?=\[)/, 2)[1]
  const heading = '[HKEY_CURRENT_USER' + run.slice(4) + ']'
  if (key?.split(/\r?\n/, 1)[0].toLowerCase() !== heading.toLowerCase()) return null
  const value = /^"Jetto"=(.*)$/im.exec(key)?.[1]
  if (value === undefined) return
  // REG_SZ quotes both backslashes and quotation marks as JSON does. Other types belong to someone else.
  try {
    const line = JSON.parse(value)
    const path = typeof line === 'string' && /^"([^"\r\n]+)" --tray$/.exec(line)?.[1]
    if (path && win32.isAbsolute(path) && win32.basename(path).toLowerCase() === 'jetto.exe') return path
  } catch { /* Leave an unrecognised value alone. */ }
  return null
}

// Task Manager keeps the Run value. An odd first byte means the user disabled it there.
export function refused(text: string) {
  const byte = /\sREG_BINARY\s+([\da-f]{2})/i.exec(text)?.[1]
  return !!byte && !!(parseInt(byte, 16) & 1)
}

export function runKey(exe: string) {
  const reg = (args: string[]) => answer(regExe(), args)
  // A pipe from reg query loses letters outside the Windows code page. The export is UTF-16.
  // It holds what other programs start with, so it stays out of the data folder, which the engine copies into backups.
  // Finish reading and deleting it in one turn, even on a second start that exits immediately.
  function read() {
    const dir = mkdtempSync(join(tmpdir(), 'jetto-run-'))
    try {
      const file = join(dir, 'run.reg')
      if (regNow(['export', run, file])) return registered(readFileSync(file))
      // A new account can have no Run key. A key that is there but could not be read may hold anything.
      return regNow(['query', run]) ? null : undefined
    } finally { rmSync(dir, { recursive: true, force: true }) }
  }
  const add = ['add', run, '/v', 'Jetto', '/t', 'REG_SZ', '/d', `"${exe}" --tray`, '/f']
  let moved: Promise<string> | undefined
  return {
    follow() {
      try {
        const old = read()
        if (old && !existsSync(old)) moved = reg(add)
      } catch { /* Leave an inaccessible entry alone. */ }
    },
    async on() {
      await moved
      return !!read() && !refused(await reg(['query', approved, '/v', 'Jetto']))
    },
    async set(on: boolean) {
      await moved
      const old = read()
      if (old === null || ((on || old) && !await reg(on ? add : remove(run)))) throw new Error('Cannot change startup.')
      // Only an explicit choice in Settings clears a refusal. Following a move leaves it alone.
      await reg(remove(approved))
    },
    uninstall() {
      // Do this synchronously. Waiting for the event loop would start Chromium.
      const old = read()
      if (old === null) return
      if (old) regNow(remove(run))
      regNow(remove(approved))
    },
  }
}
