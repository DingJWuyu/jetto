import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import { join } from 'node:path'
import { test } from 'node:test'
import { createContext, runInContext } from 'node:vm'

test('the Electron preload starts only on the main interface and reports its sandbox', () => {
  const text = readFileSync(join(import.meta.dirname, '../../apps/window/src/preload.ts'), 'utf8')
  const preload = stripTypeScriptTypes(text.replace(/^import .*$/gm, ''))
  function start(isMainFrame, origin, pathname, sandboxed = true, enabled = true) {
    const did = []
    const context = createContext({
      process: { isMainFrame, sandboxed }, location: { origin, pathname }, origin: 'jetto://app',
      document: { querySelector: () => null }, MutationObserver: class { observe() { did.push('observe') } },
      ipcRenderer: { on: name => did.push(name), sendSync(name) { did.push(name); return enabled } }, addEventListener: name => did.push(name),
      beforeDrawing: () => did.push('title bar'),
      contextBridge: { exposeInMainWorld: (name, bridge) => did.push([name, bridge.can.scripts, bridge.can.browser]) },
    })
    runInContext(preload, context)
    return did
  }
  for (const sandboxed of [true, false]) {
    const own = start(true, 'jetto://app', '/', sandboxed)
    assert.ok(own.includes('title bar'))
    // `beforeDrawing` reads the local storage, and Chromium has it only for a page that the main process knows.
    assert.equal(own[0], 'arrived')
    assert.deepEqual(own.at(-1), ['jetto', sandboxed, sandboxed])
  }
  assert.deepEqual(start(true, 'jetto://app', '/', true, false).at(-1), ['jetto', false, false])
  assert.deepEqual(start(true, 'jetto://app', '/stopped.html'), [])
  for (const origin of ['jetto://app', 'null', 'doc://localhost', 'run://visit.localhost', 'https://example.org']) {
    assert.deepEqual(start(false, origin, '/'), [])
    if (origin !== 'jetto://app') assert.deepEqual(start(true, origin, '/'), [])
  }
})
