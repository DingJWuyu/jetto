// Run the ordinary .deb on the host while Ubuntu still restricts user namespaces.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { sandboxed } from './sandbox-test.mjs'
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

  return sandboxed(window)
}

if (import.meta.main) {
  await normalWindow(process.argv[2] ?? '/opt/jetto', until, pid => until(() => sandbox(pid), 'a visible window with a sandboxed renderer'))
  console.log('The .deb opened with Seccomp: 2, no --no-sandbox, no Node script and no debugging port.')
}
