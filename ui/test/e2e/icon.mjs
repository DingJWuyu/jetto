import { copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { bytes, picture, sizes } from '../../../apps/window/src/icon.ts'
import { desktop, win32 } from '../window/desktop.mjs'
import { assert, fact, windows } from './lib.mjs'

const mac = process.platform === 'darwin', out = process.env.E2E_OUT ?? join(import.meta.dirname, 'out')
function image(t, name) {
  mkdirSync(out, { recursive: true })
  const file = join(out, 'Icon ' + name)
  const paths = windows ? [file + '-large.png', file + '-small.png'] : [file + '.png']
  if (windows) {
    const sizes = win32(t, 'icons', join(t.data, 'webview/chromium/Jetto.ico'), file)
    assert.ok(sizes[0] > 0 && sizes[1] > sizes[0])
    // WM_SETTINGCHANGE must switch the tray and taskbar to the same set of colours.
    paths.push(file + '-tray.png')
    copyFileSync(join(t.top, 'tray.png'), paths[2])
    fact('Windows took both icon sizes, ' + sizes.join(' and ') + ' pixels.')
  }
  if (mac) copyFileSync(join(t.top, 'dock.png'), paths[0])
  desktop('python', '-I', join(import.meta.dirname, '../window/icon.py'), t.w.pid, join(t.data, 'appicon.bin'), ...paths)
  return readFileSync(paths[0])
}

export default [
  ['The icon has the chosen colour on this start and the next', async t => {
    const file = join(t.data, 'appicon.bin')
    const old = await t.wait(() => existsSync(file) && readFileSync(file), 'the first icon from the page')
    assert.equal(old.length, bytes)
    const violet = image(t, 'Violet')
    await t.key(',', { ctrl: true })
    await t.click('.orb', 'Ocean')
    const both = await t.wait(() => {
      const now = readFileSync(file)
      return !old.equals(now) && now
    }, 'both new sets')
    for (const side of sizes) {
      const dark = picture(both, false, side), light = picture(both, true, side)
      assert.notDeepEqual(dark, light)
      for (const bar of [false, true]) assert.notDeepEqual(picture(old, bar, side), picture(both, bar, side))
    }
    for (const choice of ['White', 'Dark', 'Automatic']) {
      await t.click('button', 'Background of the app icon')
      await t.click('.menu button', choice)
      await t.wait(() => {
        const now = readFileSync(file)
        if (choice === 'Automatic') return now.equals(both)
        const expected = picture(both, choice === 'Dark', 256)
        return picture(now, true, 256).equals(expected) && picture(now, false, 256).equals(expected)
      }, 'the ' + choice + ' background at both taskbar colours')
      if (choice !== 'Automatic') image(t, 'Ocean on ' + choice)
    }
    await t.shot('App icon settings')
    const ocean = image(t, 'Ocean')
    assert.ok(ocean.length && !violet.equals(ocean), 'the native image changed')
    if (windows) {
      const previous = win32(t, 'taskbar')
      let at
      const change = value => {
        at = t.w.outside().length
        win32(t, 'taskbar', value)
      }
      const wait = value => {
        const message = 'Icon for ' + (value ? 'light' : 'dark') + ' taskbar.'
        return t.wait(() => t.w.outside().slice(at).includes(message), message)
      }
      try {
        change(previous ? 0 : 1)
        await wait(!previous)
        const other = image(t, 'Ocean after switching taskbar colour')
        assert.notDeepEqual(other, ocean)
        const before = t.w.outside().length
        await t.w.again({ close: true })
        await t.wait(() => t.w.outside().slice(before).includes('Window shown.'), 'a new window with the other taskbar')
        assert.deepEqual(image(t, 'Ocean reopened on the other taskbar'), other)
      } finally { change(previous) }
      await wait(previous)
      assert.deepEqual(image(t, 'Ocean after restoring taskbar colour'), ocean)
    }
    for (const size of [0, bytes / 2, bytes + 1]) {
      assert.equal(await t.run(size => window.jetto.call('app_icon', new Uint8Array(size)).then(() => false, () => true), size), true)
    }
    assert.deepEqual(readFileSync(file), both)
    const before = t.w.outside()
    await t.w.again({ close: true })
    await t.wait(() => t.w.outside().slice(before.length).includes('Window shown.'), 'the second window')
    assert.match(t.w.outside().slice(before.length), /Icon for (light|dark) taskbar\.[\s\S]+Window shown\./)
    assert.deepEqual(image(t, 'on reopening'), ocean)
  }, { env: { JETTO_POS: undefined } }],
]
