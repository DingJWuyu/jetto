// The two references come from clean installations, including the uninstaller that NSIS writes on the machine.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { chmodSync, closeSync, copyFileSync, cpSync, existsSync, openSync, readFileSync, readdirSync, rmSync, unlinkSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'

export function options(file) {
  return { windowsHide: true, windowsVerbatimArguments: true, argv0: '"' + file + '"', timeout: 120_000 }
}

export function windowsCopies({ first, next, expected, target, work, inventory }) {
  const before = join(work, 'before'), after = join(expected, basename(target))
  for (const [file, into] of [[first, target], [next, after]]) {
    execFileSync(file, ['/S', '/D=' + into], options(file))
    const reply = execFileSync(join(into, 'jetto.exe'), ['--version'], { windowsHide: true, encoding: 'utf8', timeout: 60_000 })
    assert.equal(basename(file), 'Jetto-' + reply.trim() + '-setup.exe')
  }
  cpSync(target, before, { recursive: true })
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
    install() {
      if (!fresh) {
        rmSync(target, { recursive: true, force: true, maxRetries: 10 })
        cpSync(before, target, { recursive: true })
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
