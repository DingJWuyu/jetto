import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { News } from '../src/news.ts'
import { finished, scheduled, world } from './news-data.ts'
import { outside } from '../src/outside.ts'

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
  const { trayToast } = outside(data, true)
  const first = trayToast()
  assert.equal(first, '<toast launch="open|"><visual><binding template="ToastGeneric"><text>Jetto</text>' +
    '<text>Jetto keeps running in the tray, so agents can go on. To end it, choose Quit there.</text></binding></visual>' + silent + '</toast>')
  for (const choices of [1, { enabled: true, tray: true }, { ...sound, revision: 0 }, { ...sound, enabled: false },
    { ...sound, tray: false }, { ...sound, extra: false }, { ...sound, asked: null }]) {
    writeFileSync(join(data, 'notification-sounds'), JSON.stringify(choices))
    assert.equal(trayToast(), first)
  }
  writeFileSync(join(data, 'notification-sounds'), JSON.stringify(sound))
  assert.equal(trayToast(), first.replace(silent, ''))
})

test('scheduled result requests sound once in the Windows notice', t => {
  const data = mkdtempSync(join(tmpdir(), 'jetto-news-'))
  t.after(() => rmSync(data, { recursive: true, force: true }))
  const choices = { revision: 1, enabled: true, asked: false, done: true, failed: false, automation: false, tray: false }
  writeFileSync(join(data, 'notification-sounds'), JSON.stringify(choices))
  const n = new News(), output = outside(data, true), old = world(scheduled()), result = world(finished())
  for (const push of [old, result, old, result]) n.announcements(push).forEach(output.announce)
  const lines = readFileSync(join(data, 'outside.txt'), 'utf8').trimEnd().split('\n')
  assert.equal(lines.length, 2)
  const silent = '<audio silent="true"/>'
  assert.ok(lines[0].endsWith('</toast>') && !lines[0].includes(silent))
  assert.ok(lines[1].includes(silent))
  assert.equal(lines[1].replace(silent, ''), lines[0])
})
