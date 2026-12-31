// Only a copy with the speech program asks, after the first screen.
import { readFile } from 'node:fs/promises'
import { cpus } from 'node:os'
import { join } from 'node:path'
import { answer } from './process.ts'
import { read, replace } from './save.ts'

export function capable(features: string) {
  const flags = new Set(features.toLowerCase().split(/\s+/))
  return ['avx2', 'fma', 'f16c', 'bmi2'].every(name => flags.has(name) || flags.has(name + '.0'))
}

export async function processor(profile: string) {
  if (process.arch !== 'x64') return true
  if (process.platform === 'linux') {
    const info = await readFile('/proc/cpuinfo', 'utf8')
    return capable(/^flags\s*:\s*(.+)$/m.exec(info)?.[1] ?? '')
  }
  if (process.platform === 'darwin') {
    return capable(await answer('/usr/sbin/sysctl', ['-n', 'machdep.cpu.features', 'machdep.cpu.leaf7_features']))
  }
  // Windows has one test for AVX2. These processors also have FMA, F16C and BMI2.
  const file = join(profile, 'Jetto.processor'), name = cpus()[0]?.model
  const kept = read(file)?.toString()
  if (name && (kept === name + '\nyes' || kept === name + '\nno')) return kept.endsWith('yes')
  const shell = join(process.env.SystemRoot!, 'System32/WindowsPowerShell/v1.0/powershell.exe')
  const code = `Add-Type -Namespace Jetto -Name Processor -MemberDefinition '[System.Runtime.InteropServices.DllImport("kernel32.dll")] public static extern bool IsProcessorFeaturePresent(uint feature);'
[Jetto.Processor]::IsProcessorFeaturePresent(40)`
  // PowerShell needs the quotes in the declaration intact. The first Add-Type can take seconds.
  const encoded = Buffer.from(code, 'utf16le').toString('base64')
  const result = await answer(shell, ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded], undefined, 30_000)
  if (name && (result === 'True' || result === 'False')) replace(file, name + (result === 'True' ? '\nyes' : '\nno'))
  return result === 'True'
}
