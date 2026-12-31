import assert from 'node:assert/strict'
import type { WebContents } from 'electron'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { last, remember } from '../src/tab/last.ts'

test('a page keeps its last place when the picture is late, empty or refused', async t => {
  const top = mkdtempSync(join(tmpdir(), 'jetto-last-'))
  t.after(() => rmSync(top, { recursive: true }))
  let url = 'http://localhost:3000/cart', y = 0, shots: (() => unknown)[] = []
  const shot = (text: string) => () => ({ isEmpty: () => !text, toJPEG: () => Buffer.from(text) })
  const page = {
    isDestroyed: () => false, getURL: () => url,
    mainFrame: { executeJavaScript: async () => [0, y] },
    capturePage: async () => shots.shift()?.(),
  } as unknown as WebContents
  const rest = async (at: number, ...next: typeof shots) => {
    y = at
    shots = next
    await remember(top, 'T', page, { now: () => ({ url, file: null, title: 'Cart', error: null }) } as never, () => true)
    const { scroll, picture } = last(top, 'T') ?? {}
    return [scroll?.[1], picture && Buffer.from(picture.split(',')[1], 'base64').toString()]
  }
  const refused = () => { throw new Error('UnknownVizError') }, never = () => new Promise(() => {})

  assert.deepEqual(await rest(100, shot(''), refused, shot('')), [undefined, undefined])
  assert.deepEqual(await rest(510, shot('first')), [510, 'first'])
  assert.deepEqual(await rest(730, shot(''), shot('second')), [730, 'second'])
  assert.deepEqual(await rest(740, refused, refused, refused), [740, 'second'])
  assert.deepEqual(await rest(750, never, shot('third')), [750, 'third'])
  // The picture of another address says nothing about this one.
  url = 'http://localhost:3000/next'
  assert.deepEqual(await rest(20, refused, refused, refused), [750, 'third'])
})
