import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { appearance } from '../src/appearance.ts'
import { desktopScheme } from '../src/process.ts'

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

test('the colour of a desktop comes from its own setting, the portal or GTK, in that order', { skip: process.platform !== 'linux' }, t => {
  // A program inherits the first process.env. Node 24.24 doesn't see another object in its place.
  const become = (env: NodeJS.ProcessEnv) => { for (const name of Object.keys(process.env)) delete process.env[name]; Object.assign(process.env, env) }
  const top = mkdtempSync(join(tmpdir(), 'jetto-desktop-')), env = { ...process.env }
  t.after(() => { become(env); rmSync(top, { recursive: true, force: true }) })
  const says = (program: string, text: string) => writeFileSync(join(top, program), `#!/bin/sh\necho "${text}"\n`, { mode: 0o755 })
  become({ PATH: top, XDG_CONFIG_HOME: top })
  assert.equal(desktopScheme(), undefined)
  for (const [number, theme] of [[0, 'light'], [1, 'dark'], [2, 'light']]) {
    says('gdbus', `(<<uint32 ${number}>>,)`)
    assert.equal(desktopScheme(), theme)
  }
  says('gsettings', "'default'")
  assert.equal(desktopScheme(), 'light')
  says('gsettings', "'prefer-dark'")
  assert.equal(desktopScheme(), 'dark')

  // The user's own choice was GTK's colour at the start. Without a portal only the files of GTK know what the desktop wants.
  rmSync(join(top, 'gsettings'))
  rmSync(join(top, 'gdbus'))
  const back = () => {
    writeFileSync(join(top, 'Jetto.theme'), 'dark')
    const theme = appearance(top)
    theme.gtk()!()
    return theme.remember('system')
  }
  assert.equal(back(), 'light')
  mkdirSync(join(top, 'gtk-3.0'), { recursive: true })
  writeFileSync(join(top, 'gtk-3.0/settings.ini'), '[Settings]\ngtk-theme-name=Breeze-Dark\n')
  assert.equal(back(), 'dark')
  process.env.GTK_THEME = 'Adwaita'
  assert.equal(back(), 'light')
  assert.equal(appearance(top).remember('dark'), undefined)
})
