import assert from 'node:assert/strict'
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { dictionaries, languages } from '../src/spelling.ts'

test('the whole language wins, then its first part, in the order of the user', () => {
  const lists = ['en-US', 'en-GB', 'de', 'fr-FR']
  assert.deepEqual(languages(['en-gb', 'de-AT', 'fr-CA', 'en-GB', 'de-DE'], lists), ['en-GB', 'de', 'fr-FR'])
  assert.deepEqual(languages(['en', 'zz-ZZ', 'de'], lists), ['en-US', 'de'])
  assert.deepEqual(languages(['zz-ZZ'], lists), [])
  assert.deepEqual(languages([], lists), [])
})

test('moving the program replaces just the dictionary link, even when the old mount has gone', t => {
  const profile = mkdtempSync(join(tmpdir(), 'jetto-spelling-'))
  t.after(() => rmSync(profile, { recursive: true, force: true }))
  const link = join(profile, 'Dictionaries')
  const resource = (name: string) => {
    const path = join(profile, name), folder = join(path, 'dictionaries')
    mkdirSync(folder, { recursive: true })
    writeFileSync(join(folder, 'LICENSE'), name)
    return path
  }
  mkdirSync(link)
  writeFileSync(join(link, 'old'), 'keep')
  const first = resource('first'), next = resource('second')
  assert.ok(dictionaries(profile, first))
  assert.equal(readFileSync(link + '.saved/old', 'utf8'), 'keep')
  assert.ok(lstatSync(link).isSymbolicLink())
  assert.equal(realpathSync(link), realpathSync(join(first, 'dictionaries')))
  assert.ok(dictionaries(profile, first))
  assert.ok(dictionaries(profile, next))
  assert.equal(readFileSync(join(first, 'dictionaries/LICENSE'), 'utf8'), 'first')
  assert.equal(readFileSync(join(link, 'LICENSE'), 'utf8'), 'second')
  rmSync(next, { recursive: true })
  assert.ok(dictionaries(profile, first))
  assert.equal(readFileSync(join(link, 'LICENSE'), 'utf8'), 'first')
  assert.ok(!dictionaries(profile, next))
})
