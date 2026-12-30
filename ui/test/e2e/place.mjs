// These flows need a disposable desktop. With JETTO_POS the test itself would decide where the window opens.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { area, mac, win32 } from '../window/desktop.mjs'
import { assert, fact, str, windows } from './lib.mjs'

const file = t => join(t.data, 'window.json')
const placement = t => windows ? win32(t, 'placement') : area(t)
const old = { x: 110, y: 118, width: 760, height: 510, maximised: false }
// None of these is a whole number of units at 175 %, and it fits on the 1024 by 768 desktop of GitHub's Windows.
const uneven = { x: 111, y: 7, width: 501, height: 403, maximised: false }
const scaled = { x: 90, y: 60, width: 520, height: 410, maximised: false }
const wayland = process.platform === 'linux' && !process.env.DISPLAY && !!process.env.WAYLAND_DISPLAY
const options = { env: { JETTO_POS: undefined }, seed: t => writeFileSync(file(t), str(old)) }
const size = (t, w, h) => t.until(`innerWidth === ${w} && innerHeight === ${h}`, `a ${w} by ${h} page`)
const action = (t, what) => t.run(what => window.jetto.call('window', { do: what }), what)
const large = t => t.until('innerWidth > 760 && innerHeight > 510', 'the enlarged window')
async function shown(t, n) {
  await t.wait(() => t.w.outside().split('Window shown.').length === n + 1, 'window ' + n + ' on the desktop')
  await t.until('!!document.querySelector(".start textarea")', 'the first composer')
}

async function normal(t) {
  await size(t, old.width, old.height)
  if (wayland) return
  const [x, y] = await placement(t)
  assert.ok(Math.abs(x - old.x) <= 1 && Math.abs(y - old.y) <= 1, `corner in real pixels: ${x} ${y}`)
}

export default [
  // On a Mac the backing scale is a property of the screen. Wayland chooses the corner.
  ...(!mac && !wayland ? [[
    'The saved corner stays in pixels when the display scale changes', async t => {
      await shown(t, 1)
      for (const [i, scale] of [1.5, 1].entries()) {
        await t.w.again({ close: true, args: ['--force-device-scale-factor=' + scale] })
        assert.deepEqual(JSON.parse(readFileSync(file(t), 'utf8')), scaled)
        await shown(t, i + 2)
        assert.equal(await t.run('devicePixelRatio'), scale)
        const actual = await placement(t)
        // Windows scales the *whole* rectangle, then takes the resize border from the result in pixels.
        // At 150%, for example, an 8 pixel border takes 5 whole screen units on either side.
        const [l, u, r, b] = windows ? win32(t, 'border') : [0, 0, 0, 0]
        const pixels = (n, a, b) => Math.round((n + Math.round(a / scale) + Math.round(b / scale)) * scale) - a - b
        fact(`At ${scale * 100}% the desktop reports ${str(actual)}, the border ${str([l, u, r, b])} and the page ${str(await t.run('[innerWidth,innerHeight]'))}.`)
        assert.deepEqual(await t.run('[innerWidth, innerHeight]'), [scaled.width, scaled.height])
        assert.deepEqual(actual, [scaled.x, scaled.y, pixels(scaled.width, l, r), pixels(scaled.height, u, b)])
      }
    }, { ...options, seed: t => writeFileSync(file(t), str(scaled)) },
  ], [
    'Opening again on a fractional scale moves nothing', async t => {
      await shown(t, 1)
      let first
      for (let n = 2; n < 6; n++) {
        await t.w.again({ close: true, args: ['--force-device-scale-factor=1.75'] })
        assert.deepEqual(JSON.parse(readFileSync(file(t), 'utf8')), uneven, 'the file before start ' + n)
        await shown(t, n)
        first ??= await placement(t)
        assert.deepEqual(await placement(t), first, 'the window at start ' + n)
      }
      fact('Four starts at 175% opened at ' + str(first) + '.')
    }, { ...options, seed: t => writeFileSync(file(t), str(uneven)) },
  ]] : []),

  ['The place survives maximising and full screen', async t => {
    await shown(t, 1)
    await normal(t)
    await action(t, 'maximise')
    await large(t)
    await t.w.again({ close: true })
    const stored = () => JSON.parse(readFileSync(file(t), 'utf8'))
    assert.deepEqual(stored(), { ...old, maximised: true })
    await shown(t, 2)
    await large(t)
    await action(t, 'maximise')
    await normal(t)
    await action(t, 'full_screen')
    await t.until('!!document.querySelector(".title .clock")', 'the full screen clock')
    await large(t)
    await t.w.again({ close: true })
    assert.deepEqual(stored(), old)
    await shown(t, 3)
    await normal(t)
    assert.equal(await t.run('!!document.querySelector(".title .clock")'), false)
    fact(wayland ? 'Wayland restored the size on its own, preserving the X11 corner.' : 'The saved corner is in screen pixels, the size in unscaled units.')
  }, options],

  ['The title bar stays in reach and the window fits', async t => {
    await shown(t, 1)
    const open = async (n, kept) => {
      await t.w.again({ close: true, before: () => writeFileSync(file(t), str({ ...old, ...kept })) })
      await shown(t, n)
    }
    await open(2, { x: -32000, y: -32000 })
    await size(t, old.width, old.height)
    if (!wayland) {
      const [x, y] = await placement(t)
      const [dx, dy] = await t.run((x, y) => [x / devicePixelRatio - screen.availLeft - (screen.availWidth - innerWidth) / 2,
        y / devicePixelRatio - screen.availTop - (screen.availHeight - innerHeight) / 2], x, y)
      assert.ok(Math.abs(dx) <= 1 && Math.abs(dy) <= 1, `centred after losing a screen: ${dx}, ${dy}`)
    }
    await open(3, { y: -125, width: 8000, height: 7000 })
    // X11Window::AdjustSizeForDisplay subtracts one pixel in both directions for an exact screen-sized window.
    const inset = process.platform === 'linux' && !wayland && await t.run('screen.width === screen.availWidth && screen.height === screen.availHeight') ? 1 : 0
    await t.until(`innerWidth === screen.availWidth - ${inset} && innerHeight === screen.availHeight - ${inset}`, 'the whole free area')
    if (!wayland) assert.deepEqual((await placement(t)).slice(0, 2), await t.run('[screen.availLeft, screen.availTop].map(n => n * devicePixelRatio)'))
    await open(4, { width: 80, height: 50 })
    await size(t, 480, 400)
  }, options],
]
