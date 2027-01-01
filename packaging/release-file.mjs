// Keep one block at a time, even when two keys sign six packages of 160 MB each.
import { createHash } from 'node:crypto'
import { closeSync, openSync, readSync } from 'node:fs'

export function digest(file) {
  const fd = openSync(file, 'r'), block = Buffer.allocUnsafe(256 * 1024), hash = createHash('sha256')
  let size = 0
  try {
    for (;;) {
      const n = readSync(fd, block)
      if (!n) return { size, sha256: hash.digest('hex') }
      hash.update(block.subarray(0, n))
      size += n
    }
  } finally { closeSync(fd) }
}

// The installer version is in the first megabyte. Other formats need only their first few bytes.
export function head(file, length = 1_000_016) {
  const fd = openSync(file, 'r'), bytes = Buffer.allocUnsafe(length)
  try { return bytes.subarray(0, readSync(fd, bytes)) }
  finally { closeSync(fd) }
}
