// Read the desktop from before the process starts until well after the composer is visible.
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { area, scale } from '../window/desktop.mjs'
import { assert, fact, hosted, str } from './lib.mjs'

const out = process.env.E2E_OUT ?? join(import.meta.dirname, 'out')
function check(file, theme) {
  const { count, maxGapMs, before, changes } = JSON.parse(readFileSync(file))
  assert.ok(count && changes.length, 'the desktop changed')
  const brightness = c => ((c >> 16) + (c >> 8 & 255) + (c & 255)) / 3
  const light = theme === 'light'
  for (const [ms, colors] of changes) {
    // A shadow or an animation over the wallpaper is not a blank window.
    const wrong = colors.filter((c, i) => Math.abs(brightness(c) - brightness(before[i])) > 8 &&
      (light ? brightness(c) < 90 : brightness(c) > 165))
    assert.ok(wrong.length < 5, 'Wrong ' + theme + ' frame at ' + ms + ' ms: ' + colors.map(c => c.toString(16)).join(' '))
  }
  const last = changes.at(-1)[1]
  assert.ok(last.filter(c => light ? brightness(c) > 200 : brightness(c) < 70).length >= 6, 'the chosen background is on screen')
  fact(`${theme} had ${count} desktop samples, ${changes.length} changes and a longest interval of ${maxGapMs} ms.`)
}

async function record(name, x, y, width, scale) {
  assert.ok(hosted, 'The recorder needs a disposable desktop')
  mkdirSync(out, { recursive: true })
  const file = join(out, 'First frames ' + name + '.json')
  const reader = spawn('python', ['-I', join(import.meta.dirname, '../window/frames.py'), file,
    ...[x, y, width].map(n => String(Math.round(n))), String(scale)], { stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true })
  const exited = once(reader, 'exit')
  const ready = await Promise.race([once(reader.stdout, 'data'), exited])
  assert.equal(String(ready[0]).trim(), 'ready', 'the desktop reader started')
  return async () => {
    reader.stdin.end()
    assert.equal((await exited)[0], 0, 'the desktop reader finished')
    return file
  }
}

async function visible(t, stamp) {
  await t.wait(() => t.w.outside().slice(stamp).includes('Window shown.'), 'the new window')
  await t.until('document.activeElement.matches(".start textarea")', 'the new composer')
  await t.run(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))))
  return t.run('document.documentElement.dataset.theme')
}

async function sample(t, name) {
  const [x, y, w, h] = await area(t), k = await scale(t)
  const stamp = t.w.outside().length
  let stop, theme, file
  try {
    await t.w.again({ close: true, before: async () => {
      stop = await record(name, x + w * .12, y + h * .21, w * .76, k)
    } })
    theme = await visible(t, stamp)
    assert.deepEqual(await area(t), [x, y, w, h])
  } finally { file = await stop?.() }
  check(file, theme)
  return theme
}

// Programs of the desktop that answer as another desktop would.
function stand(top, answers) {
  const bin = join(top, 'stand-in')
  mkdirSync(bin)
  for (const [name, answer] of Object.entries(answers)) writeFileSync(join(bin, name), `#!/bin/sh\necho "${answer}"\n`, { mode: 0o755 })
  return { PATH: bin + ':' + process.env.PATH }
}

const seed = ({ data }) => writeFileSync(join(data, 'window.json'), str({ x: 70, y: 92, width: 820, height: 500, maximised: false }))
let stop
export default [
  ['The first frames on the desktop follow the system', async t => {
    let theme, file
    try { theme = await visible(t, 0) } finally { file = await stop() }
    check(file, theme)
    assert.equal(await t.run('matchMedia("(prefers-color-scheme: light)").matches'), theme === 'light')
  }, { env: { JETTO_POS: undefined }, seed: async dirs => {
    seed(dirs)
    stop = await record('system', 175, 197, 610, 1)
  } }],
  ...['light', 'dark'].map(theme => {
    const system = theme === 'dark' ? 'light' : 'dark'
    return ['The first frames stay ' + theme + ' on a ' + system + ' system', async t => {
      await t.wait(() => t.w.outside().includes('Window shown.'), 'the ordinary start')
      await t.key(',', { ctrl: true })
      await t.click('.skin', theme === 'light' ? 'Light' : 'Dark')
      await t.until(`document.documentElement.dataset.theme === "${theme}"`, 'the chosen colours')
      await t.key('Escape')
      await t.until('!!document.querySelector(".start textarea")', 'the new chat')
      assert.equal(await sample(t, theme), theme)
      assert.ok(await t.run(`matchMedia('(prefers-color-scheme: ${system})').matches`), 'the system differs')
    }, { seed, env: { JETTO_POS: undefined, JETTO_TEST_THEME: system, GTK_THEME: system === 'light' ? 'Adwaita' : 'Adwaita:dark' } }]
  }),
  ...(process.platform === 'linux' ? [
    ['The first frames are dark when only the portal of the desktop says so', async t => {
      await visible(t, 0)
      assert.equal(await sample(t, 'portal'), 'dark')
    }, { env: { JETTO_POS: undefined }, seed: dirs => { seed(dirs); return stand(dirs.top, { gsettings: "'default'", gdbus: '(<<uint32 1>>,)' }) } }],

    ['Match system finds the colours of the desktop again after another choice', async t => {
      const choose = async (label, theme) => {
        await t.key(',', { ctrl: true })
        await t.click('.skin', label)
        await t.until(`document.documentElement.dataset.theme === '${theme}'`, label)
      }
      assert.equal(await visible(t, 0), 'light')
      await choose('Dark', 'dark')
      await t.w.again({ close: true })
      await t.until('document.documentElement.dataset.theme === "dark"', 'the choice after a new start')
      await choose('Match system', 'light')
      assert.ok(await t.run('matchMedia("(prefers-color-scheme: light)").matches'))
    }, { env: { JETTO_POS: undefined }, seed: dirs => { seed(dirs); return stand(dirs.top, { gsettings: '', gdbus: '' }) } }],
  ] : []),
]
