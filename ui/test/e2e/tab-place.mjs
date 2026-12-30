// A screenshot of the interface alone leaves a hole where the native view is.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { area, desktop, mac, scale } from '../window/desktop.mjs'
import { assert, fact, shop, str } from './lib.mjs'
import { answered, readPng, share, still } from './things.mjs'
import { loaded, openTab, visit } from './tab.mjs'
import { cover, reopen } from './tab-rest.mjs'

const out = process.env.E2E_OUT ?? join(import.meta.dirname, 'out')
const wayland = process.platform === 'linux' && !process.env.DISPLAY && !!process.env.WAYLAND_DISPLAY
const first = [28, 107, 120], second = [118, 71, 163]
const website = '<!doctype html><style>body{margin:0;background:#1c6b78}</style><h1 hidden>Cart</h1>'

async function placed(t, page) {
  await t.until('!document.querySelector(".toast,.web-i")', 'the live page in front')
  await t.run(async () => {
    await Promise.allSettled(document.getAnimations().filter(a => a.effect.getComputedTiming().iterations < Infinity).map(a => a.finished))
    await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done())))
  })
  const rect = await t.run(() => {
    const r = document.querySelector('.web-v').getBoundingClientRect()
    return [r.left, r.top, r.right, r.bottom].map(n => Math.round(n * devicePixelRatio))
  })
  const k = await scale(t)
  await t.wait(async () => {
    const line = [...t.w.outside().matchAll(/^Browser bounds (.+) at (.+)$/gm)].at(-1)
    if (!line || Math.abs(Number(line[2]) - k) > .001) return false
    const { x, y, width, height } = JSON.parse(line[1])
    if (![x, y, x + width, y + height].every((n, i) => Math.abs(n * k - rect[i]) <= 1)) return false
    return page.run((w, h) => Math.abs(innerWidth - w) <= 1 && Math.abs(innerHeight - h) <= 1, width, height)
  }, 'the four edges of the page at ' + str(rect) + ' at scale ' + k)
  return rect
}

// Find all four edges by colour on the real desktop, allowing a pixel for rounding.
function edges(png, colour) {
  const same = (x, y) => png.at(x, y).every((v, i) => Math.abs(v - colour[i]) <= 26)
  let x = -1, y = -1
  for (let j = 0; j < png.h && x < 0; j += 4) for (let i = 0; i < png.w; i += 4) {
    if (same(i, j) && share(png, [i, j, 40, 40], colour) > .98) { x = i; y = j; break }
  }
  if (x < 0) return []
  while (x > 0 && same(x - 1, y + 20)) x--
  while (y > 0 && same(x + 20, y - 1)) y--
  let right = x, bottom = y
  while (right < png.w && same(right, y + 20)) right++
  while (bottom < png.h && same(x + 20, bottom)) bottom++
  return [x, y, right, bottom]
}

async function picture(t, name, rect, colour) {
  const path = join(out, 'Tab ' + name + '.png'), k = await scale(t), box = await area(t)
  mkdirSync(out, { recursive: true })
  const menu = !colour && await t.run(() => {
    const r = document.querySelector('.web-m').getBoundingClientRect()
    return [r.left + 10, r.top + 15, r.width - 20, 55].map(n => Math.round(n * devicePixelRatio))
  })
  let actual
  await t.wait(() => {
    desktop('python', '-I', join(import.meta.dirname, '../window/strip.py'), path, ...box, k, 'page')
    const png = readPng(readFileSync(path))
    if (menu) return share(png, menu, first) < .01 && share(png, [rect[0] + 10, rect[1] + 20, 60, 80], first) > .9
    actual = edges(png, colour)
    return actual.length && actual.every((v, i) => Math.abs(v - rect[i]) <= 1)
  }, 'the desktop picture of ' + name + ' at ' + str(rect))
  if (actual) fact(name + ' shows ' + str(actual) + ' for the panel at ' + str(rect) + '.')
}

async function check(t, page, name) {
  const rect = await placed(t, page)
  if (!wayland) await picture(t, name + ' before', rect, first)
  const back = await cover(t, page)
  if (wayland) await t.shot('Weston under the menu')
  else await picture(t, name + ' menu', rect)
  await back()
  assert.deepEqual(await placed(t, page), rect)
  assert.equal(await page.run('getComputedStyle(document.body).backgroundColor'), 'rgb(118, 71, 163)')
  if (!wayland) await picture(t, name + ' after', rect, second)
  await page.run('document.body.style.background = ""')
}

export default [
  ['The four edges of the browser tab and the menu above it', async t => {
    await t.folder(shop(join(t.top, 'shop')), 'shop')
    await t.say('say: Ready.')
    await answered(t, /Ready\./, 1)
    await still(t)
    const { task } = await openTab(t)
    let page = await visit(t)
    await check(t, page, 'native')
    if (!mac && !wayland) for (const k of [1.25, 1.5]) {
      page.close()
      await t.w.again({ close: true, args: ['--force-device-scale-factor=' + k] })
      await reopen(t, task)
      assert.equal(await scale(t), k)
      page = await t.w.page(x => x.url === t.w.at + '/cart')
      await loaded(t, page, '/cart')
      await check(t, page, k * 100 + '%')
    }
    await t.key('=', { ctrl: true })
    await t.until('Number(localStorage.getItem("zoom")) === 1.1', 'the larger interface')
    await check(t, page, 'Jetto at 110%')
    page.close()
  }, {
    env: { JETTO_POS: undefined }, web: () => website,
    seed: ({ data }) => writeFileSync(join(data, 'window.json'), str({ x: 25, y: 25, width: 620, height: 450, maximised: false })),
  }],
]
