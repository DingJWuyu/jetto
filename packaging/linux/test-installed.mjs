// Run the ordinary .deb on the host while Ubuntu still restricts user namespaces.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { setTimeout as wait } from 'node:timers/promises'
import { normalWindow } from '../test-installed.mjs'

async function until(ready, what) {
  for (const end = Date.now() + 30_000; !ready(); await wait(100)) {
    if (Date.now() > end) throw Error('Waited too long for ' + what)
  }
}

export function sandbox(window) {
  // Chromium can have a renderer and local storage before the window handles a signal to quit.
  const visible = spawnSync('xdotool', ['search', '--onlyvisible', '--all', '--pid', String(window), '--name', 'Jetto$'])
  if (visible.error) throw visible.error
  if (visible.status === 1) return false
  assert.equal(visible.status, 0, visible.stderr.toString())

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

if (import.meta.main) {
  await normalWindow(process.argv[2] ?? '/opt/jetto', until, pid => until(() => sandbox(pid), 'a visible window with a sandboxed renderer'))
  console.log('The .deb opened with Seccomp: 2, no --no-sandbox, no Node script and no debugging port.')
}
