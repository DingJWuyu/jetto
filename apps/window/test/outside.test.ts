import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { outside, trayToast } from '../src/outside.ts'

test('the first close belongs to the folder, even across launches and with no test log', t => {
  const data = mkdtempSync(join(tmpdir(), 'jetto-close-'))
  t.after(() => rmSync(data, { recursive: true, force: true }))
  outside(data, false).firstClose()
  outside(data, true).firstClose()
  assert.equal(readFileSync(join(data, 'closed.once'), 'utf8'), '')
  assert.ok(!existsSync(join(data, 'outside.txt')))
})

test('only a complete choice of the tray sound removes the silent flag from the Windows toast', t => {
  const data = mkdtempSync(join(tmpdir(), 'jetto-toast-'))
  t.after(() => rmSync(data, { recursive: true, force: true }))
  const sound = { revision: 1, enabled: true, asked: false, done: false, failed: false, automation: false, tray: true }
  const silent = '<audio silent="true"/>'
  const first = trayToast(data)
  assert.ok(first.endsWith(silent + '</toast>'))
  for (const choices of [1, { enabled: true, tray: true }, { ...sound, revision: 0 }, { ...sound, enabled: false },
    { ...sound, tray: false }, { ...sound, extra: false }, { ...sound, asked: null }]) {
    writeFileSync(join(data, 'notification-sounds'), JSON.stringify(choices))
    assert.equal(trayToast(data), first)
  }
  writeFileSync(join(data, 'notification-sounds'), JSON.stringify(sound))
  assert.equal(trayToast(data), first.replace(silent, ''))
})
