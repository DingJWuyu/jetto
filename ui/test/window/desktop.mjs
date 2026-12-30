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
  return t.run('[screenX, screenY, outerWidth, outerHeight].map(n => n * devicePixelRatio)')
}
