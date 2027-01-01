// The helper names have to agree in Finder, the property lists and the paths Electron opens.
import { chmodSync, cpSync, lstatSync, readFileSync, readdirSync, readlinkSync, renameSync, writeFileSync } from 'node:fs'
import { isAbsolute, join, relative, sep } from 'node:path'

const roles = ['', 'GPU', 'Plugin', 'Renderer']
const helper = role => 'Jetto Helper' + (role ? ' (' + role + ')' : '')
export const settings = [
  '  <key>LSEnvironment</key><dict><key>MallocNanoZone</key><string>0</string></dict>',
  '  <key>NSSupportsAutomaticGraphicsSwitching</key><true/>',
]

export function plist(values, more) {
  return Buffer.from([
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0"><dict>',
    ...Object.entries(values).map(([k, v]) => '  <key>' + k + '</key><string>' + v + '</string>'),
    ...more, '</dict></plist>', '',
  ].join('\n'))
}

function helperInfo(role) {
  const name = helper(role)
  return plist({
    CFBundleExecutable: name, CFBundleName: name, CFBundleDisplayName: name, CFBundlePackageType: 'APPL',
    CFBundleIdentifier: 'dev.jetto.desktop.helper' + (role ? '.' + role.toLowerCase() : ''),
  }, [...settings, '  <key>LSUIElement</key><true/>'])
}

// cpSync can give newly created directories the permissions of the build process.
export function copyFrameworks(original, to) {
  cpSync(original, to, { recursive: true, verbatimSymlinks: true })
  if (process.platform === 'win32') return
  chmodSync(to, 0o755)
  for (const entry of readdirSync(original, { recursive: true, withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const dir = join(entry.parentPath, entry.name)
    chmodSync(join(to, relative(original, dir)), lstatSync(dir).mode & 0o777)
  }
}

export function prepareFrameworks(original, to) {
  copyFrameworks(original, to)
  for (const role of roles) {
    const name = helper(role), old = name.replace('Jetto', 'Electron')
    const app = join(to, name + '.app'), bin = join(app, 'Contents/MacOS')
    renameSync(join(to, old + '.app'), app)
    renameSync(join(bin, old), join(bin, name))
    writeFileSync(join(app, 'Contents/Info.plist'), helperInfo(role))
  }
}

function inventory(dir) {
  if (!lstatSync(dir).isDirectory()) throw Error('Expected a Frameworks directory.')
  return readdirSync(dir, { recursive: true, withFileTypes: true }).map(e => relative(dir, join(e.parentPath, e.name)))
}

// Use the pinned distribution as the list, including all the libraries and locales. Only the framework binary
// with the fuses set comes from build.ts. Links must still be the very same relative links, even after copying.
export function checkFrameworks({ original, prepared }, to) {
  const names = new Set(inventory(to))
  const plists = new Map(roles.map(role => [join(helper(role) + '.app', 'Contents/Info.plist'), helperInfo(role)]))
  for (const file of inventory(original)) {
    const name = file.split(sep).map(part => part.replace(/^Electron Helper/, 'Jetto Helper')).join(sep)
    const before = join(original, file), after = join(to, name)
    const input = lstatSync(before), kept = names.delete(name) && lstatSync(after)
    // On a Mac a link has permissions of its own, from the umask of who made it. They protect nothing.
    if (!kept || (input.isSymbolicLink() ? !kept.isSymbolicLink() : kept.mode !== input.mode))
      throw Error('Missing framework entry or changed permissions: ' + name)
    if (input.isSymbolicLink()) {
      const link = readlinkSync(before)
      if (isAbsolute(link) || link.split(sep).includes('..') || link !== readlinkSync(after))
        throw Error('Changed framework link: ' + name)
    } else if (!input.isDirectory()) {
      const source = name.endsWith(sep + 'Electron Framework') ? join(prepared, name) : before
      if (!input.isFile() || !(plists.get(name) ?? readFileSync(source)).equals(readFileSync(after)))
        throw Error('Changed framework file: ' + name)
    }
  }
  if (names.size) throw Error('Unexpected framework entry: ' + names.values().next().value)
}
