import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { MenuItemConstructorOptions as Item } from 'electron'
import { macMenu, trayMenu } from '../src/menus.ts'

test('only New Task and Settings navigate. Both menus send Quit to the same decision', () => {
  const calls: unknown[] = []
  const open = (go?: unknown) => calls.push(go), quit = () => calls.push('quit')
  const tray = trayMenu(open, quit), bar = macMenu(open, quit)
  assert.deepEqual(tray.map(item => item.label || item.type), ['Open Jetto', 'New task', 'separator', 'Quit Jetto'])
  assert.deepEqual(bar.map(item => item.label), ['Jetto', 'File', 'Edit', 'View', 'Window', 'Help'])
  const menu = bar.flatMap(item => item.submenu as Item[])
  const pick = (item: Item) => (item.click as () => void)()
  for (const item of tray) if (item.click) pick(item)
  for (const [key, name] of [['Cmd+N', 'New Task'], ['Cmd+,', 'Settings…'], ['Cmd+Q', 'Quit Jetto']]) {
    const item = menu.find(i => i.accelerator === key)!
    assert.equal(item.label, name)
    pick(item)
  }
  assert.deepEqual(calls, [undefined, { new: true }, 'quit', { new: true }, { view: { at: 'settings', page: 'look' } }, 'quit'])
  assert.equal(menu.filter(item => item.click).length, 3)
  assert.ok(!menu.some(item => item.role === 'quit'))
})

test('Needs you lists every waiting task by name and opens the chosen one by id', () => {
  const calls: unknown[] = []
  const menu = trayMenu(where => calls.push(where), () => {}, [{ id: 'a', title: 'A & B' }, { id: 'b', title: 'A & B' }])
  const name = process.platform === 'darwin' ? 'A & B' : 'A && B'
  assert.deepEqual(menu.map(item => item.label || item.type),
    ['Open Jetto', 'New task', 'separator', 'Needs you', name, name, 'separator', 'Quit Jetto'])
  assert.equal(menu[3].enabled, false)
  for (const i of [5, 4]) (menu[i].click as () => void)()
  assert.deepEqual(calls, [{ task: 'b' }, { task: 'a' }])
})
