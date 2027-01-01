// The release tools read these three lines. Set the address and public key together before the first release.
// A change of key also changes the name of the list. Each copy trusts just its own key.
import type { Platform } from './release.ts'
import { drive } from './test.ts'

export const RELEASES = ''
export const KEYS: readonly string[] = []
export const LIST = '.txt'

export type Source = { at: string; keys: readonly string[]; platform: Platform; every: number }

export function platform(kind: string, system = process.platform, arch = process.arch): Platform | undefined {
  if (system === 'darwin' && (arch === 'arm64' || arch === 'x64')) return `macos-${arch}`
  if (arch !== 'x64') return
  if (system === 'win32') return 'windows-x64'
  if (system === 'linux') return kind === 'appimage' ? 'linux-x64-appimage' : kind === 'deb' ? 'linux-x64-deb' : 'linux-x64'
}

export function source(kind: string): Source | undefined {
  const here = platform(kind)
  if (!here) return
  if (drive && process.env.JETTO_DATA && process.env.JETTO_POS) {
    const [at, key, ms] = (process.env.JETTO_UPDATES ?? '').split(' ')
    if (/^http:\/\/127\.0\.0\.1:\d+\/$/.test(at) && key) {
      return { at, keys: [key], platform: here, every: Number.isSafeInteger(+ms) && +ms > 0 ? +ms : 1000 }
    }
  }
  if (RELEASES && KEYS.length) return { at: RELEASES, keys: KEYS, platform: here, every: 60_000 }
}
