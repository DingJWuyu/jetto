// A page that comes back finds the desktop as it is. The window is seen here, so this needs a disposable desktop.
import { assert } from './lib.mjs'
import { crash } from './crash.mjs'

export default [
  ['A page that comes back in full screen knows it', async t => {
    await t.wait(() => t.w.outside().includes('Window shown.'), 'the visible window')
    await t.key('F11')
    await t.until('!!document.querySelector(".clock")', 'the clock of full screen')
    await crash(t, 1)
    await t.until('!!document.querySelector(".clock") && !document.querySelector(".lights")', 'the clock after the crash')
    await t.key('F11')
    await t.until('!document.querySelector(".clock")', 'the ordinary bar')
  }, { env: { JETTO_POS: undefined } }],

  ['An engine that answers again is found while the message about it is open', async t => {
    await t.wait(() => t.w.outside().includes('Window shown.'), 'the visible window')
    const [engine] = t.w.engines()
    t.w.pause(engine, 'suspend')
    try {
      await crash(t, 1)
      await t.wait(() => t.w.outside().includes("Jetto's engine doesn't answer."), 'the message', 40_000)
    } finally { t.w.pause(engine, 'resume') }
    // Nobody presses OK.
    await t.until('!!document.querySelector(".start textarea")', 'the interface behind the message')
    assert.deepEqual(t.w.engines(), [engine])
  }, { env: { JETTO_POS: undefined } }],
]
