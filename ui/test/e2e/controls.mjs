import { spawnSync } from 'node:child_process'
import { assert, fact, windows } from './lib.mjs'

const mac = process.platform === 'darwin'
function systemHours() {
  const read = (program, ...args) => {
    const result = spawnSync(program, args, { encoding: 'utf8', windowsHide: true })
    if (result.status === 0) return result.stdout.trim()
  }
  if (windows) {
    const format = read('powershell.exe', '-NoProfile', '-NonInteractive', '-Command', '[CultureInfo]::CurrentCulture.DateTimeFormat.ShortTimePattern')
    assert.ok(format, 'the short time of Windows')
    return format.replace(/'[^']*'/g, '').includes('H') ? '24' : '12'
  }
  if (mac) {
    for (const hours of ['24', '12']) if (read('defaults', 'read', '-g', 'AppleICUForce' + hours + 'HourTime') === '1') return hours
    return null
  }
  const setting = read('gsettings', 'get', 'org.gnome.desktop.interface', 'clock-format')
  assert.match(setting, /^'(12|24)h'$/)
  return setting.slice(1, 3)
}

export default [
  ['F11 and the clock follow the desktop', async t => {
    await t.wait(() => t.w.outside().includes('Window shown.'), 'the visible window')
    const hours = systemHours()
    assert.equal(await t.run('window.jetto.call("clock_hours")'), hours)
    fact('The system clock uses ' + (hours ? hours + ' hours.' : 'the regional default.'))
    await t.run(() => {
      window.changes = []
      window.off = window.jetto.on('full_screen', full => changes.push(full))
    })
    assert.deepEqual(await t.run('changes'), [false])
    await t.key('F11')
    await t.until('!!document.querySelector(".title .clock") && !document.querySelector(".lights, .lit")', 'the full screen clock')
    await t.until(`(() => {
      const cycle = ${JSON.stringify(hours)} ?? (/^h1/.test(new Intl.DateTimeFormat(undefined, {hour: 'numeric'}).resolvedOptions().hourCycle) ? '12' : '24')
      const clock = new Intl.DateTimeFormat(undefined, cycle === '12' ? {hour: 'numeric', minute: '2-digit', hourCycle: 'h12'} : {hour: '2-digit', minute: '2-digit', hourCycle: 'h23'})
      return [0, 10000].some(ago => clock.format(Date.now() - ago) === document.querySelector('.clock').textContent)
    })()`, 'the time in the format of this computer')
    assert.equal(await t.run('document.fullscreenElement'), null, 'the window went full screen')
    await t.run(() => { window.jetto.on('full_screen', full => { window.late = full })() })
    assert.equal(await t.run('late'), true)
    await t.key('F11')
    await t.until('!document.querySelector(".clock")', 'the ordinary bar')
    assert.deepEqual(await t.run('changes'), [false, true, false])
    if (mac) await t.until('!!document.querySelector(".lights")', 'room for the three buttons again')
    await t.run('off()')
  }, { env: { JETTO_POS: undefined } }],
]
