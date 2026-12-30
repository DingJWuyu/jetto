import assert from 'node:assert/strict'
import { test } from 'node:test'
import { hours } from '../src/clock.ts'

test('the short time of Windows says 12 or 24, ignoring quoted text', () => {
  for (const f of ['HH:mm', 'H:mm', 'H.mm', "HH' h 'mm", 'tt HH:mm']) assert.equal(hours(f), '24')
  for (const f of ['h:mm tt', 'hh:mm tt', 'tt h:mm', "h:mm 'H'"]) assert.equal(hours(f), '12')
  for (const f of ['', "'h'", "'HH' mm"]) assert.equal(hours(f), null)
})
