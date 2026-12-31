// Empty executable files stand in for the program. No test launches one.
import assert from 'node:assert/strict'
import { chmodSync, copyFileSync, existsSync, linkSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, test, type TestContext } from 'node:test'
import { appImage, config, desktopEntry, trusted } from '../src/linux-startup.ts'
import { choice, startup } from '../src/startup.ts'

function program(t: TestContext, image = false) {
  const home = mkdtempSync(join(tmpdir(), 'jetto-desktop-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const exe = join(home, 'Jetto café & apps/jetto'), root = join(home, 'config')
  const folder = join(root, 'autostart'), file = join(folder, 'dev.jetto.desktop')
  mkdirSync(dirname(exe), { mode: 0o700 })
  writeFileSync(exe, '', { mode: 0o700 })
  const entry = desktopEntry(root, image)
  return { home, exe, root, folder, file, entry, login: choice(entry, exe) }
}

describe('Linux sign-in', { skip: process.platform !== 'linux' }, () => {
  test('only trusted owners and permissions', () => {
    const user = 1001
    for (const use of ['ancestor', 'personal', 'program'] as const) {
      assert.ok(!trusted(user, 1002, 0o755, use))
      assert.ok(!trusted(user, 1002, 0o1777, use))
      assert.ok(!trusted(user, user, 0o720, use))
      assert.ok(!trusted(user, 0, 0o777, use))
      assert.ok(trusted(user, user, 0o700, use))
    }
    assert.ok(trusted(user, 0, 0o1777, 'ancestor'))
    assert.ok(trusted(user, 0, 0o755, 'program'))
    assert.ok(!trusted(user, 0, 0o755, 'personal'))
    for (const use of ['personal', 'program'] as const) {
      assert.ok(!trusted(user, user, 0o1777, use))
      assert.ok(!trusted(user, 0, 0o1777, use))
    }
  })

  test('writable folders and entry are refused in place', t => {
    const { root, folder, file, login } = program(t)
    login.set(true)
    const bytes = readFileSync(file)
    for (const path of [root, folder, file]) {
      const original = statSync(path).mode
      for (const mode of [0o770, 0o1777]) {
        chmodSync(path, mode)
        assert.ok(!login.on())
        assert.throws(() => login.set(true))
        assert.throws(() => login.set(false))
        assert.deepEqual(readFileSync(file), bytes)
        assert.equal(statSync(path).mode & 0o7777, mode)
      }
      chmodSync(path, original)
    }
  })

  test('login cannot target a replaceable program', t => {
    const { home, exe, root, file, entry, login } = program(t)
    const link = join(home, 'link')
    symlinkSync(exe, link)
    assert.throws(() => choice(entry, link).set(true))
    for (const path of [exe, dirname(exe)]) {
      chmodSync(path, 0o777)
      assert.throws(() => login.set(true))
      chmodSync(path, 0o700)
    }
    chmodSync(exe, 0o600)
    assert.throws(() => login.set(true))
    chmodSync(exe, 0o700)
    assert.ok(!existsSync(root))
    login.set(true)
    rmSync(exe)
    login.set(false)
    assert.ok(!existsSync(file))
  })

  test('an unsafe XDG root does not redirect or fall back to home', t => {
    const { home, exe } = program(t)
    const shared = join(home, 'shared'), link = join(home, 'alias')
    mkdirSync(shared)
    chmodSync(shared, 0o777)
    symlinkSync(shared, link)
    for (const path of [shared, link, home + '/missing/../elsewhere']) {
      const login = startup(home, { HOME: home, XDG_CONFIG_HOME: path }, exe)
      assert.throws(() => login.set(true))
      assert.throws(() => login.set(false))
    }
    assert.deepEqual(readdirSync(shared), [])
    assert.ok(!existsSync(join(home, '.config')))
    assert.ok(!existsSync(join(home, 'missing')))
  })

  test('an unpacked archive starts at sign-in through the same script as its menu entry', t => {
    const { home, exe: script, root, entry } = program(t)
    const bin = join(dirname(script), 'app'), exe = join(bin, 'jetto')
    mkdirSync(bin, { mode: 0o700 })
    writeFileSync(exe, '', { mode: 0o700 })
    const login = startup(home, { XDG_CONFIG_HOME: root }, exe)
    login.set(true)
    assert.equal(entry.read(), `"${script}" --tray`)
    login.uninstall()
    assert.equal(entry.read(), undefined)
    for (const path of [script, exe, bin]) {
      chmodSync(path, 0o777)
      assert.throws(() => startup(home, { XDG_CONFIG_HOME: root }, exe).set(true))
      chmodSync(path, 0o700)
    }
    rmSync(script)
    startup(home, { XDG_CONFIG_HOME: root }, exe).set(true)
    assert.equal(entry.read(), `"${exe}" --tray`, 'an ordinary program in a folder called app')
  })

  test('an AppImage starts by its own file and is followed', t => {
    const { home, exe, root, entry } = program(t, true)
    const { uid, gid } = statSync(exe)
    if (uid === gid && uid !== 0) {
      chmodSync(exe, 0o775)
      assert.throws(() => choice(desktopEntry(root, false), exe).set(true))
    } else chmodSync(exe, 0o755)
    const env = { XDG_CONFIG_HOME: root, APPIMAGE: exe, APPDIR: '/tmp/.mount_Jetto' }
    const inside = env.APPDIR + '/usr/lib/jetto/jetto'
    startup(home, env, inside).set(true)
    assert.equal(entry.read(), `"${exe}" --tray`)
    const moved = join(home, 'Jetto.AppImage')
    copyFileSync(exe, moved)
    const next = startup(home, { ...env, APPIMAGE: moved }, inside)
    next.follow()
    assert.equal(entry.read(), `"${exe}" --tray`)
    assert.throws(() => next.set(true))
    rmSync(exe)
    next.follow()
    assert.equal(entry.read(), `"${moved}" --tray`)
    chmodSync(moved, 0o777)
    next.set(false)
    assert.throws(() => next.set(true))
  })

  test('only the AppImage that this program runs from counts', t => {
    const { home, exe } = program(t)
    const env = { APPIMAGE: exe, APPDIR: '/tmp/.mount_Jetto' }, inside = env.APPDIR + '/usr/lib/jetto/jetto'
    assert.equal(appImage(inside, env), exe)
    assert.equal(appImage('/opt/jetto/jetto', env), undefined)
    assert.equal(appImage(inside, { ...env, APPIMAGE: 'Jetto.AppImage' }), undefined)
    assert.equal(appImage(inside, { ...env, APPIMAGE: join(home, 'gone') }), undefined)
  })

  test('config is absolute and per user', () => {
    const HOME = '/home/test'
    assert.equal(config({ XDG_CONFIG_HOME: '/example/config', HOME }), '/example/config')
    for (const xdg of [undefined, '', 'relative']) assert.equal(config({ XDG_CONFIG_HOME: xdg, HOME }), HOME + '/.config')
    assert.equal(config({ HOME: 'relative' }), undefined)
    assert.equal(config({}), undefined)
    for (const key of ['SNAP', 'FLATPAK_ID']) assert.equal(startup('', { HOME, [key]: '' }).on(), null)
  })

  test('an explicit choice only and a single quoted program', t => {
    const { home, exe, root, folder, file, login, entry } = program(t)
    login.follow()
    assert.equal(login.on(), false)
    login.set(false)
    assert.ok(!existsSync(root))
    login.set(true)
    assert.ok(login.on())
    const exact = `[Desktop Entry]\nType=Application\nName=Jetto\nTerminal=false\nX-Jetto-Managed=true\nExec="${exe}" --tray\n`
    assert.equal(readFileSync(file, 'utf8'), exact)
    assert.equal(statSync(file).mode & 0o077, 0)
    const other = join(home, 'another')
    linkSync(exe, other)
    const next = choice(entry, other)
    next.follow()
    assert.equal(readFileSync(file, 'utf8'), exact)
    login.set(true)
    assert.throws(() => next.set(true))
    rmSync(exe)
    next.follow()
    assert.equal(readFileSync(file, 'utf8'), exact)
    login.set(false)
    login.set(false)
    assert.ok(!login.on())
    assert.deepEqual(readdirSync(folder), [])
  })

  test('paths cannot add fields, arguments or replacements', t => {
    const { root, entry } = program(t)
    for (const bad of ['relative', '/a\nExec=/other', '/x\r', '/app" --other', '/%u', '/a=b', '/a\\b', '/a$b', '/a`b',
      '/tmp/.mount_test/usr/bin/jetto']) assert.throws(() => choice(entry, bad).set(true), /simpler name/)
    assert.throws(() => choice(entry, Buffer.from([47, 255]).toString()).set(true), /valid text/)
    assert.ok(!existsSync(root))
  })

  test('an interrupted publish can leave a stale temporary file', t => {
    const { folder, file, login } = program(t)
    login.set(true)
    const bytes = readFileSync(file), tmp = join(folder, `dev.jetto.${process.pid}.tmp`)
    linkSync(file, tmp)
    assert.ok(login.on())
    login.set(false)
    assert.ok(!login.on())
    assert.throws(() => login.set(true))
    assert.deepEqual(readFileSync(tmp), bytes)
    assert.ok(!existsSync(file))
  })

  test('desktop overrides and foreign files survive', t => {
    const { file, login } = program(t)
    login.set(true)
    const line = readFileSync(file, 'utf8')
    for (const other of [line + 'Hidden=true\n', line + 'X-GNOME-Autostart-enabled=false\n', line + 'Exec=/another\n',
      '[Desktop Entry]\nExec=/unrelated\n', 'x'.repeat(30_000)]) {
      writeFileSync(file, other)
      assert.ok(!login.on())
      login.follow()
      assert.throws(() => login.set(true))
      assert.throws(() => login.set(false))
      assert.equal(readFileSync(file, 'utf8'), other)
    }
  })

  test('no redirected writes or deletion of a link', t => {
    const { home, root, folder, file, login } = program(t)
    const target = join(home, 'elsewhere')
    mkdirSync(target)
    mkdirSync(root, { mode: 0o700 })
    symlinkSync(target, folder)
    assert.throws(() => login.set(true))
    assert.deepEqual(readdirSync(target), [])
    unlinkSync(folder)
    mkdirSync(folder, { mode: 0o700 })
    const another = join(target, 'other')
    writeFileSync(another, 'keep me')
    symlinkSync(another, file)
    assert.throws(() => login.set(true))
    assert.throws(() => login.set(false))
    assert.ok(lstatSync(file).isSymbolicLink())
    assert.equal(readFileSync(another, 'utf8'), 'keep me')
  })
})
