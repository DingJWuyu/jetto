// The two references come from clean installations, including the uninstaller that NSIS writes on the machine.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { chmodSync, closeSync, copyFileSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, rmSync, unlinkSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { renameWhenFree } from '../apps/window/src/save.ts'

export function options(file) {
  return { windowsHide: true, windowsVerbatimArguments: true, argv0: '"' + file + '"', timeout: 120_000 }
}

// Node 24.11 on Windows exits during cpSync when the name has an accent.
function copy(from, into) {
  mkdirSync(into)
  for (const entry of readdirSync(from, { withFileTypes: true })) {
    const a = join(from, entry.name), b = join(into, entry.name)
    if (entry.isDirectory()) copy(a, b)
    else copyFileSync(a, b)
  }
}

export function windowsCopies({ first, next, expected, target, work, inventory }) {
  const before = join(work, 'before'), after = join(expected, basename(target))
  for (const [file, into] of [[first, target], [next, after]]) {
    execFileSync(file, ['/S', '/D=' + into], options(file))
    const reply = execFileSync(join(into, 'jetto.exe'), ['--version'], {
      windowsHide: true, encoding: 'utf8', timeout: 60_000,
    })
    assert.equal(basename(file), 'Jetto-' + reply.trim() + '-setup.exe')
  }
  copy(target, before)
  const old = inventory(before), current = inventory(after)
  for (const name of ['jetto.exe', 'uninstall.exe', 'jetto-engine.exe', 'resources\\app.asar']) {
    const sum = tree => tree.find(([path]) => path === name)[2]
    assert.notEqual(sum(old), sum(current), 'the two builds differ for ' + name)
  }
  assert.ok(existsSync(join(before, 'resources/retired.pak')))
  assert.ok(!existsSync(join(after, 'resources/retired.pak')))
  let fresh = true
  return {
    old, current,
    async install() {
      if (!fresh) {
        const previous = join(work, 'previous')
        // Chromium can hold the folder briefly after the main process has left.
        await renameWhenFree(target, previous, new AbortController().signal)
        rmSync(previous, { recursive: true, maxRetries: 10 })
        copy(before, target)
      }
      fresh = false
      assert.deepEqual(inventory(target), old)
    },
    downgrade() {
      assert.equal(spawnSync(first, ['/S', '/D=' + target], options(first)).status, 4)
      assert.deepEqual(inventory(target), current)
    },
  }
}

// Exercise the real paste handler and the file kept by the engine, without touching the system clipboard.
export async function attach(t) {
  const text = 'Résumé for the upgrade check.\n'
  assert.ok(await t.run(contents => {
    const clipboardData = new DataTransfer()
    clipboardData.items.add(new File([contents], 'proof.txt', { type: 'text/plain' }))
    const event = new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true })
    document.querySelector('.start textarea').dispatchEvent(event)
    return event.defaultPrevented
  }, text))
  async function saved() {
    await t.until(`document.querySelector('.start .chip-x[aria-label="Remove proof.txt"]') &&
      !!localStorage.getItem('draft:new:files') && !!localStorage.getItem('draft:new:destination')`, 'the saved attachment and destination')
    const [files, destination] = await t.run(() => ['files', 'destination'].map(name => JSON.parse(localStorage.getItem('draft:new:' + name))))
    assert.equal(files.length, 1)
    const id = basename(dirname(files[0]))
    assert.match(id, /^[0-9A-HJKMNP-TV-Z]{26}$/)
    const file = join(t.data, 'files', id, 'proof.txt')
    assert.equal(files[0], file)
    assert.equal(readFileSync(file, 'utf8'), text)
    assert.equal(destination.agent, 'fake')
    return { file, destination }
  }
  const before = await saved()
  return async () => assert.deepEqual(await saved(), before)
}

export async function windowsTests({ test, target, program, want, inventory, live, until, version, out }) {
  await test('installed after Quit without opening until the next start.', async ({ t, open, check, windows, quit, setup }) => {
    await open()
    await check()
    await quit()
    assert.ok(setup())
    await until(() => !live(setup()), 'setup after Quit', 120_000)
    assert.deepEqual(inventory(target), want)
    assert.equal(windows(), 1)
    assert.deepEqual(readdirSync(join(t.data, 'update')).filter(f => f.endsWith('.lock')), [])
    assert.equal((await open()).version, version)
    await quit()
  })

  const reasons = {
    older: 'a newer version already', busy: 'still working', locked: 'another program was using',
    files: 'disk may be full', folder: 'folder has something', starts: "start on this computer",
  }
  for (const [reason, words] of Object.entries(reasons)) {
    await test('explained the refusal once and kept the previous version (' + reason + ').', async trial => {
      const { t, env, open, check, restart, returned, quit, kept } = trial
      if (reason === 'older') {
        // Setup checks the file version. The running window still reads its own version from app.asar.
        const { windowsProgram } = await import('../apps/window/windows.ts')
        windowsProgram(program, 'apps/desktop/icons/icon.ico', '99.0.0', true)
      }
      if (reason === 'starts') env.JETTO_TEST_PAUSE_AFTER = 'unpacked'
      const old = await open(), before = inventory(target)
      await check()
      const speech = join(target, 'jetto-dictation.exe'), conflict = join(target, '.jetto-new')
      let held, now
      try {
        // An exclusive handle gives a sharing violation. A read-only program gives access denied.
        if (reason === 'busy' || reason === 'files') held = openSync(reason === 'busy' ? speech : join(target, 'third-party.txt'), 0x10000000)
        if (reason === 'locked') chmodSync(speech, 0o444)
        if (reason === 'folder') writeFileSync(conflict, 'mine')
        await restart()
        if (reason === 'starts') {
          const pause = join(t.data, 'update/paused')
          await until(() => existsSync(pause), 'the new window before its version check', 120_000)
          copyFileSync(join(target, 'resources/app.asar'), join(conflict, 'resources/app.asar'))
          unlinkSync(pause)
        }
        now = await returned()
      } finally {
        if (held !== undefined) closeSync(held)
        if (reason === 'locked') chmodSync(speech, 0o666)
        if (reason === 'folder') {
          assert.equal(readFileSync(conflict, 'utf8'), 'mine')
          unlinkSync(conflict)
        }
      }
      assert.equal(now.version, old.version)
      assert.equal(now.kind, 'install')
      assert.match(now.problem, new RegExp(words, 'i'))
      assert.equal(now.ready.version, version)
      assert.deepEqual(inventory(target), before)
      assert.ok(!existsSync(join(t.data, 'update/refused.txt')))
      const tried = kept().tried
      assert.equal(tried.told, true)
      await t.click('.nav.upd')
      await t.until(`new RegExp(${JSON.stringify(words)}, 'i').test(document.querySelector('.upd-d')?.innerText)`, reason + ' on screen')
      await t.main.shot(join(out, reason + '.png'))
      await t.key('Escape')
      await quit()
      const again = await open()
      assert.equal(again.version, old.version)
      assert.equal(again.problem, null)
      await quit()
      assert.deepEqual(kept().tried, tried, 'neither Quit repeated the failed installation')
      assert.equal(trial.trace().match(/^Started setup /gm)?.length, 1)
    })
  }
}
