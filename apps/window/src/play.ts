// In front the page asks for one sound for the whole group of messages. Use the user's system sound.
import { basename, join } from 'node:path'
import { start } from './process.ts'
import { trace } from './test.ts'

export const sound = 'message-new-instant'
const audio = '/usr/share/sounds/freedesktop/stereo/' + sound + '.oga'
const linux: [string, string[]][] = [['canberra-gtk-play', ['--id', sound]], ['pw-play', [audio]], ['paplay', [audio]]]

// Keep the path in PowerShell as data. A missing or empty registry value means silence.
const script = String.raw`$file = [Microsoft.Win32.Registry]::GetValue('HKEY_CURRENT_USER\AppEvents\Schemes\Apps\.Default\Notification.Default\.Current', '', '')
if ($file -and [IO.File]::Exists($file)) {
  $player = [System.Media.SoundPlayer]::new($file)
  $player.Load()
  $player.PlaySync()
}`

function run(program: string, args: string[]) {
  return new Promise<boolean>(resolve => {
    const child = start(program, args, { stdio: 'ignore' })
    child.once('error', () => resolve(false))
    child.once('close', code => resolve(code === 0))
  })
}

export async function play(offscreen: boolean, beep: () => void) {
  if (process.platform === 'darwin') {
    if (offscreen) trace('Would play the Mac alert.')
    else beep()
    return
  }
  const programs: [string, string[]][] = process.platform === 'win32' ? [
    [join(process.env.SystemRoot!, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
      ['-NoProfile', '-NonInteractive', '-Command', script]],
  ] : linux
  if (offscreen) {
    trace('Sound programs ' + JSON.stringify(programs.map(([program, args]) => [basename(program), ...args])))
    return
  }
  for (const [program, args] of programs) if (await run(program, args)) return
}
