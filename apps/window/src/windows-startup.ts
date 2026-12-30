import { existsSync } from 'node:fs'
import { win32 } from 'node:path'
import { answer, regExe, regNow } from './process.ts'

const base = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\'
const run = base + 'Run', approved = base + 'Explorer\\StartupApproved\\Run'
const query = (key: string) => ['query', key, '/v', 'Jetto']
const remove = (key: string) => ['delete', key, '/v', 'Jetto', '/f']

// An absent value is available. An unrelated value with the same name belongs to someone else.
export function registered(text: string) {
  if (!text) return undefined
  const path = /^\s*Jetto\s+REG_SZ\s+"([^"\r\n]+)" --tray\r?$/im.exec(text)?.[1]
  return path && win32.isAbsolute(path) && win32.basename(path).toLowerCase() === 'jetto.exe' ? path : null
}

// Task Manager keeps the Run value. An odd first byte means the user disabled it there.
export function refused(text: string) {
  const byte = /\sREG_BINARY\s+([\da-f]{2})/i.exec(text)?.[1]
  return !!byte && !!(parseInt(byte, 16) & 1)
}

export function runKey(exe: string) {
  const reg = (args: string[]) => answer(regExe(), args)
  const read = async () => registered(await reg(query(run)))
  const add = ['add', run, '/v', 'Jetto', '/t', 'REG_SZ', '/d', `"${exe}" --tray`, '/f']
  let moved = Promise.resolve()
  return {
    follow() {
      moved = read().then(async old => {
        // A code page can lose part of a folder name. That is no proof that the file has gone.
        if (old && !/[?\uFFFD]/.test(old) && !existsSync(old)) await reg(add)
      })
    },
    async on() {
      await moved
      return !!await read() && !refused(await reg(query(approved)))
    },
    async set(on: boolean) {
      await moved
      const old = await read()
      if (old === null || ((on || old) && !await reg(on ? add : remove(run)))) throw new Error('Cannot change startup.')
      // Only an explicit choice in Settings clears a refusal. Following a move leaves it alone.
      await reg(remove(approved))
    },
    uninstall() {
      // Do this synchronously. Waiting for the event loop would start Chromium.
      const old = registered(regNow(query(run)))
      if (old === null) return
      if (old) regNow(remove(run))
      regNow(remove(approved))
    },
  }
}
