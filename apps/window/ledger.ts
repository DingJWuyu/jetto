// Count from the old sources, including tests that cargo would hide on this system.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const root = resolve(import.meta.dirname, '../..')
const base = 'c2d56bd0d28440b67ece840a04eb07231da2ff84'
const git = (...args: string[]) => execFileSync('git', args, { cwd: root, windowsHide: true, encoding: 'utf8' })
const paths = new Set(git('ls-tree', '-r', '--name-only', base).trimEnd().split('\n'))

// This is the written list outside apps/desktop. It includes the drivers, their callers and the package trials.
const elsewhere: Record<string, string> = {
  '.github/workflows': `checks.yml linux-build.yml linux-trial.yml mac-build.yml mac-free.yml mac-runner.yml mac-trial.yml
    packages.yml real-window-system.yml real-window.yml release.yml self-update-mac.yml self-update-next-mac.yml
    self-update-next.yml self-update.yml`,
  'packaging': `build-info.mjs build-privacy.mjs build.mjs check-release.mjs licences.mjs made-up-release.mjs owner.mjs
    pack-for-test.sh pick.ps1 release.mjs setup.nsi speech.mjs stand-in.cs test-agent-updates.mjs test-build-privacy.mjs
    test-check-release.mjs test-downgrade.mjs test-migration.mjs test-owner.mjs test-release-all.mjs test-release-day.mjs
    test-release-path.mjs test-self-update.mjs test-speech.mjs test-update.mjs test-window-isolation.mjs test-window-migration.mjs test.mjs`,
  'packaging/linux': `AppRun bundle.sh manifest.mjs menu.sh older-git.sh package.py smoke_wayland.py smoke_x11.py
    test-manifest.mjs test-start.sh test_menu.py test_package.py test_wayland.py test_wayland_guard.py test_wayland_package.py test_x11.py`,
  'packaging/mac': `bundle.mjs install.sh licences.mjs macho.mjs manifest.mjs oldest.mjs package.sh runner.mjs test-manifest.mjs
    test-notices.mjs test-runner.mjs test.mjs`,
  'ui': 'public/stopped.html src/link.ts vite.config.ts',
  'ui/test': `agentpage.mjs as-webkit.mjs backing-up.mjs click-groups.mjs detached-save.mjs edge.mjs first-size.mjs
    frame.mjs frame-scripts.mjs idle.mjs mac-browser.mjs mac-profile.mjs mac-quit.mjs see-files.mjs see.mjs sizes.mjs
    startup-ready.mjs startup-stall.mjs unit.mjs visual-safe.mjs visuals.mjs windows.mjs`,
  'ui/test/window': 'agent.mjs browser.mjs kit.mjs look.py mac-drive.m webkit.mjs windows.mjs',
  'ui/test/e2e': `asks.mjs autos.mjs basics.mjs edits.mjs files.mjs frames.mjs lib.mjs mac-linux-desktop.mjs
    mac-linux-engine.mjs mac-linux-page.mjs paid.mjs recovery.mjs review.mjs run.mjs speak.mjs stays.mjs things.mjs
    things.test.mjs update.mjs visuals.mjs`,
}

const files = [...paths].filter(path => path.startsWith('apps/desktop/'))
const sources: string[] = []
for (const file of files) {
  sources.push(file)
  if (file.endsWith('.rs')) {
    const tests = /#\[(?:tokio::)?test(?:\([^\]]*\))?\]\s*(?:#\[[^\]]*\]\s*)*(?:async )?fn (\w+)/g
    for (const [, name] of git('show', base + ':' + file).matchAll(tests)) sources.push(file + '::' + name)
  }
}
const count = sources.length - files.length
if (files.length !== 63 || count !== 243) throw new Error(`Expected 63 files and 243 tests, found ${files.length} and ${count}.`)
for (const [dir, names] of Object.entries(elsewhere)) {
  for (const name of names.split(/\s+/)) {
    const path = dir + '/' + name
    if (!paths.has(path)) throw new Error('Missing at the old commit: ' + path)
    sources.push(path)
  }
}
const left = new Set(sources)
if (left.size !== sources.length) throw new Error('Duplicate source in the inventory.')
if (process.argv[2] === '--list') {
  console.log(sources.join('\n'))
  process.exit()
}

const through = Number(process.argv[2] ?? 1)
if (!Number.isInteger(through) || through < 1 || through > 16) throw new Error('Give a milestone from 1 to 16.')
const [header, ...rows] = readFileSync(resolve(root, 'docs/ledger.tsv'), 'utf8').trimEnd().split(/\r?\n/)
if (header !== 'source\tmilestone\treplacement\tevidence\treason') throw new Error('Wrong ledger headings.')
let open = 0
for (const line of rows) {
  const fields = line.split('\t')
  const [source, milestone, replacement, evidence, reason] = fields
  if (!left.delete(source)) throw new Error('Unknown or repeated source: ' + source)
  if (fields.length !== 5 || fields.some(s => !s || s.trim() !== s) || !/^M([1-9]|1[0-6])$/.test(milestone)) {
    throw new Error('Bad ledger line: ' + source)
  }
  if (replacement === '-' && evidence === '-' && reason === '-') {
    if (Number(milestone.slice(1)) <= through) throw new Error('Still open: ' + source)
    open++
  } else if (reason === '-' ? replacement === '-' || evidence === '-' : replacement !== '-' || evidence !== '-') {
    throw new Error('Give both replacement and evidence, or a reason: ' + source)
  }
}
if (left.size) throw new Error('Missing from the ledger: ' + [...left].join(', '))
if (through === 16) {
  const shown = new Set<string>()
  for (const line of readFileSync(resolve(root, 'docs/parity.md'), 'utf8').split(/\r?\n/)) {
    if (!line.trimStart().startsWith('|')) continue
    const cells = line.trim().split(/(?<!\\)\|/).slice(1, -1).map(s => s.trim())
    const [id, , , , , evidence] = cells
    if ((!id && evidence === 'Shown by') || id === '---') continue
    if (cells.length !== 6 || !/^[A-Z]\d+$/.test(id) || shown.has(id)) throw new Error('Bad or repeated parity row: ' + id)
    if (!evidence || evidence === '-') throw new Error('Missing Shown by: ' + id)
    shown.add(id)
  }
  if (!shown.has('I1') || !shown.has('I2')) throw new Error('The interface rows are missing from the parity table.')
  console.log(`${shown.size} parity rows with evidence.`)
}
console.log(`${files.length} files, ${count} tests and ${sources.length - count - files.length} other paths. Complete through M${through}. ${open} open.`)
