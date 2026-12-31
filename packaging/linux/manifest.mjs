// The unsigned body of a Linux update list, shaped like windows-x64.txt. Uploads and signs nothing.
//   node packaging/linux/manifest.mjs --archive <Jetto-linux-x64.tar.xz> --news <news.txt> --out <linux-x64.unsigned.json>
// packaging/release.mjs signs the list with the offline key.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { newsLines, workspaceVersion } from '../mac/manifest.mjs'

const workspace = resolve(import.meta.dirname, '../..')
export const FILE = 'Jetto-linux-x64.tar.xz'

/// Returns the exact bytes to sign.
export function manifest({ archive, bytes, cargoToml, news }) {
  const file = basename(archive)
  if (file !== FILE) throw Error(`Expected ${FILE}, not ${file}.`)
  const programs = ['jetto', 'jetto-engine', 'jetto-dictation']
  // Let tar read xz in a stream. The unpacked Electron program alone is over 200 MB.
  if (!bytes.subarray(0, 6).equals(Buffer.from('fd377a585a00', 'hex'))) throw Error('The archive is not xz.')
  const names = execFileSync('tar', ['-tJf', '-'], { input: bytes, encoding: 'utf8' }).trimEnd().split('\n')
  const required = ['jetto', 'add-to-menu', 'LICENSE.txt', 'third-party.txt', 'app/portable.sh', 'app/resources/app.asar',
    'app/LICENSE', 'app/LICENSES.chromium.html', ...programs.map(name => 'app/' + name)]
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
    if (!v.archive || !v.news || !v.out) throw Error('Use --archive <tar.xz> --news <text file> --out <file>')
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
