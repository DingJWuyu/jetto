// Run the selected files in the real window. A missing file or an unmatched name must fail the job.
import { readdirSync } from 'node:fs'
import { flow } from './lib.mjs'

const rest = process.argv.slice(3), only = rest.indexOf('--only')
const requested = only < 0 ? 'open' : rest.splice(only, 2)[1]
// Every file of flows by its name, so that one that goes missing is noticed. A new file belongs in one of these two lists.
const flowFiles = `asks attachments autos backup bars basics chat-desktop controls crash dialogs drag edits file-actions files
  frames icon keys lifetime mac-linux-engine mac-linux-page news news-of-jetto news-sound notifications open paid
  paint place recovery restart return review speak spelling startup stays tab tab-agent tab-asks tab-guard
  tab-keys tab-life tab-place tab-point tab-rest tab-workers tauri texts tray visuals waiting windows writing`.split(/\s+/)
const others = ['run', 'lib', 'things', 'things.test', 'test-release', 'ordinary-window', 'update-proxy', 'update-helper']
function windowFiles() {
  const there = readdirSync(import.meta.dirname).filter(f => f.endsWith('.mjs')).map(f => f.slice(0, -4))
  const lost = flowFiles.filter(f => !there.includes(f)), unknown = there.filter(f => !flowFiles.includes(f) && !others.includes(f))
  if (lost.length || unknown.length) throw new Error(`The flows don't fit the list in run.mjs. Missing: ${lost.join(', ') || 'none'}. Not in it: ${unknown.join(', ') || 'none'}.`)
  return flowFiles.filter(f => process.platform !== 'win32' || !['mac-linux-engine', 'mac-linux-page'].includes(f))
}
const files = requested === 'all' ? windowFiles() : requested?.split(',')
if (!files?.every(file => /^[a-z][a-z0-9-]*$/.test(file))) throw new Error('Name the flow files after --only.')
console.log(`${files.length} flow files: ${files.join(', ')}`)
const words = rest.map((w) => w.toLowerCase()), all = []
for (const file of files) {
  const flows = (await import(`./${file}.mjs`)).default
  if (!flows?.length) throw new Error('No flows in ' + file)
  all.push(...flows)
}
const chosen = all.filter(([name]) => !words.length || words.some((w) => name.toLowerCase().includes(w)))
const unknown = words.filter(word => !chosen.some(([name]) => name.toLowerCase().includes(word)))
if (unknown.length) throw new Error('No flow matches ' + unknown.join(', '))
if (!chosen.length) { console.log('No flow is called so. These are there:\n' + all.map(([n]) => '  ' + n).join('\n')); process.exit(1) }
let good = 0
for (const [name, body, options] of chosen) if (await flow(name, body, options)) good++
console.log(`\n${good} of ${chosen.length} flows went well`)
process.exit(good === chosen.length ? 0 : 1)
