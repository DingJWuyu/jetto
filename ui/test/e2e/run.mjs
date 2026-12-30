// The end-to-end flows against the real window and engine: `node test/e2e/run.mjs <folder with jetto> [part of a name ...]`
// The features of the first update stand apart, because they need more programs beside it, and run on every system:
// `node test/e2e/run.mjs <folder> --only files,visuals`. See README.md.
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { flow } from './lib.mjs'

/// Files that are named already and written later, each by whoever builds that part. Until then they are passed over.
const LATER = ['mac-linux-engine', 'mac-linux-desktop', 'mac-linux-page', 'browser']
const rest = process.argv.slice(3).filter(word => word !== '--electron'), only = rest.indexOf('--only')
const electron = process.argv.includes('--electron')
const files = only < 0 ? (electron ? ['open'] : ['basics', 'stays', 'asks', 'recovery', 'review', 'autos']) : rest.splice(only, 2)[1]?.split(',')
if (!files?.every(file => /^[a-z][a-z0-9-]*$/.test(file))) throw new Error('Name the flow files after --only.')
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
