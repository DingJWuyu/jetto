import type { TestContext } from 'node:test'
import { setImmediate as turn } from 'node:timers/promises'
import { day } from '../src/update-state.ts'

// A date correction and a sleeping computer change the date without ticking the running clock.
export function clocks(t: TestContext) {
  let elapsed = 0, date = 100 * day
  t.mock.timers.enable({ apis: ['setTimeout'] })
  t.mock.method(performance, 'now', () => elapsed)
  t.mock.method(Date, 'now', () => date + elapsed)
  return {
    moveDate(ms: number) { date += ms },
    advance(ms: number) { elapsed += ms; t.mock.timers.tick(ms); return turn() },
  }
}
