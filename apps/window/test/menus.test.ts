import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { MenuItemConstructorOptions as Item } from 'electron'
import { macMenu, trayMenu } from '../src/menus.ts'
import { outside } from '../src/outside.ts'

test('only New Task and Settings navigate. Both menus send Quit to the same decision', () => {
  const calls: unknown[] = []
  const open = outside('here', false).actions((_, where) => calls.push(where), assert.fail)
  const quit = () => calls.push('quit')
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

test('the tray and the Mac Window menu bring chat windows forward and put the chats back', () => {
  const calls: string[] = []
  const chats = { front: () => calls.push('front'), back: () => calls.push('back') }
  const bar = macMenu(() => {}, () => {}, chats)
  const window = bar.find(item => item.label === 'Window')!.submenu as Item[]
  for (const menu of [trayMenu(() => {}, () => {}, [], chats), window]) {
    for (const name of ['All windows to the front', 'Put all chats back']) {
      const items = menu.filter(item => item.label === name)
      assert.equal(items.length, 1)
      const click = items[0].click as () => void
      click()
    }
  }
  assert.deepEqual(calls, ['front', 'back', 'front', 'back'])
})

test('Needs you lists every waiting task by name and opens the chosen one by id', () => {
  const calls: unknown[] = []
  const act = outside('here', false).actions((_, where) => calls.push(where), assert.fail)
  const menu = trayMenu(act, () => {}, [{ id: 'a', title: 'A & B' }, { id: 'b', title: 'A & B' }])
  assert.deepEqual(menu.map(item => item.label || item.type),
    ['Open Jetto', 'New task', 'separator', 'Needs you', 'A && B', 'A && B', 'separator', 'Quit Jetto'])
  assert.equal(menu[3].enabled, false)
  for (const i of [5, 4]) (menu[i].click as () => void)()
  assert.deepEqual(calls, [{ task: 'b' }, { task: 'a' }])
})
