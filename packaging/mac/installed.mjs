// Both downloads, on a disposable Mac. Only the separate test build has a debugging port.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { connect, createServer } from 'node:net'
import { basename, join, resolve } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { engineLives } from '../../apps/window/src/locks.ts'

const root = resolve(import.meta.dirname, '../..')
const run = (file, ...args) => execFileSync(file, args, { encoding: 'utf8', timeout: 60_000 }).trim()
const apple = script => run('/usr/bin/osascript', '-l', 'JavaScript', '-e', "ObjC.import('AppKit'); " + script)
const verify = app => run('codesign', '--verify', '--deep', '--strict', app)

async function check(app) {
  verify(app)
  const contents = join(app, 'Contents'), resources = join(contents, 'Resources')
  const plists = [join(contents, 'Info.plist')]
  for (const file of readdirSync(contents, { recursive: true, withFileTypes: true })) {
    if (/electron/i.test(file.name)) assert.match(file.name, /^Electron Framework(\.framework)?$/)
    if (file.name.endsWith('.app')) plists.push(join(file.parentPath, file.name, 'Contents/Info.plist'))
  }
  assert.equal(plists.length, 5, 'the window and four helpers')
  run('plutil', '-lint', ...plists)
  const info = JSON.parse(run('plutil', '-convert', 'json', '-o', '-', plists[0]))
  assert.equal(info.CFBundleIdentifier, 'dev.jetto.desktop')
  assert.equal(info.LSMinimumSystemVersion, '13.3')
  for (const place of ['Microphone', 'DocumentsFolder', 'DesktopFolder', 'DownloadsFolder', 'NetworkVolumes', 'RemovableVolumes'])
    assert.match(info['NS' + place + 'UsageDescription'], /^So .+\.$/)
  assert.equal(info.CFBundleIconFile, 'Jetto.icns')
  assert(readFileSync(join(resources, info.CFBundleIconFile)).subarray(16).equals(readFileSync(join(root, 'apps/desktop/icons/icon.png'))))
  for (const name of ['LICENSE', 'LICENSES.chromium.html'])
    assert(readFileSync(join(resources, name)).equals(readFileSync(join(root, 'apps/window/node_modules/electron/dist', name))), name)
  const notices = readFileSync(join(resources, 'third-party.txt'), 'utf8')
  for (const name of ['transcribe-cpp-sys ', 'tokio ', 'react-dom ', 'LICENSES.chromium.html']) assert(notices.includes(name), name)
  assert.doesNotMatch(notices, /WebView2 loader|\btauri \d+\./)

  const { getCurrentFuseWire, FuseV1Options: Fuse, FuseState } = createRequire(join(root, 'apps/window/package.json'))('@electron/fuses')
  const wire = await getCurrentFuseWire(app)
  for (const key of ['RunAsNode', 'EnableNodeOptionsEnvironmentVariable', 'EnableNodeCliInspectArguments', 'GrantFileProtocolExtraPrivileges'])
    assert.equal(wire[Fuse[key]], FuseState.DISABLE, key)
  assert.equal(wire[Fuse.OnlyLoadAppFromAsar], FuseState.ENABLE)
}

async function until(test, what) {
  for (const start = Date.now(); !test(); await wait(100))
    if (Date.now() - start > 30_000) throw Error('Waited too long for ' + what)
}

// Launch Services can know several copies of Jetto. Quit only the process opened from this installation.
function running(app) {
  return Number(apple(`
    const apps = $.NSRunningApplication.runningApplicationsWithBundleIdentifier('dev.jetto.desktop')
    let pid = 0
    for (let i = 0; i < apps.count; i++) {
      const item = apps.objectAtIndex(i)
      if (ObjC.unwrap(item.bundleURL.path) === ${JSON.stringify(app)}) pid = item.processIdentifier
    }
    pid`))
}

function visible(pid) {
  return apple(`ObjC.import('CoreGraphics')
    const windows = ObjC.deepUnwrap(ObjC.castRefToObject($.CGWindowListCopyWindowInfo(1, 0)))
    windows.some(w => w.kCGWindowOwnerPID === ${pid} && w.kCGWindowLayer === 0 &&
      w.kCGWindowBounds.Width >= 480 && w.kCGWindowBounds.Height >= 400)`) === 'true'
}

function children(pid) {
  const all = []
  for (const line of run('ps', '-axww', '-o', 'pid=,ppid=,comm=').split('\n')) {
    const fields = /^\s*(\d+)\s+(\d+)\s+(.+)$/.exec(line)
    if (fields) all.push({ id: +fields[1], parent: +fields[2], name: basename(fields[3]) })
  }
  const ours = new Set([pid])
  for (const parent of ours) for (const child of all) if (child.parent === parent) ours.add(child.id)
  const names = all.filter(p => ours.has(p.id)).map(p => p.name)
  assert(names.includes('jetto-engine'), 'the running engine')
  assert(names.some(n => n.startsWith('Jetto Helper')), 'a running Jetto helper')
  for (const name of names) assert.doesNotMatch(name, /electron/i)
  console.log('Running programs: ' + names.join(', '))
}

async function open(app, folder) {
  const data = join(folder, 'data'), script = join(folder, 'run.cjs'), ran = join(folder, 'ran')
  const probe = createServer()
  probe.listen(0, '127.0.0.1')
  await once(probe, 'listening')
  const { port } = probe.address()
  await new Promise(done => probe.close(done))
  writeFileSync(script, "require('node:fs').writeFileSync(" + JSON.stringify(ran) + ", 'ran')")
  let pid
  try {
    run('/usr/bin/open', '-n', '--env', 'JETTO_DATA=' + data, '--env', 'JETTO_POS=20,40', '--env', 'ELECTRON_RUN_AS_NODE=1',
      app, '--args', script, '--fake', '--remote-debugging-port=' + port)
    await until(() => {
      assert(!existsSync(ran), 'the normal app ran a Node script')
      pid ||= running(app)
      return pid && existsSync(join(data, 'engine.address')) && engineLives(data) && visible(pid)
    }, 'the installed window and its engine')
    children(pid)
    assert(!existsSync(join(data, 'webview/chromium/DevToolsActivePort')))
    const socket = connect(port, '127.0.0.1')
    try { await assert.rejects(once(socket, 'connect'), { code: 'ECONNREFUSED' }) }
    finally { socket.destroy() }
    apple(`$.NSRunningApplication.runningApplicationWithProcessIdentifier(${pid}).terminate`)
    await until(() => !running(app) && !engineLives(data), 'Quit to stop the window and its engine')
    assert(existsSync(join(data, 'window.json')), 'Quit saved the position')
    assert(!existsSync(ran))
    console.log('The window opened with its engine and quit. No Node script ran and the debugging port stayed closed.')
  } finally {
    if (pid && running(app) === pid) process.kill(pid, 'SIGKILL')
    if (engineLives(data)) spawnSync(join(app, 'Contents/MacOS/jetto-engine'), ['--stop'], {
      env: { ...process.env, JETTO_DATA: data }, timeout: 25_000, stdio: 'ignore',
    })
  }
}

async function trial(dir, testing) {
  const top = mkdtempSync('/private/tmp/jetto-mac-'), mount = join(top, 'mount')
  const image = join(dir, 'Jetto-macos-' + process.arch + '.dmg')
  const from = join(top, 'From image'), archive = join(top, 'From archive')
  const install = () => execFileSync('/bin/sh', [join(import.meta.dirname, 'install.sh')], {
    env: { ...process.env, JETTO_DIR: archive, JETTO_FROM: dir }, timeout: 120_000, encoding: 'utf8',
  })
  try {
    mkdirSync(mount)
    mkdirSync(from)
    run('hdiutil', 'attach', '-quiet', '-readonly', '-nobrowse', '-noautoopen', '-mountpoint', mount, image)
    try {
      verify(join(mount, 'Jetto.app'))
      run('ditto', join(mount, 'Jetto.app'), join(from, 'Jetto.app'))
    } finally {
      try { run('hdiutil', 'detach', mount, '-quiet') }
      catch { run('hdiutil', 'detach', mount, '-force', '-quiet') }
    }
    assert.match(install(), /code signature ok/)
    if (!testing) {
      const app = join(archive, 'Jetto.app'), first = statSync(app).ino
      // A browser marks what it downloads, and unpacking passes the mark on to every file and link.
      const download = join(dir, 'Jetto-macos-' + process.arch + '.tar.gz'), mark = 'com.apple.quarantine'
      run('xattr', '-w', mark, '0083;65a00000;Safari;11111111-1111-1111-1111-111111111111', download)
      const said = install()
      run('xattr', '-d', mark, download)
      assert.match(said, /replaced Jetto /)
      assert.match(said, /removed the quarantine flag/)
      assert.equal(execFileSync('find', [app, '-xattrname', mark], { encoding: 'utf8' }), '')
      assert.notEqual(statSync(app).ino, first, 'the second installation replaced the first')
      assert.deepEqual(readdirSync(archive), ['Jetto.app'])
    }
    for (const folder of [from, archive]) {
      const app = join(folder, 'Jetto.app')
      console.log(basename(folder) + (testing ? ' (test build)' : ' (normal build)'))
      await check(app)
      if (testing) {
        const flows = folder === from ? 'open' : 'open,startup'
        execFileSync(process.execPath, ['ui/test/e2e/run.mjs', folder, '--electron', '--only', flows], {
          cwd: root, stdio: 'inherit', env: { ...process.env, E2E_INSTALLED: '1', E2E_OUT: join(root, 'window-results', basename(folder)) },
        })
      } else await open(app, folder)
      verify(app)
    }
  } finally { rmSync(top, { recursive: true, force: true }) }
}

if (process.platform !== 'darwin' || process.env.GITHUB_ACTIONS !== 'true' || process.env.RUNNER_ENVIRONMENT !== 'github-hosted')
  throw Error('Use a disposable Mac on GitHub.')
await trial(resolve(process.argv[2]), process.argv.includes('--test'))
