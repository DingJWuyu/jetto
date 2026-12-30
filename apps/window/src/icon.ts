// The order and format in appicon.bin are shared with appicon.ts and the Tauri window.
import { read } from './save.ts'

export const sizes = [16, 20, 24, 32, 48, 64, 256]
const set = sizes.reduce((n, size) => n + 4 * size * size, 0)
export const bytes = 2 * set

export function fit(want: number) {
  return sizes.find(side => side >= want) ?? 256
}

export function saved(file: string) {
  const both = read(file, bytes)
  if (both?.length === bytes) return both
}

export function picture(both: Uint8Array, light: boolean, size: number) {
  let at = light ? set : 0
  for (const side of sizes) {
    const next = at + 4 * side * side
    if (size === side && both.length >= next) return both.subarray(at, next)
    at = next
  }
  throw new Error('The icon has the wrong size.')
}

// Chromium reads premultiplied BGRA. On a Mac the extra transparent margin belongs to the Dock, not the drawing.
export function bitmap(rgba: Uint8Array, size: number, edge: number) {
  const side = size + 2 * edge, pixels = Buffer.alloc(4 * side * side)
  for (let y = 0, i = 0; y < size; y++) {
    let to = 4 * ((y + edge) * side + edge)
    for (let x = 0; x < size; x++, i += 4) {
      const a = rgba[i + 3]
      pixels[to++] = rgba[i + 2] * a / 255
      pixels[to++] = rgba[i + 1] * a / 255
      pixels[to++] = rgba[i] * a / 255
      pixels[to++] = a
    }
  }
  return { pixels, width: side, height: side }
}

// Electron asks Windows for both system sizes only when given an .ico file. A bitmap would give both the same image.
// Each directory entry points to a bottom-up BGRA picture followed by the old one-bit mask.
export function ico(both: Uint8Array, light: boolean) {
  const header = Buffer.alloc(6 + sizes.length * 16)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(sizes.length, 4)
  let offset = header.length
  const pictures = sizes.map((size, index) => {
    const rgba = picture(both, light, size), mask = Math.ceil(size / 32) * 4 * size
    const entry = Buffer.alloc(40 + rgba.length + mask), at = 6 + 16 * index
    header[at] = header[at + 1] = size % 256
    header.writeUInt16LE(1, at + 4)
    header.writeUInt16LE(32, at + 6)
    header.writeUInt32LE(entry.length, at + 8)
    header.writeUInt32LE(offset, at + 12)
    offset += entry.length
    entry.writeUInt32LE(40, 0)
    entry.writeUInt32LE(size, 4)
    entry.writeUInt32LE(size * 2, 8)
    entry.writeUInt16LE(1, 12)
    entry.writeUInt16LE(32, 14)
    entry.writeUInt32LE(rgba.length + mask, 20)
    for (let y = size - 1, to = 40; y >= 0; y--) {
      let i = 4 * y * size
      for (let x = 0; x < size; x++, i += 4) {
        entry[to++] = rgba[i + 2]
        entry[to++] = rgba[i + 1]
        entry[to++] = rgba[i]
        entry[to++] = rgba[i + 3]
      }
    }
    return entry
  })
  return Buffer.concat([header, ...pictures])
}
