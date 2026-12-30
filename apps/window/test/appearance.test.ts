import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { appearance } from '../src/appearance.ts'

test('an explicit colour survives a different system colour and matching the system forgets it', t => {
  const profile = mkdtempSync(join(tmpdir(), 'jetto-colour-'))
  t.after(() => rmSync(profile, { recursive: true, force: true }))
  const first = appearance(profile)
  assert.equal(first.dark(false), false)
  assert.equal(first.dark(true), true)
  first.remember('dark')
  assert.equal(appearance(profile).dark(false), true)
  first.remember('light')
  assert.equal(appearance(profile).dark(true), false)
  first.remember('system')
  assert.equal(appearance(profile).dark(true), true)
  writeFileSync(join(profile, 'Jetto.theme'), 'invalid')
  assert.equal(appearance(profile).dark(false), false)
  assert.equal(appearance(profile).dark(true), true)
})
