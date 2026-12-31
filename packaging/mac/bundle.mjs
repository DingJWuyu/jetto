// Unsigned local assembly only. Does not build, sign, run or publish the app.
import { chmodSync, copyFileSync, cpSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, rmdirSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { crc32 } from 'node:zlib'
import { OLDEST_MAC } from '../speech.mjs'
import { checkFrameworks, plist, prepareFrameworks, settings } from './frameworks.mjs'
import { macNotices } from './licences.mjs'
import { electronTargets, targets } from './macho.mjs'
import { older } from './oldest.mjs'

const programs = ['jetto', 'jetto-engine', 'jetto-dictation']
const workspace = resolve(import.meta.dirname, '../..')

function directory(path, mode) {
  const info = lstatSync(path)
  if (!info.isDirectory()) throw Error('Expected a directory without a link: ' + basename(path))
  if (process.platform !== 'win32' && mode !== undefined && (info.mode & 0o7777) !== mode)
    throw Error('Unexpected directory permissions: ' + basename(path))
}
function read(path) {
  if (!lstatSync(path).isFile()) throw Error('Expected a regular file: ' + basename(path))
  return readFileSync(path)
}
function text(path) {
  const contents = read(path)
  const decoded = new TextDecoder('utf-8', { fatal: true }).decode(contents)
  if (!decoded.trim() || decoded.includes('\0')) throw Error('Expected non-empty text in ' + basename(path))
  return contents
}

function info(root, minimum, electron = false) {
  const conf = JSON.parse(read(join(root, 'apps/desktop/tauri.conf.json')).toString())
  const manifest = read(join(root, 'Cargo.toml')).toString().replaceAll('\r', '')
  const section = /^\[workspace\.package\]\n([^[]*)/m.exec(manifest)?.[1]
  const version = /^version\s*=\s*"(\d+\.\d+\.\d+)"\s*$/m.exec(section ?? '')?.[1]
  if (!version) throw Error('Expected a three-part workspace version.')
  if (conf.productName !== 'Jetto' || conf.identifier !== 'dev.jetto.desktop')
    throw Error('Check the Jetto product name and bundle identifier.')
  // Only fixed values and validated numeric versions enter this XML.
  const values = {
    CFBundleName: conf.productName, CFBundleDisplayName: conf.productName, CFBundleIdentifier: conf.identifier,
    CFBundleExecutable: programs[0], CFBundlePackageType: 'APPL', CFBundleInfoDictionaryVersion: '6.0',
    CFBundleIconFile: 'Jetto.icns', CFBundleShortVersionString: version, CFBundleVersion: version,
    LSMinimumSystemVersion: minimum,
    // macOS shows this when it asks for the microphone. Without it the app would be ended at that moment.
    NSMicrophoneUsageDescription: 'So you can speak a message instead of typing it. What you say is written down on this Mac.',
    // macOS asks before a program that Jetto starts can read these, also for an agent. A chat without a folder works in Documents.
    ...Object.fromEntries(Object.entries({
      NSDocumentsFolderUsageDescription: 'So agents can work on your projects there. A chat without a folder of its own keeps its files in Documents too.',
      NSDesktopFolderUsageDescription: 'So agents can work on a project that you keep on your desktop.',
      NSDownloadsFolderUsageDescription: 'So agents can work with files that you downloaded.',
      NSRemovableVolumesUsageDescription: 'So agents can work on a project that you keep on this disk.',
      NSNetworkVolumesUsageDescription: 'So agents can work on a project that you keep on this network disk.',
    })),
  }
  if (electron) {
    values.NSPrincipalClass = 'AtomApplication'
    // A website in the browser tab can ask for both. Without these texts macOS ends Jetto as soon as one does.
    values.NSMicrophoneUsageDescription += ' A website in the browser tab can use the microphone when you allow it.'
    values.NSCameraUsageDescription = 'A website in the browser tab can use the camera when you allow it.'
  }
  return plist(values, ['  <key>NSHighResolutionCapable</key><true/>', ...(electron ? settings : [])])
}

// Keep the checked-in 256-pixel PNG unchanged as a single ic08 representation.
function icon(png) {
  if (png.length < 45 || png.toString('hex', 0, 8) !== '89504e470d0a1a0a' ||
    png.toString('ascii', 12, 16) !== 'IHDR' || png.readUInt32BE(8) !== 13 ||
    png.readUInt32BE(16) !== 256 || png.readUInt32BE(20) !== 256) throw Error('Expected a 256 × 256 PNG icon.')
  let data = false, ended = false
  for (let at = 8; at < png.length;) {
    const end = at + 8 + png.readUInt32BE(at)
    if (ended || end + 4 > png.length || crc32(png.subarray(at + 4, end)) !== png.readUInt32BE(end))
      throw Error('Damaged icon.')
    const tag = png.toString('ascii', at + 4, at + 8)
    data ||= tag === 'IDAT'
    ended = tag === 'IEND'
    at = end + 4
  }
  if (!data || !ended) throw Error('Incomplete icon.')
  const head = Buffer.alloc(16)
  head.write('icns')
  head.writeUInt32BE(png.length + 16, 4)
  head.write('ic08', 8)
  head.writeUInt32BE(png.length + 8, 12)
  return Buffer.concat([head, png])
}

// build.ts adds the engine, app.asar and the switches before signing the development copy.
// Start with our own resources so the stock icon, default app and permission requests stay out.
export function prepare(bundle, electron, root = workspace) {
  const contents = join(bundle, 'Contents')
  mkdirSync(join(contents, 'MacOS'), { recursive: true })
  mkdirSync(join(contents, 'Resources'))
  copyFileSync(electron, join(contents, 'MacOS/jetto'))
  prepareFrameworks(resolve(dirname(electron), '../Frameworks'), join(contents, 'Frameworks'))
  writeFileSync(join(contents, 'Info.plist'), info(root, OLDEST_MAC, true))
  writeFileSync(join(contents, 'Resources/Jetto.icns'), icon(read(join(root, 'apps/desktop/icons/icon.png'))))
}

function plan({ root = workspace, bin, out, notices, reviewed, electron = false }) {
  if (reviewed && notices) throw Error('Use --reviewed without --notices.')
  if (basename(out) !== 'Jetto.app') throw Error('Choose a path ending in Jetto.app.')
  directory(bin)
  const contents = join(bin, 'Jetto.app/Contents')
  const code = programs.map(name => read(join(electron && name !== 'jetto-dictation' ? join(contents, 'MacOS') : bin, name)))
  const target = electron ? electronTargets(...code) : targets(...code)
  let credits = text(join(root, 'packaging/notices.txt'))
  const extra = reviewed ? Buffer.from(macNotices(root, target.architectures, undefined, electron)) : notices ? text(notices) : null
  const dist = join(root, 'apps/window/node_modules/electron/dist')
  let frameworks
  if (electron) {
    if (older(OLDEST_MAC, target.minimum)) throw Error('A program needs macOS ' + target.minimum + ', newer than ' + OLDEST_MAC + '.')
    target.minimum = OLDEST_MAC
    if (lstatSync(join(contents, '_CodeSignature'), { throwIfNoEntry: false })) throw Error('Use build.ts --unsigned before packaging.')
    frameworks = { original: join(dist, 'Electron.app/Contents/Frameworks'), prepared: join(contents, 'Frameworks') }
    credits = Buffer.from(credits.toString().split('='.repeat(80) + '\nWebView2 loader,')[0] +
      'Electron and Chromium have their own notices in LICENSE and LICENSES.chromium.html.\n')
  }
  const files = {
    'Info.plist': info(root, target.minimum, electron),
    ...Object.fromEntries(programs.map((name, i) => ['MacOS/' + name, code[i]])),
    'Resources/Jetto.icns': icon(read(join(root, 'apps/desktop/icons/icon.png'))),
    'Resources/LICENSE.txt': text(join(root, 'LICENSE')),
    'Resources/third-party.txt': extra ? Buffer.concat([credits, Buffer.from('\n\n'), extra]) : credits,
    ...(electron && {
      'Resources/app.asar': read(join(contents, 'Resources/app.asar')),
      'Resources/LICENSE': text(join(dist, 'LICENSE')),
      'Resources/LICENSES.chromium.html': text(join(dist, 'LICENSES.chromium.html')),
    }),
  }
  return { files, target, frameworks }
}

const mode = name => name.startsWith('MacOS/') ? 0o755 : 0o644
function verify(out, { files, target, frameworks }, applications = false) {
  function verifyDirectory(dir, names) {
    directory(dir, dir === out && !applications ? 0o700 : 0o755)
    const found = readdirSync(dir)
    if (found.length !== names.length || names.some(name => !found.includes(name)))
      throw Error('Unexpected or missing bundle entries in ' + basename(dir))
  }
  const contents = join(out, 'Contents')
  verifyDirectory(out, ['Contents'])
  verifyDirectory(contents, ['Info.plist', 'MacOS', 'Resources', ...(frameworks ? ['Frameworks'] : [])])
  if (frameworks) checkFrameworks(frameworks, join(contents, 'Frameworks'))
  for (const dir of ['MacOS', 'Resources']) {
    verifyDirectory(join(contents, dir), Object.keys(files).filter(name => name.startsWith(dir + '/')).map(name => basename(name)))
  }
  for (const [name, bytes] of Object.entries(files)) {
    const path = join(contents, name)
    if (!read(path).equals(bytes)) throw Error('Bundle differs from its inputs: ' + name)
    if (process.platform !== 'win32' && (lstatSync(path).mode & 0o7777) !== mode(name))
      throw Error('Unexpected file permissions: ' + name)
  }
  return target
}

export function check(options) {
  return verify(options.out, plan(options), options.applications === true)
}

export function build(options) {
  const { out } = options
  const expected = plan(options)
  const parent = dirname(out)
  directory(parent)
  if (lstatSync(out, { throwIfNoEntry: false })) throw Error('The output already exists.')
  const stage = mkdtempSync(join(parent, '.jetto-'))
  try {
    if (process.platform !== 'win32') chmodSync(stage, 0o700)
    const contents = join(stage, 'Contents')
    for (const dir of [contents, join(contents, 'MacOS'), join(contents, 'Resources')]) {
      mkdirSync(dir, { mode: 0o755 })
      if (process.platform !== 'win32') chmodSync(dir, 0o755)
    }
    if (expected.frameworks) cpSync(expected.frameworks.prepared, join(contents, 'Frameworks'), { recursive: true, verbatimSymlinks: true })
    for (const [name, bytes] of Object.entries(expected.files)) {
      const path = join(contents, name)
      writeFileSync(path, bytes, { flag: 'wx', mode: 0o600 })
      if (process.platform !== 'win32') chmodSync(path, mode(name))
    }
    verify(stage, expected)
    // Reserve the local app privately even with umask 000, then move Contents at once.
    mkdirSync(out, { mode: 0o700 })
    try {
      if (process.platform !== 'win32') chmodSync(out, 0o700)
      directory(out, 0o700)
      renameSync(contents, join(out, 'Contents'))
      // Expose only a complete bundle. Staging and local test apps stay private.
      if (process.platform !== 'win32' && options.applications === true) chmodSync(out, 0o755)
    } catch (error) {
      try { rmdirSync(out) } catch { /* Leave a non-empty output alone. */ }
      throw error
    }
    return expected.target
  } finally {
    rmSync(stage, { recursive: true, force: true })
  }
}

if (import.meta.main) {
  try {
    const [action, ...args] = process.argv.slice(2)
    const { values } = parseArgs({ args, options: { with: { type: 'string' }, out: { type: 'string' }, notices: { type: 'string' }, reviewed: { type: 'boolean' }, applications: { type: 'boolean' }, electron: { type: 'boolean' } } })
    if (!['build', 'check'].includes(action) || !values.with || !values.out || values.notices === '')
      throw Error('Use build or check --with <binary folder> --out <path to Jetto.app> [--electron] [--reviewed | --notices <additional text>] [--applications]')
    const result = (action === 'build' ? build : check)({ ...values, bin: resolve(values.with), out: resolve(values.out) })
    console.log('Jetto.app checked for ' + result.architectures.join(' and ') + ', minimum macOS ' + result.minimum + '.')
    console.log('Local testing only. No signing or distribution licence review was performed.')
    if (!values.notices && !values.reviewed) console.log('Only the checked-in project notices were included. Mac dependency notices are pending.')
    if (process.platform === 'win32') console.log('Windows cannot check executable permissions. Assemble again on macOS.')
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
