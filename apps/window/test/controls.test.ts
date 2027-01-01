import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { BrowserWindow } from 'electron'
import { controls } from '../src/controls.ts'

test('only a whole colour and a size the interface can ask for reach the title bar', () => {
  let back = '', level = 1, height = 0, full = false, redraw = () => {}
  const { window, title_bar } = controls({
    webContents: { setZoomFactor: (n: number) => { level = n }, getZoomFactor: () => level },
    setTitleBarOverlay: (opts: { height: number }) => { height = opts.height },
    setWindowButtonPosition: ({ y }: { y: number }) => { height = 2 * y + 16 },
    setBackgroundColor: (s: string) => { back = s },
    isFullScreen: () => full, isDestroyed: () => false,
    on: (event: string, f: () => void) => { if (event === 'leave-full-screen') redraw = f },
  } as unknown as BrowserWindow, () => {}, () => ({ x: 0, y: 0 }), () => ({ width: 880, height: 510 }))
  const bar = { height: 40, theme: 'system', back: '#212121', sign: '#F3F3F3' }
  for (const value of [null, {}, { ...bar, theme: 'unknown' }, { ...bar, height: NaN }, { ...bar, height: 2000 }, { ...bar, back: '#fff' }, { ...bar, sign: 'black' }]) {
    assert.throws(() => title_bar(value))
  }
  for (const to of [null, '1', NaN, Infinity, 0.59, 2.01]) assert.throws(() => window({ do: 'zoom', to }))
  assert.throws(() => window({ do: 'print' }))
  assert.equal(level, 1)
  assert.equal(back, '')
  title_bar(bar)
  assert.equal(back, bar.back)
  for (const to of [0.6, 2, 1.3]) {
    window({ do: 'zoom', to })
    assert.equal(level, to)
    if (process.platform !== 'linux') assert.equal(height, 40 * to)
  }
  full = true
  title_bar({ ...bar, height: 60 })
  if (process.platform !== 'linux') assert.equal(height, 52)
  full = false
  redraw()
  if (process.platform !== 'linux') assert.equal(height, 78)
})

test('the window follows the pointer from where it took the name, and keeps its size', () => {
  let at = { x: 300, y: 120 }, bounds = { x: 100, y: 100, width: 880, height: 510 }, large = false
  const { window } = controls({
    webContents: {}, on: () => {}, isFullScreen: () => false, isMaximized: () => large, getBounds: () => bounds,
    // As on a fractional scale: each answer is a little larger than what was asked for.
    setBounds: (b: typeof bounds) => { bounds = { ...b, width: b.width + 1 } },
  } as unknown as BrowserWindow, () => {}, () => at, () => ({ width: 880, height: 510 }))
  for (const first of [undefined, 1]) assert.throws(() => window({ do: 'drag', first }))
  window({ do: 'drag', first: false })
  assert.equal(bounds.x, 100, 'nothing is held yet')
  window({ do: 'drag', first: true })
  assert.equal(bounds.width, 880, 'the press alone changes nothing')
  for (const x of [310, 330, 350]) { at = { x, y: 140 }; window({ do: 'drag', first: false }) }
  assert.deepEqual(bounds, { x: 150, y: 120, width: 881, height: 510 })
  // Another drag begins with the size that is kept, not with the answer to the one before.
  window({ do: 'drag', first: true })
  window({ do: 'drag', first: false })
  assert.deepEqual(bounds, { x: 150, y: 120, width: 881, height: 510 })
  large = true
  window({ do: 'drag', first: true })
  at = { x: 0, y: 0 }
  window({ do: 'drag', first: false })
  assert.equal(bounds.x, 150, 'a maximised window stays')
})
