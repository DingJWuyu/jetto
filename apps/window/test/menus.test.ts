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
