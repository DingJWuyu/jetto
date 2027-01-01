// NSIS and the installed jetto-files.txt come from the same list. The uninstaller carries its own copy.
import { readdirSync } from 'node:fs'
import { join, win32 } from 'node:path'

export const inventoryName = 'jetto-files.txt'
const heading = 'Jetto files 1'

// The Tauri window can put these back on its own. Keep their order in step with update/mend.rs.
const original = ['jetto-engine.exe', 'uninstall.exe', 'LICENSE.txt', 'third-party.txt', 'jetto-dictation.exe']

export function filesIn(folder) {
  const files = []
  function visit(dir, prefix) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      // The names also appear in NSIS instructions and in the line-oriented list of an older setup.
      if (!/^[a-zA-Z0-9_-][a-zA-Z0-9_.-]*$/.test(entry.name) || entry.name.includes('..') || entry.name.endsWith('.'))
        throw Error('Unexpected setup file name: ' + entry.name)
      if (entry.isDirectory()) visit(join(dir, entry.name), prefix + entry.name + '\\')
      else if (entry.isFile()) files.push(prefix + entry.name)
      else throw Error('Setup needs a regular file: ' + entry.name)
    }
  }
  visit(folder, '')
  return files.sort()
}

export function payload(files, electron) {
  const rest = new Set(files)
  for (const name of [...original, 'jetto.exe']) {
    if (name !== 'uninstall.exe' && !rest.delete(name)) throw Error('Missing setup file: ' + name)
  }
  if (rest.has('uninstall.exe') || rest.has(inventoryName) || rest.has('installing') || rest.has('copy'))
    throw Error('The build folder contains a name reserved for setup.')
  if (!electron && rest.size) throw Error('Unexpected files in the Tauri setup.')
  if (electron) {
    for (const name of ['resources\\app.asar', 'LICENSE', 'LICENSES.chromium.html']) {
      if (!rest.has(name)) throw Error('Missing Electron file: ' + name)
    }
  }
  const names = [...original, ...rest, ...(electron ? [inventoryName] : []), 'jetto.exe']
  const folders = new Set()
  for (const file of names) {
    for (let dir = win32.dirname(file); dir !== '.'; dir = win32.dirname(dir)) folders.add(dir)
  }

  // Keep the list available if opening a later file interrupts extraction.
  const unpack = names.filter(name => name !== 'jetto.exe' && name !== 'uninstall.exe' && name !== inventoryName)
  if (electron) unpack.unshift(inventoryName)
  // One character per destination, independent of the length of its name.
  const header = [
    ...(electron ? ['!define INVENTORY "' + inventoryName + '"', '!define HEADING "' + heading + '"'] : []),
    `!if ${names.length} >= \${NSIS_MAX_STRLEN}`,
    '  !error "Too many files for the list of checked destinations."',
    '!endif',
    '!macro Each how',
    ...names.flatMap((name, index) => [
      '  StrCpy $R0 "' + name + '"',
      '  StrCpy $WasHere $Accepted 1 ' + index,
      ...(electron ? ['  StrCpy $FromTauri ' + Number(original.includes(name) || name === 'jetto.exe')] : []),
      '  Call ${how}',
    ]),
    '!macroend',
    '!macro IfCurrent label',
    ...names.map(name => '  StrCmp $R0 "' + name + '" ${label}'),
    '!macroend',
    '!macro Folders how',
    ...[...folders].sort().reverse().map(dir => `  !insertmacro \${how} "${dir}"`),
    '!macroend',
    '!macro UnpackFiles',
    ...unpack.map(name => {
      const dir = win32.dirname(name)
      return `  SetOutPath "$Base${dir === '.' ? '' : '\\' + dir}"\n  File "\${FILES}\\${name}"`
    }),
    '  SetOutPath "$Base"',
    '!macroend',
  ].join('\n') + '\n'
  const inventory = electron ? [heading, ...names, ''].join('\r\n') : undefined
  return { header, names, inventory }
}

// These imports would prevent a start on a computer without the Visual C++ runtime.
export function needsVisualCpp(bytes) {
  const runtime = /(?:vcruntime140|msvcp140|vcomp140)[a-z0-9_]*\.dll/i
  for (let start = 0; start < bytes.length; start += 65536) {
    const part = bytes.subarray(start, start + 65536 + 128)
    if (runtime.test(part.toString('latin1')) || runtime.test(part.toString('utf16le')) || runtime.test(part.toString('utf16le', 1))) return true
  }
  return false
}
