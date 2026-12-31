// The same program and arguments would play the sound on the real desktop. JETTO_POS keeps the test silent.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { soundLabels } from '../../src/sound-choices.ts'
import { assert, str, windows } from './lib.mjs'

const labels = { enabled: 'Notification sounds', ...soundLabels }
const toggle = key => `.set-general [role=switch][aria-label="${labels[key]}"]`
const checked = (t, key, on) => t.until(`document.querySelector(${str(toggle(key))})?.ariaChecked === "${on}"`, labels[key] + ' is ' + on)
async function change(t, key, on) {
  await t.click(toggle(key))
  await checked(t, key, on)
}
async function settings(t) {
  await t.until('!!document.querySelector(".start textarea")', 'the first message box')
  await t.key(',', { ctrl: true })
  await t.click('button.nav', 'General')
  // The search for editors ends later. Its line then moves the switches below it.
  await t.until('document.querySelector(".set-general")?.innerText.includes("Open files in")', 'General in Settings')
}

const sound = (t, kinds) => t.run(kinds => window.jetto.call('news_sound', { kinds }), kinds)
const played = t => t.w.outside().split('\n').filter(line => /^(Sound programs |Would play the Mac alert\.)/.test(line))

function system(t) {
  const lines = played(t)
  assert.equal(lines.length, 1)
  if (process.platform === 'darwin') return assert.equal(lines[0], 'Would play the Mac alert.')
  const programs = JSON.parse(lines[0].slice('Sound programs '.length))
  if (windows) {
    assert.equal(programs.length, 1)
    const [command] = programs
    assert.deepEqual(command.slice(0, 4), ['powershell.exe', '-NoProfile', '-NonInteractive', '-Command'])
    assert.ok(command[4].includes(String.raw`HKEY_CURRENT_USER\AppEvents\Schemes\Apps\.Default\Notification.Default\.Current`))
    assert.ok(command[4].includes('if ($file -and [IO.File]::Exists($file))'))
    assert.ok(command[4].includes('[System.Media.SoundPlayer]::new($file)'))
    assert.ok(command[4].includes('$player.PlaySync()'))
  } else {
    const file = '/usr/share/sounds/freedesktop/stereo/message-new-instant.oga'
    assert.deepEqual(programs, [['canberra-gtk-play', '--id', 'message-new-instant'], ['pw-play', file], ['paplay', file]])
  }
}

export default [
  ['Notification sounds keep each choice across a restart and play once for a group', async t => {
    const file = join(t.data, 'notification-sounds')
    await settings(t)
    await checked(t, 'enabled', false)
    assert.ok(!existsSync(file))
    await change(t, 'enabled', true)
    for (const key of Object.keys(soundLabels)) await checked(t, key, ['asked', 'done', 'failed'].includes(key))
    await change(t, 'done', false)
    await change(t, 'automation', true)
    await change(t, 'tray', true)
    const saved = { revision: 7, enabled: true, asked: true, done: false, failed: true, automation: true, tray: true }
    assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), saved)
    const stale = await t.run(() => window.jetto.call('notification_sounds', { edit: { key: 'asked', on: false, revision: 6 } })
      .then(() => 'saved', error => error))
    assert.equal(stale, 'Another window changed notification sounds.')
    await change(t, 'enabled', false)
    await sound(t, ['asked', 'done', 'failed', 'automation'])
    assert.deepEqual(played(t), [])
    await t.w.again({ close: true })
    await settings(t)
    await checked(t, 'enabled', false)
    await change(t, 'enabled', true)
    for (const key of Object.keys(soundLabels)) await checked(t, key, saved[key])
    assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), { ...saved, revision: 9 })
    await sound(t, ['done'])
    assert.deepEqual(played(t), [])
    await sound(t, ['asked', 'done', 'failed', 'automation'])
    system(t)
    await t.run(async selector => {
      const section = document.querySelector(selector).closest('section')
      section.scrollIntoView({ block: 'center', behavior: 'instant' })
      await Promise.allSettled(section.getAnimations({ subtree: true }).map(a => a.finished))
    }, toggle('enabled'))
  }],
]
