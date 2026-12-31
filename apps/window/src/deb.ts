// The desktop asks for permission to run the installed program. Only that program chooses what apt-get sees.
import { createHash, randomUUID } from 'node:crypto'
import { closeSync, fsyncSync, mkdtempSync, openSync, readSync, rmSync, unlinkSync, writeFileSync, writeSync } from 'node:fs'
import { join } from 'node:path'
import { onlyRootWrites, owned, tools } from './copy.ts'
import { run } from './process.ts'
import { longestList, readRelease, type Release } from './release.ts'
import { KEYS } from './source.ts'
import { checkFile, Refusal } from './swap.ts'
import { newer } from './version.ts'

const installed = '/opt/jetto/jetto', archive = '/opt/jetto/resources/app.asar'

// A synchronous child can inherit a descriptor. Positional writes leave it at byte zero for pkexec.
// Unlink it at once so neither the name of the download nor a package-sized buffer crosses this boundary.
export function send(file: string, list: Buffer, release: Release) {
  const path = file + '.' + randomUUID()
  const fd = openSync(path, 'wx+', 0o600)
  try {
    unlinkSync(path)
    let position = 0
    const put = (bytes: Buffer) => {
      for (let at = 0; at < bytes.length;) {
        const n = writeSync(fd, bytes, at, bytes.length - at, position)
        if (!n) throw new Refusal('files')
        at += n
        position += n
      }
    }
    const length = Buffer.alloc(4)
    length.writeUInt32BE(list.length)
    put(length)
    put(list)
    checkFile(file, release, put)
    return fd
  } catch (error) {
    closeSync(fd)
    throw error
  }
}

export function ask(pkexec: string, input: number) {
  const result = run(pkexec, [installed, '--install-deb', '--no-sandbox'], { stdio: [input, 'ignore', 'ignore'] })
  if (result.status === 126 || result.status === 127) throw new Refusal('password')
  if (result.status !== 0) throw new Refusal('deb')
}

function take(input: number, bytes: Buffer) {
  for (let at = 0; at < bytes.length;) {
    const n = readSync(input, bytes, at, bytes.length - at, null)
    if (!n) throw new Refusal('changed')
    at += n
  }
  return bytes
}

// Root trusts only its own list of keys and the bytes it has written into its private directory.
export function receive(input: number, folder: string, keys: readonly string[], mine: string) {
  const size = take(input, Buffer.alloc(4)).readUInt32BE()
  if (size > longestList) throw new Refusal('list')
  const release = readRelease(take(input, Buffer.alloc(size)), 'linux-x64-deb', keys)
  if (!release) throw new Refusal('unsigned')
  if (!newer(release.version, mine)) throw new Refusal('older')
  const file = join(folder, 'jetto.deb'), fd = openSync(file, 'wx', 0o600)
  try {
    const bytes = Buffer.allocUnsafe(128 * 1024), hash = createHash('sha256')
    for (let left = release.size; left > 0;) {
      const block = take(input, bytes.subarray(0, left))
      hash.update(block)
      writeFileSync(fd, block)
      left -= block.length
    }
    fsyncSync(fd)
    if (hash.digest('hex') !== release.sha256) throw new Refusal('changed')
    return file
  } finally { closeSync(fd) }
}

// The caller supplies no path, setting, key or command argument. Exit codes 126 and 127 belong to pkexec.
export function asRoot(mine: string) {
  if (process.geteuid?.() !== 0 || process.arch !== 'x64' || process.execPath !== installed ||
      !onlyRootWrites(installed) || !onlyRootWrites(archive) || !owned(installed)) return 1
  const system = tools()
  if (!system) return 1
  const folder = mkdtempSync('/var/cache/jetto-update.')
  try {
    const file = receive(0, folder, KEYS, mine)
    const result = run(system.apt, ['install', '--yes', '--no-remove', file], {
      cwd: '/', stdio: 'ignore', env: { PATH: '/usr/sbin:/usr/bin:/sbin:/bin', LC_ALL: 'C', DEBIAN_FRONTEND: 'noninteractive' },
    })
    return result.status === 0 ? 0 : 3
  } catch { return 2 }
  finally { rmSync(folder, { recursive: true, force: true }) }
}
