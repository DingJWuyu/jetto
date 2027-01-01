// The first line signs every byte after it, including the size, file name and news.
import { createPublicKey, verify } from 'node:crypto'
import type { New } from '../../../ui/src/updates.ts'
import { version } from './version.ts'

const endings = {
  'windows-x64': '.exe', 'macos-arm64': '.tar.gz', 'macos-x64': '.tar.gz',
  'linux-x64': '.tar.xz', 'linux-x64-appimage': '.AppImage', 'linux-x64-deb': '.deb',
}
export type Platform = keyof typeof endings
export type Release = New & { what: string; file: string; size: number; sha256: string }
export const longestList = 1 << 16

// The public point is x followed by y, each 32 bytes. Importing it also checks the curve.
export function publicKey(point: string) {
  if (!/^[0-9a-f]{128}$/i.test(point)) return
  const bytes = Buffer.from(point, 'hex')
  try {
    return createPublicKey({ format: 'jwk', key: {
      kty: 'EC', crv: 'P-256', x: bytes.toString('base64url', 0, 32), y: bytes.toString('base64url', 32),
    } })
  } catch { return }
}

export function readRelease(list: Buffer, platform: Platform, keys: readonly string[]): Release | undefined {
  if (list.length > longestList || !Object.hasOwn(endings, platform)) return
  const line = list.indexOf(10)
  if (line < 0) return
  const signature = list.toString('utf8', 0, line).trim(), body = list.subarray(line + 1)
  if (!/^[0-9a-f]{128}$/i.test(signature)) return
  try {
    // Nothing of the JSON is read until the signature fits.
    if (!keys.some(point => {
      const key = publicKey(point)
      return key && verify('sha256', body, { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(signature, 'hex'))
    })) return
    const { what, version: v, file, size, sha256, news = [] } = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body))
    const end = endings[platform]
    if (what !== 'jetto ' + platform || !version(v) ||
        typeof file !== 'string' || !/^[a-zA-Z0-9.-]+$/.test(file) || !file.endsWith(end) || file.length <= end.length ||
        !Number.isSafeInteger(size) || size < 0 || typeof sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(sha256) ||
        !Array.isArray(news) || !news.every(line => typeof line === 'string')) return
    return { what, version: v, file, size, sha256, news }
  } catch { return }
}
