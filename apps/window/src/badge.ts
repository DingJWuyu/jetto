// The 3 by 5 digits and the positions of their pixels match news.rs.
const digits = [0x7b6f, 0x2c97, 0x73e7, 0x73cf, 0x5bc9, 0x79cf, 0x79ef, 0x7249, 0x7bef, 0x7bcf]

// NativeImage uses premultiplied BGRA. The new pixels are all opaque.
// The circle fills a Windows overlay. On the tray icon it goes in the lower right corner.
export function badge(n: number, size: number, icon?: Uint8Array) {
  const length = 4 * size * size
  const pixels = icon?.length === length ? Buffer.from(icon) : Buffer.alloc(length)
  const d = icon ? Math.floor(size * 5 / 8) : size
  const center = icon ? size - Math.floor(size * 5 / 16) : Math.floor(size / 2)
  const radiusSquared = Math.floor(d * d / 4)
  function put(x: number, y: number, colour: number) {
    if (x >= 0 && y >= 0 && x < size && y < size) pixels.writeUInt32BE(colour, 4 * (y * size + x))
  }
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const dx = 2 * x + 1 - 2 * center, dy = 2 * y + 1 - 2 * center
    if (dx * dx + dy * dy <= 4 * radiusSquared) put(x, y, 0x1c2bc4ff)
  }
  const text = String(Math.min(n, 99)), width = text.length * 4 - 1
  const scale = Math.max(1, Math.floor(Math.min(d * 7 / (10 * width), d * 6 / 50)))
  const left = center - Math.floor(width * scale / 2), top = center - Math.floor(5 * scale / 2)
  for (let i = 0; i < text.length; i++) {
    const bits = digits[Number(text[i])]
    for (let row = 0; row < 5; row++) for (let col = 0; col < 3; col++) {
      if (!(bits & (1 << (14 - row * 3 - col)))) continue
      for (let y = 0; y < scale; y++) for (let x = 0; x < scale; x++) {
        put(left + (i * 4 + col) * scale + x, top + row * scale + y, 0xffffffff)
      }
    }
  }
  return pixels
}
