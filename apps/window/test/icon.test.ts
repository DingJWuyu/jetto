import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { bitmap, bytes, fit, ico, picture, saved, sizes } from '../src/icon.ts'
import { replace } from '../src/save.ts'

const both = Buffer.concat([0, 100].flatMap(first => [16, 20, 24, 32, 48, 64, 256].map((side, i) =>
  Buffer.alloc(4 * side * side, Buffer.from([first + i, 1, 2, 255])))))

test('each size has the right pixels for each taskbar', () => {
  assert.equal(both.length, bytes)
  for (const light of [true, false]) sizes.forEach((side, i) => {
    const want = Buffer.alloc(4 * side * side, Buffer.from([(light ? 100 : 0) + i, 1, 2, 255]))
    assert.deepEqual(picture(both, light, side), want)
  })
  assert.throws(() => picture(both, false, 17))
  assert.throws(() => picture(Buffer.alloc(0), false, 16))
})

test('only a whole icon comes back from the last time', t => {
  const folder = mkdtempSync(join(tmpdir(), 'jetto-icon-')), file = join(folder, 'appicon.bin')
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  assert.equal(saved(file), undefined)
  for (const n of [bytes / 2, bytes - 1, bytes + 1]) {
    writeFileSync(file, Buffer.alloc(n))
    assert.equal(saved(file), undefined)
  }
  replace(file, both)
  assert.deepEqual(saved(file), both)
})

test('the Windows directory has seven bottom-up images with their own size and mask', () => {
  for (const light of [true, false]) {
    const source = Buffer.from(both)
    picture(source, light, 16)[0] = 199
    const out = ico(source, light)
    assert.deepEqual([...out.subarray(0, 6)], [0, 0, 1, 0, 7, 0])
    let offset = 6 + 16 * 7
    sizes.forEach((size, i) => {
      const at = 6 + 16 * i, len = 40 + 4 * size * size + Math.ceil(size / 32) * 4 * size
      assert.deepEqual([...out.subarray(at, at + 2)], [size % 256, size % 256])
      assert.equal(out.readUInt32LE(at + 12), offset)
      assert.equal(out.readUInt32LE(at + 8), len)
      assert.equal(out.readUInt32LE(offset + 4), size)
      assert.equal(out.readUInt32LE(offset + 8), size * 2)
      assert.deepEqual([...out.subarray(offset + 40, offset + 44)], [2, 1, (light ? 100 : 0) + i, 255])
      if (!i) assert.equal(out[offset + 42 + 4 * size * (size - 1)], 199)
      offset += len
    })
    assert.equal(out.length, offset)
  }
})

test('the Dock has an empty margin, and Chromium gets colours multiplied by alpha', () => {
  const drawing = Buffer.alloc(16, Buffer.from([200, 100, 0, 128]))
  for (const edge of [0, 1]) {
    const { pixels, width, height } = bitmap(drawing, 2, edge)
    assert.equal(width, 2 + 2 * edge)
    assert.equal(height, width)
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4, inside = x >= edge && x < width - edge && y >= edge && y < height - edge
      assert.deepEqual([...pixels.subarray(i, i + 4)], inside ? [0, 50, 100, 128] : [0, 0, 0, 0])
    }
  }
})

test('the tray takes the first size large enough for the display scale', () => {
  assert.deepEqual([16, 17, 28, 40, 65, 400].map(fit), [16, 20, 32, 48, 256, 256])
})
