// A clock can differ from the default for the language. Ask again when the window comes to the front.
import type { SystemPreferences } from 'electron'
import { answer, registry } from './process.ts'

export function hours(format: string) {
  // Quoted text in the short time of Windows is literal.
  const codes = format.split("'").filter((_, i) => !(i % 2)).join('')
  return codes.includes('H') ? '24' : codes.includes('h') ? '12' : null
}

export async function clock(mac: SystemPreferences) {
  if (process.platform === 'darwin') {
    if (mac.getUserDefault('AppleICUForce24HourTime', 'boolean')) return '24'
    return mac.getUserDefault('AppleICUForce12HourTime', 'boolean') ? '12' : null
  }
  if (process.platform === 'win32') return hours(await registry('Control Panel\\International', 'sShortTime'))
  const setting = await answer('gsettings', ['get', 'org.gnome.desktop.interface', 'clock-format'])
  return setting === "'12h'" ? '12' : setting === "'24h'" ? '24' : null
}
