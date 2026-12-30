import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Screen } from 'electron'
import { nextChat, noted, open, placement } from '../src/screen.ts'

const screen = (x: number, y: number, width: number, height: number, scale: number, left = x, top = y) =>
  ({ free: { x, y, width, height }, scale, origin: { x: left, y: top } })
const main = screen(0, 0, 1920, 1032, 1), right = screen(1920, 0, 3840, 2088, 1.5), left = screen(-1920, 100, 1920, 1032, 1)
const kept = (x: number, y: number, width = 1000, height = 700) => ({ x, y, width, height, maximised: false })
const all = [left, main, right]

test('chat windows step across the screen, a drag follows the pointer and Wayland chooses its own corner', () => {
  const display = { workArea: { x: 0, y: 0, width: 1600, height: 1000 }, scaleFactor: 1.5 }
  const desktop = {
    dipToScreenPoint: () => ({ x: 0, y: 0 }), getDisplayMatching: () => display,
    getCursorScreenPoint: () => ({ x: 640, y: 240 }), getDisplayNearestPoint: () => display,
  } as unknown as Screen
  const from = { x: 60, y: 100, width: 1360, height: 860 }, last = kept(120, 200, 480, 620)
  assert.deepEqual(nextChat(desktop, false, from, null, false), kept(720, 210, 900, 780))
  assert.deepEqual(nextChat(desktop, false, from, last, false), kept(180, 260, 640, 620))
  assert.deepEqual(nextChat(desktop, false, from, last, true), kept(780, 330, 640, 620))
  assert.deepEqual(nextChat({} as Screen, true, from, last, true), kept(0, 0, 640, 620))
})

test('first start centres the window in the free area of the main screen', () => {
  assert.deepEqual(open(undefined, main, all), { x: 280, y: 86, width: 1360, height: 860 })
  assert.deepEqual(open(undefined, right, all), { x: 2520, y: 266, width: 1360, height: 860 })
})

test('the first size and an oversized window fit even beside a taskbar on the left or top', () => {
  for (const s of [screen(0, 0, 1366, 720, 1), screen(0, 48, 1920, 1032, 1.5, 0, 32), screen(62, 0, 1858, 1080, 2, 31)]) {
    for (const k of [undefined, kept(0, 60, 5000, 5000)]) {
      const r = open(k, s, [s])
      assert.ok(r.width * s.scale <= s.free.width && r.height * s.scale <= s.free.height)
      if (!k) assert.ok(r.x >= s.origin.x && r.y >= s.origin.y)
    }
  }
})

test('a reachable corner comes back on the screen with the most grip, including at another scale', () => {
  const at = (x: number, y: number) => open(kept(x, y), main, all)
  assert.deepEqual(at(100, 50), { x: 100, y: 50, width: 1000, height: 700 })
  assert.deepEqual(at(-1800, 150), { x: -1800, y: 150, width: 1000, height: 700 })
  assert.deepEqual(at(2500, 300), { x: 2307, y: 200, width: 1000, height: 700 })
  assert.equal(at(5200, 300).x, 4107)
  assert.equal(at(-7, -1).y, -1)
  assert.equal(at(1700, 20).x, 1773)
})

test('a missing screen keeps the size and returns to the middle', () => {
  for (const k of [kept(2500, 300), kept(-1800, 150)]) {
    assert.deepEqual(open(k, main, [main]), { x: 460, y: 166, width: 1000, height: 700 })
  }
})

test('a title bar out of reach returns to the middle', () => {
  for (const [x, y] of [[100, -300], [100, 1010], [100, 1500], [1900, 100], [-950, 100], [-32000, -32000]]) {
    assert.deepEqual(open(kept(x, y), main, [main]), { x: 460, y: 166, width: 1000, height: 700 })
  }
  assert.equal(open(kept(1760, -10), main, [main]).x, 1760)
})

test('a smaller resolution makes it fit and a bad size gives the minimum', () => {
  const small = screen(0, 0, 1280, 672, 1)
  assert.deepEqual(open(kept(0, 0, 1800, 1000), small, [small]), small.free)
  assert.deepEqual(open(kept(10, 10, -5, NaN), main, [main]), { x: 720, y: 316, width: 480, height: 400 })
})

test('starting again on a fractional scale changes nothing, and a real move is kept', () => {
  // What Chromium did on X11 at 175 %: (111, 75), 623 x 425 came back as (109, 74), 625 x 427.
  const was = { x: 111, y: 75, width: 623, height: 425, maximised: false }
  assert.deepEqual(noted(was, { x: 109, y: 74, width: 625, height: 427 }, 1.75), was)
  assert.deepEqual(noted(was, { x: 140, y: 75, width: 624, height: 500 }, 1.75), { ...was, x: 140, height: 500 })
  // A place on the way there is forgotten when the window arrives.
  const between = noted(was, { x: 60, y: 20, width: 624, height: 426 }, 1.75, was)
  assert.equal(between.x, 60)
  assert.deepEqual(noted(between, { x: 109, y: 74, width: 625, height: 427 }, 1.75, was), was)
  for (const scale of [1, 2]) assert.deepEqual(noted(was, { x: 110, y: 76, width: 624, height: 426 }, scale), { ...was, x: 110, y: 76, width: 624, height: 426 })
})

test('the same file opens in both windows and partial or invalid records are ignored', () => {
  const k = kept(-5, 70, 905.5)
  assert.deepEqual(placement(Buffer.from(JSON.stringify(k))), k)
  for (const bad of [{}, { ...k, x: 2 ** 31 }, { ...k, y: '8' }, { ...k, width: null }, { ...k, maximised: 1 }]) {
    assert.equal(placement(Buffer.from(JSON.stringify(bad))), undefined)
  }
  assert.equal(placement(Buffer.from('{')), undefined)
})
