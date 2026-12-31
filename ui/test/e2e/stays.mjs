// Nothing of the window goes away for a moment between Enter on a first message and the first word of the answer.
import { join } from 'node:path'
import { gaps, said } from '../gaps.mjs'
import { assert, shop, sleep } from './lib.mjs'

const OUT = process.env.E2E_OUT ?? join(import.meta.dirname, 'out')

export default [
  ['the box, its buttons and the sidebar stay after a first message', async (t) => {
    const { begin, end } = gaps({ run: t.run, shot: async (f) => { await t.w.shot(f) } }, OUT)
    const first = async (name, text, tries = 3) => {
      await t.say(text, { send: false }); await begin(); await t.key('Enter')
      await t.until(`[...document.querySelectorAll('[data-chat] .say')].some((e) => e.innerText.trim())`, 'the first word of the answer', 60_000); await sleep(500)
      let r
      try { r = await end(name) } catch (e) {
        // A Mac of GitHub sometimes draws three frames a second for a while.
        if (!e.slow || tries === 1) throw e
        console.log(`     ${e.message}. Once more.`)
        await fresh(); return first(name, text, tries - 1)
      }
      assert.equal(r.long.length, 0, said(r))
      console.log(`     ${name}: ${r.frames} frames in ${r.ms} ms, the longest something was away is ${r.most} ms`)
    }
    const fresh = async () => {
      const turns = (type) => t.events().filter((e) => e.type === type).length
      await t.wait(() => turns('turn.done') > 0 && turns('turn.done') === turns('turn.started'), 'the end of that answer', 60_000)
      await t.click('aside[aria-label=Tasks] .nav', 'New task'); await t.until(`!!document.querySelector('.start .box textarea')`, 'New task')
    }
    // The very first one, without a folder. The agent starts for it.
    await t.until(`!!document.querySelector('.start .box textarea') && document.querySelectorAll('.fr').length > 0`, 'the start screen')
    await first('without a folder', 'hello there')
    await fresh()
    await t.folder(shop(join(t.top, 'shop')), 'shop'); await first('in a project', 'fix the total')
  // The pretend agent works at the speed of a real one.
  }, { env: { JETTO_FAKE_SPEED: '1' } }],
]
