// The unsigned body of a Linux update list, shaped like windows-x64.txt. Uploads and signs nothing.
//   node packaging/linux/manifest.mjs --archive <Jetto-linux-x64.tar.xz> --news <news.txt> --out <linux-x64.unsigned.json>
// windows-x64.txt is one line of signature (hex) and then this JSON, signed as a whole by packaging/release.mjs with
// the offline key. The Linux list will be linux-x64.txt in the same form, for the .tar.xz (.tar.gz for Tauri). This file holds
// exactly the bytes to sign. The updater does not read Linux lists yet.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { gunzipSync } from 'node:zlib'
import { newsLines, workspaceVersion } from '../mac/manifest.mjs'

const workspace = resolve(import.meta.dirname, '../..')
export const FILE = 'Jetto-linux-x64.tar.xz'
export const TAURI_FILE = 'Jetto-linux-x64.tar.gz'

/// The names of the files in a tar archive (ustar or GNU), in order. Only what the check below needs.
export function tarNames(tar) {
  const names = []
  for (let at = 0; at + 512 <= tar.length; ) {
    const header = tar.subarray(at, at + 512)
    if (header.every((b) => b === 0)) break
    const field = (from, length) => header.subarray(from, from + length).toString('latin1').replace(/\0.*$/s, '')
    const size = parseInt(field(124, 12).trim() || '0', 8)
    if (!Number.isFinite(size)) throw Error('The archive has a broken header.')
    // Only POSIX ustar has a name prefix there. GNU tar ("ustar  ") keeps other fields in those bytes.
    const prefix = header.subarray(257, 263).toString('latin1') === 'ustar\0' ? field(345, 155) : ''
    names.push(prefix ? `${prefix}/${field(0, 100)}` : field(0, 100))
    at += 512 + Math.ceil(size / 512) * 512
  }
  return names
}

/// Returns the exact bytes to sign.
export function manifest({ archive, bytes, cargoToml, news }) {
  const file = basename(archive)
  const electron = file === FILE
  if (!electron && file !== TAURI_FILE) throw Error(`Expected ${FILE} or ${TAURI_FILE}, not ${file}.`)
  const programs = ['jetto', 'jetto-engine', 'jetto-dictation']
  let names, required
  if (electron) {
    // Let tar read xz in a stream. The unpacked Electron program alone is over 200 MB.
    if (!bytes.subarray(0, 6).equals(Buffer.from('fd377a585a00', 'hex'))) throw Error('The archive is not xz.')
    names = execFileSync('tar', ['-tJf', '-'], { input: bytes, encoding: 'utf8' }).trimEnd().split('\n')
    required = ['jetto', 'add-to-menu', 'LICENSE.txt', 'third-party.txt', 'app/portable.sh', 'app/resources/app.asar',
      'app/LICENSE', 'app/LICENSES.chromium.html', ...programs.map(name => 'app/' + name)]
  } else {
    if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) throw Error('The archive is not gzip.')
    names = tarNames(gunzipSync(bytes))
    required = programs
  }
  for (const name of required)
    if (!names.includes('Jetto/' + name)) throw Error(`The archive has no Jetto/${name}.`)
  if (names.some(n => (!n.startsWith('Jetto/') && n !== 'Jetto') || n.split('/').includes('..'))) throw Error('Everything belongs in Jetto/.')
  // Same keys in the same order as windows-x64.txt.
  return Buffer.from(JSON.stringify({
    what: 'jetto linux-x64', version: workspaceVersion(cargoToml), file, size: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'), news: newsLines(news),
  }))
}

if (import.meta.main) {
  try {
    const { values: v } = parseArgs({ options: { archive: { type: 'string' }, news: { type: 'string' }, out: { type: 'string' } } })
    if (!v.archive || !v.news || !v.out) throw Error('Use --archive <tar.xz or tar.gz> --news <text file> --out <file>')
    const body = manifest({
      archive: v.archive, bytes: readFileSync(v.archive),
      cargoToml: readFileSync(join(workspace, 'Cargo.toml'), 'utf8'), news: readFileSync(v.news, 'utf8'),
    })
    writeFileSync(v.out, body, { flag: 'wx' })
    console.log(`Unsigned update list for linux-x64 in ${v.out}. Sign it offline before any release.`)
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
