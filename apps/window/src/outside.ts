// JETTO_POS keeps the system desktop untouched. These are the same lines as the Tauri window wrote.
import { appendFileSync, lstatSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { soundLabels, type SoundChoices } from '../../../ui/src/sound-choices.ts'
import { Refusal } from './contract.ts'
import { read } from './save.ts'

// The old one-byte switch and incomplete choices leave this alert silent, as in sounds.rs.
function traySound(data: string) {
  try {
    const file = join(data, 'notification-sounds'), size = lstatSync(file).size
    const bytes = size <= 1024 && read(file, size)
    if (!bytes) return false
    const s: SoundChoices = JSON.parse(bytes.toString())
    const keys = Object.keys(soundLabels) as (keyof typeof soundLabels)[]
    return Number.isInteger(s.revision) && s.revision > 0 && s.revision <= 0xffffffff &&
      Object.keys(s).length === keys.length + 2 && keys.every(k => typeof s[k] === 'boolean') &&
      s.enabled === true && s.tray
  } catch { return false }
}

export function trayToast(data: string) {
  const line = 'Jetto keeps running in the tray, so agents can go on. To end it, choose Quit there.'
  const audio = traySound(data) ? '' : '<audio silent="true"/>'
  return '<toast launch="open|"><visual><binding template="ToastGeneric"><text>Jetto</text><text>' +
    line + '</text></binding></visual>' + audio + '</toast>'
}

export function outside(data: string, offscreen: boolean) {
  function seen(line: string) {
    if (!offscreen) return false
    try { appendFileSync(join(data, 'outside.txt'), line + '\n', { mode: 0o600 }) }
    catch (e) { throw new Refusal("Jetto can't write in its own folder.", e) }
    return true
  }

  function note(line: string) {
    try { seen(line) } catch { /* The data folder is no longer writable. */ }
  }

  function firstClose() {
    try { writeFileSync(join(data, 'closed.once'), '', { flag: 'wx', mode: 0o600 }) }
    catch { return }
    note('still here')
    if (offscreen && process.platform === 'win32') note('tray ' + trayToast(data))
  }

  return { seen, note, firstClose }
}
