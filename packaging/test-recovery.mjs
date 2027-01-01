// Two installers share the same programs. Only one includes the German translation.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export async function recovery({ top, setup, smaller, previous, contents, start, step, order, running, until, install }) {
  await step('upgrading Tauri leaves a directory listing and the notes it names alone', async () => {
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
  await step('a file with our list name but without its heading stops an upgrade', async () => {
    const folder = join(top, 'unmarked inventory')
    assert.equal(await install(previous, folder), 0)
    writeFileSync(join(folder, 'notes.txt'), 'keep')
    writeFileSync(join(folder, 'jetto-files.txt'), 'jetto-files.txt\r\nnotes.txt\r\n')
    const names = contents(folder), before = names.map(name => readFileSync(join(folder, name)))
    assert.equal(await install(setup, folder), 6)
    assert.deepEqual(contents(folder), names)
    assert.deepEqual(names.map(name => readFileSync(join(folder, name))), before)
  })

  for (const stage of ['.jetto-new', '.jetto-old']) {
    await step('a foreign inventory in ' + stage + ' stops recovery before anything changes', async () => {
      const folder = join(top, 'unmarked ' + stage)
      assert.equal(await install(setup, folder), 0)
      assert.equal(await install(setup, folder, 'before'), 88)
      const list = join(folder, stage, 'jetto-files.txt')
      unlinkSync(list)
      writeFileSync(list, 'jetto files 1\r\nnotes.txt\r\n')
      writeFileSync(join(folder, 'notes.txt'), 'keep')
      const before = contents(folder)
      assert.equal(await install(setup, folder), 6)
      assert.deepEqual(contents(folder), before)
      assert.equal(readFileSync(join(folder, 'notes.txt'), 'utf8'), 'keep')
    })
  }
  await step('the marker and list stay until the last unexpected file has gone', async () => {
    const folder = join(top, 'foreign staging file'), fresh = join(folder, '.jetto-new')
    assert.equal(await install(setup, folder, 'before'), 88)
    writeFileSync(join(fresh, 'mine.txt'), 'keep')
    assert.equal(await install(smaller, folder), 5)
    assert.equal(readFileSync(join(fresh, 'mine.txt'), 'utf8'), 'keep')
    assert.equal(readFileSync(join(fresh, 'installing'), 'utf8'), 'Jetto setup')
    assert(existsSync(join(fresh, '.record')))
    unlinkSync(join(fresh, 'mine.txt'))
    assert.equal(await install(smaller, folder), 0)
    assert(!existsSync(fresh))
  })

  for (const parent of ['', '.jetto-new', '.jetto-old']) {
    await step('a junction under ' + (parent || 'the installed program') + ' replaces a known resources folder', async () => {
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
  await step('a junction on a path found only in the interrupted inventory blocks recovery', async () => {
    const folder = join(top, 'list moved'), target = join(top, 'another folder')
    assert.equal(await install(previous, folder), 0)
    assert.equal(await install(setup, folder, 'jetto-files.txt'), 88)
    const list = join(folder, 'jetto-files.txt')
    writeFileSync(list, readFileSync(list, 'utf8') + 'retired\\mine.txt\r\n')
    mkdirSync(target)
    writeFileSync(join(target, 'mine.txt'), 'keep')
    const link = join(folder, 'retired')
    symlinkSync(target, link, 'junction')
    try {
      assert.equal(await install(smaller, folder), 6)
      assert.equal(readFileSync(join(target, 'mine.txt'), 'utf8'), 'keep')
    } finally { unlinkSync(link) }
  })
  await step('two cuts while upgrading the six files leave no orphaned LICENSE', async () => {
    const folder = join(top, 'Tauri interrupted twice')
    assert.equal(await install(previous, folder), 0)
    assert.equal(await install(setup, folder, 'LICENSE'), 88)
    assert(existsSync(join(folder, 'LICENSE')))
    assert.equal(await install(setup, folder, 'before'), 88)
    assert.equal(await install(setup, folder), 0)
  })
  await step('a different installer can clean a first staging folder containing an extra translation', async () => {
    const folder = join(top, 'new interrupted twice')
    assert.equal(await install(setup, folder, 'before'), 88)
    assert(existsSync(join(folder, '.jetto-new/locales/de.pak')))
    assert.equal(await install(smaller, folder, 'before'), 88)
    assert(!existsSync(join(folder, '.jetto-new/locales/de.pak')))
    assert.equal(await install(setup, folder), 0)
    assert(existsSync(join(folder, 'locales/de.pak')))
  })

  for (const name of ['uninstall.exe', 'jetto-files.txt']) {
    await step('a retry with fewer files refuses a changed ' + name, async () => {
      const folder = join(top, 'changed ' + name), file = join(folder, name)
      assert.equal(await install(setup, folder, 'jetto-files.txt'), 88)
      const original = readFileSync(file), changed = Buffer.concat([original, Buffer.from('extra\r\n')])
      writeFileSync(file, changed)
      assert.equal(await install(smaller, folder), 6)
      assert.deepEqual(readFileSync(file), changed)
      writeFileSync(file, original)
      assert.equal(await install(smaller, folder), 0)
      assert(!existsSync(join(folder, 'locales/de.pak')))
    })
  }

  const mend = join(top, 'mend.exe')
  execFileSync('rustc', ['+stable', '--edition=2024', join(import.meta.dirname, 'test-mend.rs'), '-o', mend], { windowsHide: true })
  const full = join(top, 'complete'), less = join(top, 'one less'), six = join(top, 'six')
  assert.equal(await install(previous, six), 0)
  assert.equal(await install(setup, full), 0)
  assert.equal(await install(smaller, less), 0)
  const verify = (folder, reference, what, duringRecovery = false) => {
    const expected = contents(reference)
    if (!duringRecovery) assert.deepEqual(contents(folder), expected, what)
    for (const name of expected)
      assert(readFileSync(join(folder, name)).equals(readFileSync(join(reference, name))), what + ', ' + name)
  }
  const openTauri = (folder, what, committed = false) => {
    execFileSync(mend, [folder], { windowsHide: true })
    verify(folder, committed ? full : six, what + ', after mend', true)
  }

  const repair = (folder, cut = '') => start(setup, ['/S', '/UPDATE', '/MEND', '/D=' + folder],
    { ...process.env, JETTO_TEST_CUT_AFTER: cut }).end

  await step('repair needs the exact marker and can itself be interrupted', async () => {
    const folder = join(top, 'mend twice'), marker = join(folder, '.jetto-new/installing')
    assert.equal(await install(smaller, folder), 0)
    assert.equal(await install(setup, folder, 'LICENSE'), 88)
    unlinkSync(marker)
    assert.equal(await repair(folder), 0)
    assert(existsSync(join(folder, '.jetto-old/jetto-engine.exe')))
    writeFileSync(marker, 'Jetto setup\nother')
    assert.equal(await repair(folder), 6)
    assert(existsSync(join(folder, '.jetto-old/jetto-engine.exe')))
    writeFileSync(marker, 'Jetto setup')
    assert.equal(await repair(folder, 'undo:jetto-engine.exe'), 88)
    assert.equal(await repair(folder), 0)
    verify(folder, less, 'second repair, no fresh install')
    assert.equal(await repair(folder), 0)
    verify(folder, less, 'nothing to repair')
  })

  for (const [name, cut, reference] of [
    ['LICENSE.txt', 'third-party.txt', less],
    ['.jetto-new/locales/de.pak', 'LICENSE', less],
    ['.jetto-old/LICENSE.txt', 'jetto.exe', full],
  ]) {
    await step('repair keeps its record until ' + name + ' is free', async () => {
      const folder = join(top, 'repair ' + cut), marker = join(folder, '.jetto-new/installing'), held = join(top, 'busy-mend')
      assert.equal(await install(smaller, folder), 0)
      assert.equal(await install(setup, folder, cut), 88)
      const hold = start(join(full, 'jetto.exe'), ['--hold', '"' + join(folder, name) + '"', '"' + held + '"'])
      running.push(hold)
      await until(() => existsSync(held), 'the file is held')
      try {
        // A blocked restore cannot start. A file awaiting deletion leaves a complete installation.
        assert.equal(await repair(folder), name === 'LICENSE.txt' ? 5 : 0)
        assert(existsSync(marker))
        assert(existsSync(join(folder, '.jetto-new/.record')))
        assert(existsSync(join(folder, name)))
        if (name === 'LICENSE.txt') assert(existsSync(join(folder, '.jetto-old/LICENSE.txt')))
        else verify(folder, reference, 'only cleanup is left', true)
      } finally { unlinkSync(held); assert.equal(await hold.end, 0) }
      assert.equal(await repair(folder), 0)
      verify(folder, reference, 'after the file is free')
    })
  }

  await step('the staged program must report the exact version', async () => {
    const folder = join(top, 'no version')
    assert.equal(await install(smaller, folder), 0)
    for (const answer of ['nothing', 'different']) {
      const env = { ...process.env, JETTO_TEST_VERSION: answer }
      assert.equal(await start(setup, ['/S', '/UPDATE', '/D=' + folder], env).end, 5)
      verify(folder, less, answer)
    }
  })

  await step('losing the staged window keeps the old files, even if rollback is interrupted', async () => {
    const folder = join(top, 'missing window')
    assert.equal(await install(setup, folder), 0)
    writeFileSync(join(folder, 'resources/app.asar'), 'previous archive')
    const bytes = () => order.map(name => readFileSync(join(folder, name)))
    const before = bytes()
    for (const [when, cut] of [['unpack', ''], ['swap', ''], ['swap', 'undo:jetto-engine.exe']]) {
      const env = { ...process.env, JETTO_TEST_REMOVE_WINDOW: when, JETTO_TEST_CUT_AFTER: cut }
      assert.equal(await start(smaller, ['/S', '/D=' + folder], env).end, cut ? 88 : 5)
      if (cut) assert.equal(await install(setup, folder, 'record'), 88)
      else assert.deepEqual(contents(folder), contents(full))
      assert.deepEqual(bytes(), before)
    }
    assert.equal(await install(smaller, folder), 0)
    verify(folder, less, 'after replacing the missing window')
  })

  let n = 0
  for (const [initial, retry] of [[smaller, smaller], [previous, setup], [previous, smaller]]) {
    const label = (initial === smaller ? 'a smaller Electron install' : 'Tauri followed by mend') +
      (retry === smaller ? ', retry with fewer files' : ', retry with the same files')
    await step('cut after every move from ' + label, async () => {
      for (const cut of order) {
        const folder = join(top, 'move ' + ++n), what = label + ', cut at ' + cut
        assert.equal(await install(initial, folder), 0, what)
        assert.equal(await install(setup, folder, cut), 88, what)
        if (initial === previous) openTauri(folder, what, cut === 'jetto.exe')
        assert.equal(await install(retry, folder), 0, what)
        verify(folder, retry === setup ? full : less, what)
      }
    })
  }

  await step('the complete record precedes backups, survives the swap and is required for undo', async () => {
    const folder = join(top, 'record'), fresh = join(folder, '.jetto-new'), file = join(fresh, '.record')
    const list = join(folder, 'jetto-files.txt')
    assert.equal(await install(smaller, folder), 0)
    writeFileSync(join(folder, 'retired'), 'old')
    writeFileSync(list, readFileSync(list, 'utf8') + 'retired\r\n')
    assert.equal(await install(setup, folder, 'record'), 88)
    assert(!existsSync(join(folder, '.jetto-old')))
    assert.deepEqual(contents(fresh), ['.record', 'installing'])
    const record = readFileSync(file, 'utf8')
    const names = order.map(name => (name === 'locales\\de.pak' ? '-' : '+') + name)
    assert.deepEqual(record.trimEnd().split(/\r?\n/), ['Jetto setup 1', ...names, '!retired'])
    assert.equal(await install(setup, folder, 'jetto-files.txt'), 88)
    assert.equal(readFileSync(file, 'utf8'), record)
    unlinkSync(file)
    assert.equal(await install(smaller, folder), 6)
    writeFileSync(file, 'some other list\r\n-retired\r\n')
    assert.equal(await install(smaller, folder), 6)
    assert(existsSync(join(folder, 'retired')))
    assert(existsSync(join(folder, 'locales/de.pak')))
    writeFileSync(file, record)
    assert.equal(await install(smaller, folder), 0)
    verify(folder, less, 'after restoring the record')
  })

  const phases = ['writing', 'record', 'backup:uninstall.exe', 'undo:jetto-engine.exe', 'undo:LICENSE',
    'clean:old', 'clean:record', 'clean:marker']
  for (const open of [false, true]) {
    await step('cut during preparation, undo and cleanup' + (open ? ', then run Tauri recovery' : ''), async () => {
      for (const phase of phases) {
        const folder = join(top, 'phase ' + ++n)
        assert.equal(await install(previous, folder), 0)
        if (/^(undo|clean):/.test(phase)) assert.equal(await install(setup, folder, 'locales\\en-GB.pak'), 88)
        assert.equal(await install(setup, folder, phase), 88, phase)
        if (open) openTauri(folder, phase)
        assert.equal(await install(smaller, folder), 0, phase)
        verify(folder, less, phase)
      }
    })
  }
  await step('a retry finishes retiring files even when the next package brings one back', async () => {
    const folder = join(top, 'retiring'), list = join(folder, 'jetto-files.txt')
    assert.equal(await install(setup, folder), 0)
    writeFileSync(join(folder, 'older'), 'old')
    writeFileSync(list, readFileSync(list, 'utf8') + 'older\r\n')
    assert.equal(await install(smaller, folder, 'retire:locales\\de.pak'), 88)
    assert(!existsSync(join(folder, 'locales/de.pak')))
    assert(existsSync(join(folder, 'older')))
    assert.equal(await install(setup, folder), 0)
    verify(folder, full, 'after retiring')
  })

  await step('a locked file interrupts cleanup and the next setup finishes it', async () => {
    const folder = join(top, 'cleanup'), stage = join(folder, '.jetto-new'), held = join(top, 'held-cleanup')
    assert.equal(await install(smaller, folder), 0)
    assert.equal(await install(setup, folder, 'LICENSE'), 88)
    const file = join(stage, 'locales/de.pak')
    const hold = start(join(full, 'jetto.exe'), ['--hold', '"' + file + '"', '"' + held + '"'])
    running.push(hold)
    await until(() => existsSync(held), 'the staged translation is held')
    try {
      assert.equal(await install(smaller, folder), 5)
      assert(existsSync(file))
      for (const name of ['installing', '.record', '.undone']) assert(existsSync(join(stage, name)), name)
    } finally { unlinkSync(held); assert.equal(await hold.end, 0) }
    assert.equal(await install(smaller, folder), 0)
    verify(folder, less, 'after cleanup')
  })

  const cuts = ['before', 'LICENSE', 'locales\\en-GB.pak', 'jetto-files.txt', 'jetto.exe']
  for (const retry of [setup, smaller]) {
    // The smaller list is already installed but de.pak still belongs to the previous list.
    if (retry === setup) for (const cut of ['jetto-files.txt', 'jetto.exe']) {
      await step('the full installer can return after the smaller one moved ' + cut, async () => {
        const folder = join(top, 'return at ' + cut)
        assert.equal(await install(setup, folder, 'jetto.exe'), 88)
        assert.equal(await install(smaller, folder, cut), 88)
        assert(existsSync(join(folder, 'locales/de.pak')))
        assert(!readFileSync(join(folder, 'jetto-files.txt'), 'utf8').includes('locales\\de.pak'))
        assert.equal(await install(setup, folder), 0)
        verify(folder, full, cut)
      })
    }
    for (const upgrade of [true, false]) {
      const label = (upgrade ? 'upgrade' : 'first install') + (retry === setup ? ', same files' : ', one file fewer')
      await step('every pair of cuts during ' + label, async () => {
        for (const first of cuts) for (const second of cuts) {
          const folder = join(top, 'pair ' + ++n), what = label + ', cuts at ' + first + ' and ' + second
          if (upgrade) assert.equal(await install(previous, folder), 0, 'initial Tauri setup: ' + what)
          assert.equal(await install(setup, folder, first), 88, 'first cut: ' + what)
          assert.equal(await install(retry, folder, second), 88, 'second cut: ' + what)
          assert.equal(await install(retry, folder), 0, 'final setup: ' + what)
          verify(folder, retry === setup ? full : less, what)
        }
      })
    }
  }
}
