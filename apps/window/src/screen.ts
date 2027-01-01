// window.json uses real pixels for the corner and unscaled units for the size, as in screen.rs.
import type { BrowserWindow, Display, Point, Rectangle, Screen } from 'electron'

export type Kept = Rectangle & { maximised: boolean }
type Monitor = { free: Rectangle; scale: number; origin: Point }
export const smallest = { minWidth: 480, minHeight: 400 }

export function placement(text?: Buffer): Kept | undefined {
  if (!text) return
  try { return rectangle(JSON.parse(text.toString())) }
  catch { /* A partial file opens like a first start. */ }
}

export function rectangle(k: Kept | null | undefined): Kept | undefined {
  if (k && (k.x | 0) === k.x && (k.y | 0) === k.y && Number.isFinite(k.width) && Number.isFinite(k.height) &&
      typeof k.maximised === 'boolean') return { x: k.x, y: k.y, width: k.width, height: k.height, maximised: k.maximised }
}

// Enough of the bar must be in reach to drag it. A few pixels of invisible border can lie above the screen.
function grip(k: Kept, { free: r, scale }: Monitor) {
  const bar = Math.trunc(40 * scale)
  if (k.y < r.y - Math.trunc(bar / 4) || k.y + bar > r.y + r.height) return 0
  return (Math.min(k.x + Math.trunc(k.width * scale), r.x + r.width) - Math.max(k.x, r.x)) / (160 * scale)
}

export function open(kept: Kept | undefined, main: Monitor, all: Monitor[]) {
  let best = 1, monitor: Monitor | undefined
  if (kept) for (const screen of all) {
    const part = grip(kept, screen)
    if (part >= best) { best = part; monitor = screen }
  }
  const { free, scale, origin } = monitor ?? main
  const fit = (want: number, min: number, max: number) => Math.min(max, Math.round(Math.max(min, want || 0) * scale))
  const width = fit(kept?.width ?? 1360, smallest.minWidth, free.width)
  const height = fit(kept?.height ?? 860, smallest.minHeight, free.height)
  const x = monitor && kept ? kept.x : free.x + Math.trunc((free.width - width) / 2)
  const y = monitor && kept ? kept.y : free.y + Math.trunc((free.height - height) / 2)
  // The origin of a second display is not necessarily at its own scale.
  return {
    x: origin.x + Math.round((x - free.x) / scale), y: origin.y + Math.round((y - free.y) / scale),
    width: Math.round(width / scale), height: Math.round(height / scale),
  }
}

// On a fractional scale Chromium answers with other numbers than it was given. Taken for a move, they would make the window
// wander and grow with each start. It rounds on the way there and on the way back, so up to two units keep what was there.
// `first` is what it opened with: a window manager can name another place for a moment before it puts the window where it was asked.
export function noted(kept: Kept, seen: Rectangle, scale: number, first: Rectangle = kept): Kept {
  const least = Number.isInteger(scale) ? 0 : 2, corner = Math.ceil(least * scale)
  const either = (of: keyof Rectangle, most: number) =>
    [first[of], kept[of]].find(old => Math.abs(seen[of] - old) <= most) ?? seen[of]
  return { ...kept, x: either('x', corner), y: either('y', corner), width: either('width', least), height: either('height', least) }
}

function monitor(screen: Screen, display: Display): Monitor {
  const { workArea: origin, scaleFactor: scale } = display
  const at = process.platform === 'darwin' ? { x: Math.round(origin.x * scale), y: Math.round(origin.y * scale) }
    : screen.dipToScreenPoint(origin)
  const free = { ...at, width: Math.round(origin.width * scale), height: Math.round(origin.height * scale) }
  return { origin, free, scale }
}

function corner(r: Point, { free, origin, scale }: Monitor) {
  return { x: free.x + Math.round((r.x - origin.x) * scale), y: free.y + Math.round((r.y - origin.y) * scale) }
}

// Keep the size of the last chat and leave both title bars in reach. A drag puts the title under the pointer.
export function nextChat(screen: Screen, wayland: boolean, from: Rectangle, last: Kept | null | undefined, mouse: boolean): Kept {
  const width = last ? Math.max(640, last.width) : 900, height = last?.height ?? 780
  const size = { width, height, maximised: false }
  if (wayland) return { ...size, x: 0, y: 0 }
  if (mouse) {
    const p = screen.getCursorScreenPoint()
    return { ...size, ...corner({ x: p.x - 120, y: p.y - 20 }, monitor(screen, screen.getDisplayNearestPoint(p))) }
  }
  const here = monitor(screen, screen.getDisplayMatching(from))
  const step = Math.trunc(40 * here.scale)
  if (last) return { ...size, x: last.x + step, y: last.y + step }
  return { ...size, ...corner({ x: from.x + Math.max(40, from.width - width - 40), y: from.y + 40 }, here) }
}

export function place(screen: Screen, wayland: boolean, old?: Kept, test?: Point) {
  const main = screen.getPrimaryDisplay()
  // Wayland places the window. Keep the old X11 corner for another session.
  const bounds = wayland ? {
    width: Math.min(main.workAreaSize.width, Math.max(smallest.minWidth, Math.round(old?.width ?? 1360))),
    height: Math.min(main.workAreaSize.height, Math.max(smallest.minHeight, Math.round(old?.height ?? 860))),
  } : { ...open(old, monitor(screen, main), screen.getAllDisplays().map(d => monitor(screen, d))), ...test }
  const large = !test && !!old?.maximised
  const first: Kept = { x: old?.x ?? 0, y: old?.y ?? 0, width: bounds.width, height: bounds.height, maximised: large }
  let kept = { ...first }
  let left = 0, top = 0

  // window.json records GetWindowRect and the client size. Electron leaves the resize border out of its
  // bounds. Measure the difference before showing the window, at the scale of its own display.
  function align(win: BrowserWindow, outer: unknown) {
    if (process.platform !== 'win32' || !outer || typeof outer !== 'object' || !('x' in bounds)) return
    const p = outer as Point, r = win.getBounds()
    if (!Number.isInteger(p.x) || !Number.isInteger(p.y)) return
    left = r.x - p.x
    top = r.y - p.y
    if (left || top) win.setBounds({ ...bounds, x: bounds.x + left, y: bounds.y + top })
  }

  function remember(win: BrowserWindow, save: (kept: Kept) => void, change?: (kept: Kept) => void) {
    const moved = () => {
      if (win.isDestroyed() || win.isMinimized() || win.isFullScreen()) return
      const maximised = win.isMaximized()
      if (wayland) {
        if (!maximised) [kept.width, kept.height] = win.getContentSize()
        kept.maximised = maximised
        change?.(kept)
        return
      }
      const r = win.getBounds(), here = monitor(screen, screen.getDisplayMatching(r))
      if (maximised) {
        // Keep the size to restore, but move its corner if maximised on another screen.
        kept = noted({ ...kept, maximised }, { ...kept, ...corner(open(kept, here, [here]), here) }, here.scale, first)
      } else {
        const [width, height] = win.getContentSize()
        kept = noted({ ...kept, maximised }, { ...corner({ x: r.x - left, y: r.y - top }, here), width, height }, here.scale, first)
      }
      change?.(kept)
    }
    moved()
    const keep = () => save(kept)
    win.on('move', moved)
    win.on('resize', moved)
    win.on('maximize', moved)
    win.on('unmaximize', moved)
    win.on('blur', keep)
    win.on('close', keep)
    return keep
  }
  const size = () => ({ width: kept.width, height: kept.height })
  return { bounds, large, align, remember, size }
}
