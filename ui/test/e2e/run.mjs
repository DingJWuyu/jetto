// The end-to-end flows against the real window and engine: `node test/e2e/run.mjs <folder with jetto> [part of a name ...]`
// The features of the first update stand apart, because they need more programs beside it, and run on every system:
// `node test/e2e/run.mjs <folder> --only files,visuals`. See README.md.
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { flow } from './lib.mjs'

/// Files that are named already and written later, each by whoever builds that part. Until then they are passed over.
const LATER = ['mac-linux-engine', 'mac-linux-desktop', 'mac-linux-page', 'browser']
const rest = process.argv.slice(3).filter(word => word !== '--electron'), only = rest.indexOf('--only')
const electron = process.argv.includes('--electron')
const requested = only < 0 ? (electron ? 'open' : 'basics,stays,asks,recovery,review,autos') : rest.splice(only, 2)[1]
// Every file of flows by its name, so that one that goes missing is noticed. A new file belongs in one of these two lists.
const flowFiles = `asks attachments autos backup bars basics chat-desktop controls crash dialogs drag edits file-actions files
  frames icon keys lifetime mac-linux-engine mac-linux-page news news-of-jetto news-sound notifications open paid
  paint place recovery restart return review speak spelling startup stays tab tab-agent tab-asks tab-guard
  tab-keys tab-life tab-place tab-point tab-rest tab-workers tauri texts tray visuals waiting windows writing`.split(/\s+/)
const others = ['run', 'lib', 'things', 'things.test', 'test-release', 'ordinary-window', 'update-proxy', 'update-helper',
  'speak-window', // speak loads it with --electron.
  'mac-linux-desktop', // The old WebKit and AppKit probes. See controls, drag, crash, open and lifetime.
  'update', // The two Tauri builds. Window packages tests the installed Electron updates.
]
function windowFiles() {
  const there = readdirSync(import.meta.dirname).filter(f => f.endsWith('.mjs')).map(f => f.slice(0, -4))
  const lost = flowFiles.filter(f => !there.includes(f)), unknown = there.filter(f => !flowFiles.includes(f) && !others.includes(f))
  if (lost.length || unknown.length) throw new Error(`The flows don't fit the list in run.mjs. Missing: ${lost.join(', ') || 'none'}. Not in it: ${unknown.join(', ') || 'none'}.`)
  return flowFiles.filter(f => process.platform !== 'win32' || !['mac-linux-engine', 'mac-linux-page'].includes(f))
}
const files = electron && requested === 'all' ? windowFiles() : requested?.split(',')
if (!files?.every(file => /^[a-z][a-z0-9-]*$/.test(file))) throw new Error('Name the flow files after --only.')
if (electron) console.log(`${files.length} flow files: ${files.join(', ')}`)
const words = rest.map((w) => w.toLowerCase()), all = []
const missing = electron ? [] : files.filter((f) => LATER.includes(f) && !existsSync(join(import.meta.dirname, `${f}.mjs`)))
for (const f of missing) console.log(`skip ${f}: it has no flows yet`)
for (const file of files.filter(f => !missing.includes(f))) {
  const flows = (await import(`./${file}.mjs`)).default
  if (electron && !flows?.length) throw new Error('No flows in ' + file)
  all.push(...flows)
}
const chosen = all.filter(([name]) => !words.length || words.some((w) => name.toLowerCase().includes(w)))
if (!all.length && missing.length) process.exit(0)
const unknown = words.filter(word => !chosen.some(([name]) => name.toLowerCase().includes(word)))
if (electron && unknown.length) throw new Error('No flow matches ' + unknown.join(', '))
if (!chosen.length) { console.log('No flow is called so. These are there:\n' + all.map(([n]) => '  ' + n).join('\n')); process.exit(1) }
let good = 0
for (const [name, body, options] of chosen) if (await flow(name, body, options)) good++
console.log(`\n${good} of ${chosen.length} flows went well`)
process.exit(good === chosen.length ? 0 : 1)
