import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import type { Question } from '../src/quitting.ts'
import { ruleFor, sandbox } from '../src/sandbox.ts'

test('AppArmor names the permanent path exactly, including accents and pattern characters', () => {
  assert.deepEqual(ruleFor('/tmp/My café *{.AppImage'), {
    file: '/etc/apparmor.d/dev.jetto.042e8039',
    text: `abi <abi/4.0>,
include <tunables/global>
profile dev.jetto.042e8039 "/tmp/My café \\*\\{.AppImage" flags=(unconfined) {
  userns,
}
`,
  })
  assert.equal(ruleFor('/opt/Jetto/app/jetto')?.file, '/etc/apparmor.d/dev.jetto.73067c8e')
  assert.ok(ruleFor('/tmp/*?[]{}^@\\/$share')?.text.includes('"/tmp/\\*\\?\\[\\]\\{\\}\\^\\@\\\\/$share"'))
  for (const name of ['Jetto', '/tmp/"', '/tmp/\nJetto', '/tmp/\rJetto', '/tmp/\0', '/tmp/\uFFFD']) assert.equal(ruleFor(name), undefined)
})

function trial(t: TestContext) {
  const profile = mkdtempSync(join(tmpdir(), 'jetto-sandbox-'))
  t.after(() => rmSync(profile, { recursive: true, force: true }))
  const asked: Question[] = [], installed: string[] = [], restarted: string[] = []
  const copy = { path: '/opt/Jetto/app/jetto', launcher: '/opt/Jetto/jetto' }
  const missing = new Set<string>(), quit = { asks() {} }
  const open = (choices: (boolean | undefined)[], path = copy.path, problem?: string) => sandbox(profile,
    { path, launcher: path === copy.path ? copy.launcher : path },
    async q => { asked.push(q); assert.ok(choices.length, 'unexpected question: ' + q.title); return choices.shift() },
    async (program, here) => { quit.asks(); if (here()) restarted.push(program) },
    async rule => { installed.push(rule.file); return problem }, path => !missing.has(path))
  return { open, asked, installed, restarted, file: join(profile, 'sandbox.json'), copy, missing, quit }
}

test('Not now belongs to this path, even with two copies using the same profile', async t => {
  const { open, asked, installed, restarted, file, copy } = trial(t)
  assert.equal(await open([false]).first(), false)
  const image = '/tmp/Jetto.AppImage'
  assert.equal(await open([false], image).first(), false)
  assert.equal(open([]).first(), undefined)
  assert.equal(open([], image).first(), undefined)
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), { [image]: false, [copy.path]: false })
  assert.equal(asked.length, 2)
  assert.deepEqual(asked[0].buttons, ['Allow', 'Not now'])
  assert.deepEqual(installed, [])
  assert.deepEqual(restarted, [])
  writeFileSync(file, 'broken')
  assert.equal(await open([false]).first(), false)
})

test('a blocked copy asks again when its old permission no longer works', async t => {
  const { open, asked, installed } = trial(t)
  assert.equal(await open([true, false]).first(), true)
  assert.equal(await open([false]).first(), false)
  assert.deepEqual(asked[2], asked[0])
  assert.equal(installed.length, 1)
  assert.equal(open([]).first(), undefined)
})

test('a question skipped during Quit leaves no answer for the next start', async t => {
  const { open, file, installed } = trial(t)
  await open([undefined]).first()
  assert(!existsSync(file))
  assert.equal(await open([false]).first(), false)
  assert.deepEqual(installed, [])
})

for (const part of ['path', 'launcher'] as const) {
  test('a missing ' + part + ' stops the password request without saving an answer', async t => {
    const { open, file, asked, installed, missing, copy } = trial(t)
    missing.add(copy[part])
    assert.equal(await open([true, true]).first(), false)
    assert.deepEqual(installed, [])
    assert(!existsSync(file))
    assert.match(asked[1].message, /Open Jetto from its new/)
  })

  test('a missing ' + part + ' after Allow keeps the current window open', async t => {
    const { open, asked, installed, restarted, missing, copy } = trial(t)
    const window = open([true, false, true, true])
    await window.first()
    missing.add(copy[part])
    await window.allow()
    assert.deepEqual(restarted, [])
    assert.equal(installed.length, 1)
    assert.match(asked.at(-1)!.message, /Open Jetto from its new/)
  })

  test('a missing ' + part + ' after the questions of Quit keeps the current window open', async t => {
    const { open, asked, restarted, missing, copy, quit } = trial(t)
    quit.asks = () => { missing.add(copy[part]) }
    assert.equal(await open([true, true, true]).first(), true)
    assert.deepEqual(restarted, [])
    assert.deepEqual(asked.map(q => q.title), ['Protect web pages and files?', 'Restart Jetto?', 'Jetto has moved'])
  })
}

test('Settings hears the state after the open question, not the one before it', async t => {
  const window = trial(t).open([true, false])
  assert.equal(window.allow('state'), false)
  const first = window.first(), state = window.allow('state')
  assert.equal(await state, true)
  assert.equal(await first, true)
  assert.equal(window.allow('state'), true)
})

test('only the first window to show asks', async t => {
  const { open, asked } = trial(t)
  const window = open([true, false])
  const first = window.first()
  assert.equal(window.first(), undefined)
  await first
  assert.equal(window.first(), undefined)
  assert.equal(asked.length, 2)
})

test('a failed password or a missing tool says why once and leaves Settings available', async t => {
  const { open, installed, asked, restarted } = trial(t)
  const path = '/tmp/Jetto.AppImage'
  const first = open([true, true], path, 'The system said no.')
  assert.equal(await first.first(), false)
  assert.equal(asked[1].message, 'The system said no.')
  assert.deepEqual(asked[1].buttons, ['OK'])
  assert.deepEqual(restarted, [])
  const again = open([true, true], path)
  assert.equal(again.first(), undefined)
  assert.equal(await again.allow(), true)
  assert.equal(installed.length, 2)
  assert.deepEqual(restarted, [path])
})

test('one grant and one restart offer even when Settings asks during the first question', async t => {
  const { open, asked, installed, restarted, copy } = trial(t)
  const window = open([true, false, true])
  const first = window.first()
  assert.equal(window.allow(), first)
  assert.equal(await first, true)
  assert.deepEqual(asked[1].buttons, ['Restart now', 'Later'])
  assert.deepEqual(restarted, [])
  assert.equal(await window.allow(), true)
  assert.deepEqual(installed, ['/etc/apparmor.d/dev.jetto.73067c8e'])
  assert.deepEqual(restarted, [copy.launcher])
  assert.equal(asked.length, 3)
})

test('Privacy reads a pending restart without asking for permission or restarting', async t => {
  const { open, asked, installed, restarted } = trial(t)
  const window = open([true, false])
  assert.equal(await window.allow('state'), false)
  assert.equal(asked.length, 0)
  await window.first()
  assert.equal(await window.allow('state'), true)
  assert.equal(asked.length, 2)
  assert.equal(installed.length, 1)
  assert.deepEqual(restarted, [])
  assert.equal(await open([]).allow('state'), false)
})

test('a path with a quotation mark gives directions before asking for a password', async t => {
  const { open, asked, installed } = trial(t)
  assert.equal(await open([true, true], '/tmp/"Jetto"').first(), false)
  assert.match(asked[1].message, /Move Jetto/)
  assert.deepEqual(installed, [])
})
