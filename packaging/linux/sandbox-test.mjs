import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

export function sandboxed(window) {
  // A renderer is usually a child of the zygote, not of the main process.
  const rows = execFileSync('ps', ['-e', '-o', 'pid=,ppid='], { encoding: 'utf8' })
  const family = rows.trim().split('\n').map(line => line.trim().split(/\s+/).map(Number))
  let pages = 0
  function check(pid) {
    let args, status
    try {
      args = readFileSync(`/proc/${pid}/cmdline`, 'utf8').split(/[\0\s]+/)
      status = readFileSync(`/proc/${pid}/status`, 'utf8')
    } catch (e) {
      if (e.code === 'ENOENT') return
      throw e
    }
    assert(!args.includes('--no-sandbox'), 'sandbox disabled in a Jetto process')
    if (args.includes('--type=renderer')) {
      assert.match(status, /^Seccomp:\s+2$/m)
      pages++
    }
    for (const [child, parent] of family) if (parent === pid) check(child)
  }
  check(window)
  return pages > 0
}
