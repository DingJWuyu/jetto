// Two installers share the same programs. Only one includes the German translation.
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync, renameSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export async function recovery({ top, data, setup, smaller, previous, contents, start, step }) {
  const install = async (which, folder, cut = '') => {
    const flag = join(data, 'cut-before-swap')
    if (cut === 'before') writeFileSync(flag, '')
    try {
      return await start(which, ['/S', '/D=' + folder], { ...process.env, JETTO_TEST_CUT_AFTER: cut }).end
    } finally { if (cut === 'before') unlinkSync(flag) }
  }
  const failures = []
  const check = async (name, body) => {
    try { await step(name, body) }
    catch (error) { failures.push(name); console.error('FAIL ' + name, error.message) }
  }

  await check('upgrading Tauri leaves a directory listing and the notes it names alone', async () => {
    const folder = join(top, 'my inventory')
    assert.equal(await install(previous, folder), 0)
    const notes = join(folder, 'notes.txt'), file = join(folder, 'files.txt')
    writeFileSync(notes, 'keep')
    writeFileSync(file, '')
    const inventory = readdirSync(folder).join('\r\n') + '\r\n'
    writeFileSync(file, inventory)
    assert.equal(await install(setup, folder), 0)
    assert(existsSync(notes), 'setup deleted the notes')
    assert.equal(readFileSync(notes, 'utf8'), 'keep')
    assert.equal(readFileSync(file, 'utf8'), inventory)
  })
  await check('a file with our list name but without its heading stops an upgrade', async () => {
    const folder = join(top, 'unmarked inventory')
    assert.equal(await install(previous, folder), 0)
    writeFileSync(join(folder, 'notes.txt'), 'keep')
    writeFileSync(join(folder, 'jetto-files.txt'), 'jetto-files.txt\r\nnotes.txt\r\n')
    const names = contents(folder), before = names.map(name => readFileSync(join(folder, name)))
    assert.equal(await install(setup, folder), 6)
    assert.deepEqual(contents(folder), names)
    assert.deepEqual(names.map(name => readFileSync(join(folder, name))), before)
  })

  for (const parent of ['', '.jetto-new', '.jetto-old']) {
    await check('a junction under ' + (parent || 'the installed program') + ' replaces a known resources folder', async () => {
      const folder = join(top, 'known ' + (parent || 'installed'))
      assert.equal(await install(setup, folder), 0)
      if (parent) assert.equal(await install(setup, folder, 'before'), 88)
      const link = join(folder, parent, 'resources'), target = folder + '-moved'
      renameSync(link, target)
      const archive = join(target, 'app.asar'), bytes = readFileSync(archive)
      symlinkSync(target, link, 'junction')
      try {
        assert.equal(await install(setup, folder), 6)
        assert.deepEqual(readFileSync(archive), bytes)
      } finally { if (existsSync(link)) unlinkSync(link) }
    })
  }
  await check('two cuts while upgrading the six files leave no orphaned LICENSE', async () => {
    const folder = join(top, 'Tauri interrupted twice')
    assert.equal(await install(previous, folder), 0)
    assert.equal(await install(setup, folder, 'LICENSE'), 88)
    assert(existsSync(join(folder, 'LICENSE')))
    assert.equal(await install(setup, folder, 'before'), 88)
    assert.equal(await install(setup, folder), 0)
  })
  await check('a different installer can clean a first staging folder containing an extra translation', async () => {
    const folder = join(top, 'new interrupted twice')
    assert.equal(await install(setup, folder, 'before'), 88)
    assert(existsSync(join(folder, '.jetto-new/locales/de.pak')))
    assert.equal(await install(smaller, folder, 'before'), 88)
    assert.equal(await install(smaller, folder), 0)
    assert(!existsSync(join(folder, 'locales/de.pak')))
  })
  assert.deepEqual(failures, [])
}
