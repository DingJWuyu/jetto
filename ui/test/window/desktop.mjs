// Only a runner with its own desktop may move the pointer or read the screen.
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { hosted, windows } from './kit.mjs'

export function desktop(program, ...args) {
  if (!hosted) throw new Error('This test needs a disposable desktop.')
  return execFileSync(program, args.map(String), { encoding: 'utf8', windowsHide: true }).trim()
}
export function win32(t, action, ...args) {
  const handle = [...t.w.outside().matchAll(/^Window handle (\d+)\.$/gm)].at(-1)?.[1]
  if (!handle) throw new Error('No window handle from the main process.')
  return JSON.parse(desktop('python', '-I', join(import.meta.dirname, 'win32.py'), action, t.w.pid, handle, ...args))
}

// The content in real pixels. Chromium includes the invisible resize borders of Windows in screenX.
export async function area(t) {
  if (windows) return win32(t, 'area')
  const factor = await scale(t)
  return t.run(k => [screenX, screenY, outerWidth, outerHeight].map(n => Math.round(n * k)), factor)
}

export const mac = process.platform === 'darwin'
export const scale = t => t.run('devicePixelRatio / (Number(localStorage.getItem("zoom")) || 1)')
const script = body => desktop('/usr/bin/osascript', '-l', 'JavaScript', '-e', "ObjC.import('CoreGraphics'); " + body)

// Each step says where the left button goes on the screen and what happens there. Use native events for the non-client area.
export async function hand(t, ...steps) {
  if (windows) return win32(t, 'mouse', JSON.stringify(steps))
  if (mac) {
    const factor = await scale(t)
    script(`for (const [what, x, y, n] of ${JSON.stringify(steps)}) {
      const kind = {move: 5, down: 1, up: 2, drag: 6}[what]
      const e = $.CGEventCreateMouseEvent($(), kind, {x: x / ${factor}, y: y / ${factor}}, 0)
      $.CGEventSetIntegerValueField(e, 1, n || 1)
      $.CGEventPost(0, e)
      delay(0.04)
    }`)
    return
  }
  desktop('xdotool', ...steps.flatMap(([what, x, y]) => ['mousemove', Math.round(x), Math.round(y),
    ...(what === 'down' || what === 'up' ? ['mouse' + what, 1] : []), 'sleep', '0.04']))
}

export function click(t, x, y, twice = false) {
  return hand(t, ['move', x, y], ['down', x, y], ['up', x, y], ...(twice ? [['down', x, y, 2], ['up', x, y, 2]] : []))
}

export async function sideButton(t, forward) {
  const [x, y, width, height] = await area(t)
  const at = [x + Math.floor(width / 2), y + Math.floor(height / 2)]
  await hand(t, ['move', ...at])
  if (windows) return win32(t, 'side', forward ? 2 : 1)
  if (!mac) return desktop('xdotool', 'click', forward ? 9 : 8)
  const factor = await scale(t)
  script(`for (const kind of [25, 26]) {
    const e = $.CGEventCreateMouseEvent($(), kind, {x: ${at[0] / factor}, y: ${at[1] / factor}}, ${forward ? 4 : 3})
    $.CGEventPost(0, e)
    delay(0.04)
  }`)
}

export function chord(t, key, shift = false) {
  if (windows) return win32(t, 'key', key, Number(shift))
  if (mac) {
    const code = { a: 0, c: 8, x: 7, v: 9, z: 6, b: 11, f: 3, p: 35, r: 15, h: 4, n: 45, q: 12, w: 13, ',': 43, '=': 24, '0': 29 }[key]
    if (code === undefined) throw new Error('No Mac key code for ' + key)
    return script(`for (const down of [true, false]) {
      const e = $.CGEventCreateKeyboardEvent($(), ${code}, down)
      $.CGEventSetFlags(e, ${(1 << 20) | (shift ? 1 << 17 : 0)})
      $.CGEventPost(0, e)
      delay(0.04)
    }`)
  }
  desktop('xdotool', 'key', 'ctrl+' + (shift ? 'shift+' : '') + (key === '=' ? 'equal' : key))
}
