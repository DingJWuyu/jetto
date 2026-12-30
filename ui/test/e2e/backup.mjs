import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { assert, str } from './lib.mjs'

export default [
  ['A backup shows its progress and a failed copy gives the reason and Open data folder', async t => {
    await t.until('!!document.querySelector(".start textarea")', 'the first engine')
    const folder = join(t.top, 'older')
    mkdirSync(folder, { mode: 0o700 })
    const marker = join(folder, 'format.json'), before = str({ format: 1, by: '0.1.0' })
    writeFileSync(marker, before)
    // A directory in the way fails on every system, even when the test can write a read-only file.
    mkdirSync(join(folder, 'backup-id'))
    const offset = t.w.outside().length
    assert.equal(t.w.tryStart(folder), 1)
    const reason = readFileSync(join(folder, 'backup-needed.txt'), 'utf8')
    assert.match(reason, /That backup didn't work.*Nothing was changed/)
    assert.match(reason, /Can't save .*backup-id/)
    const said = t.w.outside().slice(offset)
    assert.ok(said.includes(reason.replaceAll(folder, '<data>')), 'the reason from the engine')
    assert.match(said, /Open data folder/)
    assert.doesNotMatch(said, /couldn't start|doesn't answer/)
    assert.equal(readFileSync(marker, 'utf8'), before)
    assert.equal(t.w.started().length, 2, 'only one try in the older folder')

    // A real small copy finishes too quickly for two paints. Hold back the first engine's address
    // and advance its progress file, then let the same engine give the window its snapshot.
    const address = join(t.data, 'engine.address'), held = join(t.data, 'held')
    const progress = join(t.data, 'backing-up.txt')
    const write = line => writeFileSync(progress, new Date().toISOString() + '\n' + line + '\n')
    renameSync(address, held)
    try {
      await t.w.again({ close: true, before: () => write('0 0') })
      await t.until(`document.querySelector('[data-backup]')?.innerText.includes('Counting your files')`, 'counting the files')
      await t.wait(() => t.w.outside().split('Window shown.').length === 3, 'the backup screen shows before the snapshot')
      write('3 8')
      await t.until(`document.querySelector('[data-backup]')?.innerText.includes('37%')`, 'the percentage while copying')
      await t.shot('Making a backup')
    } finally {
      rmSync(progress, { force: true })
      renameSync(held, address)
    }
    await t.until('!!document.querySelector(".start textarea") && !document.querySelector("[data-backup]")', 'the backup screen went away')
    assert.equal(t.w.started().length, 2)
  }],
]
