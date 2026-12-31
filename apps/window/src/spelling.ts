import { lstatSync, readlinkSync, renameSync, rmdirSync, statSync, symlinkSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'

// Chromium knows some regions separately, and has just one list for other languages.
export function languages(preferred: string[], available: string[]) {
  const codes = new Map(available.map(code => [code.toLowerCase(), code]))
  const use = new Set<string>()
  for (const name of preferred) {
    const whole = name.toLowerCase(), first = whole.split('-')[0]
    const code = codes.get(whole) ?? codes.get(first) ?? available.find(x => x.toLowerCase().startsWith(first + '-'))
    if (code) use.add(code)
  }
  return [...use]
}

// An AppImage has a new mount point at every start. Keep a real directory left by another
// version if it has anything in it, and never remove anything behind an old link.
export function dictionaries(profile: string, resources: string) {
  const link = join(profile, 'Dictionaries'), folder = join(resources, 'dictionaries')
  try {
    if (!statSync(folder).isDirectory()) return false
    const old = lstatSync(link, { throwIfNoEntry: false })
    if (old?.isSymbolicLink()) {
      if (readlinkSync(link) === folder) return true
      unlinkSync(link)
    } else if (old?.isDirectory()) {
      try { rmdirSync(link) }
      catch { renameSync(link, link + '.saved') }
    }
    symlinkSync(folder, link, process.platform === 'win32' ? 'junction' : 'dir')
    return true
  } catch { return false }
}
