// A clock can differ from the default for the language. Ask again when the window comes to the front.
import type { SystemPreferences } from 'electron'
import { join } from 'node:path'
import { start } from './process.ts'

export function hours(format: string) {
  // Quoted text in the short time of Windows is literal.
  const codes = format.split("'").filter((_, i) => !(i % 2)).join('')
  return codes.includes('H') ? '24' : codes.includes('h') ? '12' : null
}

function answer(program: string, args: string[]) {
  return new Promise<string>(done => {
    const child = start(program, args, { stdio: ['ignore', 'pipe', 'ignore'], timeout: 3000 })
    let said = ''
    child.stdout!.on('data', bytes => { said += bytes })
    child.on('error', () => done(''))
    child.on('close', code => done(code === 0 ? said.trim() : ''))
  })
}

export async function clock(mac: SystemPreferences) {
  if (process.platform === 'darwin') {
    if (mac.getUserDefault('AppleICUForce24HourTime', 'boolean')) return '24'
    return mac.getUserDefault('AppleICUForce12HourTime', 'boolean') ? '12' : null
  }
  if (process.platform === 'win32') {
    const reg = join(process.env.SystemRoot!, 'System32', 'reg.exe')
    const text = await answer(reg, ['query', 'HKCU\\Control Panel\\International', '/v', 'sShortTime'])
    return hours(/sShortTime\s+REG_SZ\s+([^\r\n]+)/i.exec(text)?.[1] ?? '')
  }
  const setting = await answer('gsettings', ['get', 'org.gnome.desktop.interface', 'clock-format'])
  return setting === "'12h'" ? '12' : setting === "'24h'" ? '24' : null
}
