// Only the disposable Ubuntu runner may change the system. Every sudo call is noninteractive.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash, createPrivateKey, sign } from 'node:crypto'
import { accessSync, constants, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { longestList } from '../../apps/window/src/release.ts'
import { signer } from '../../apps/window/test/signer.ts'
import { sandboxed } from './sandbox-test.mjs'

const program = '/opt/jetto/jetto'
function runner() {
  const env = process.env
  assert.equal(env.GITHUB_ACTIONS, 'true')
  assert.equal(env.RUNNER_ENVIRONMENT, 'github-hosted')
  assert.equal(process.platform, 'linux')
  assert.equal(execFileSync('id', ['-un'], { encoding: 'utf8' }).trim(), 'runner')
  assert.equal(readFileSync('/proc/sys/kernel/apparmor_restrict_unprivileged_userns', 'utf8').trim(), '1')
}

function sudo(...args) {
  runner()
  return execFileSync('sudo', ['-n', ...args], { encoding: 'utf8', timeout: 120_000 }).trim()
}

function put(path, input) {
  runner()
  execFileSync('sudo', ['-n', 'tee', path], { input, stdio: ['pipe', 'ignore', 'inherit'] })
}

// Start with the AppArmor permission already granted to this exact outer file.
export function sandbox(path) {
  runner()
  assert.doesNotMatch(path, /[\r\n"\\*?[\]{}^@]/)
  const name = 'dev.jetto.' + createHash('sha256').update(path).digest('hex').slice(0, 8)
  const file = '/etc/apparmor.d/' + name
  const text = `abi <abi/4.0>,
include <tunables/global>
profile ${name} "${path}" flags=(unconfined) {
  userns,
}
`
  put(file, text)
  sudo('apparmor_parser', '-r', file)
  return pid => {
    assert.equal(readFileSync(file, 'utf8'), text)
    assert.ok(sandboxed(pid))
  }
}

export function permission(allow) {
  put('/etc/polkit-1/rules.d/00-jetto-test.rules', `polkit.addRule(function (action, subject) {
    if (action.id === 'org.freedesktop.policykit.exec' && action.lookup('program') === '${program}' && subject.user === 'runner')
      return polkit.Result.${allow ? 'YES' : 'NO'}
  })
`)
  sudo('systemctl', 'restart', 'polkit')
}

export function installDeb(file) {
  sudo('apt-get', 'install', '--yes', '--no-remove', '--no-install-recommends', file)
  assert.equal(sudo('stat', '-c', '%u:%g:%a', '/opt/jetto/chrome-sandbox'), '0:0:4755')
}

export function debIntact(version) {
  assert.equal(execFileSync('dpkg-query', ['-W', '-f=${Version} ${Status}', 'jetto'], { encoding: 'utf8' }), version + ' install ok installed')
  assert.equal(sudo('dpkg', '--verify', 'jetto'), '')
  assert.deepEqual(readdirSync('/var/cache').filter(name => name.startsWith('jetto-update.')), [])
  for (const path of ['/root/.jetto', '/root/.config/Jetto', '/root/.config/jetto']) sudo('test', '!', '-e', path)
}

// Run the real privileged entry point without a display. Distinguish an unsafe installation from rejected input
// and from ever reaching apt-get, even with a package that apt-get itself would refuse.
export function rootRefusals(keys, mine, version) {
  runner()
  const body = Buffer.from('The package in this test'), other = signer()
  const release = {
    what: 'jetto linux-x64-deb', version, file: 'Jetto-linux-x64.deb', news: [],
    sha256: createHash('sha256').update(body).digest('hex'), size: body.length,
  }
  const privateKey = createPrivateKey({ key: readFileSync(join(keys, 'new.pem')), passphrase: 'only for this test' })
  function signed(version) {
    const json = Buffer.from(JSON.stringify({ ...release, version }))
    const signature = sign('sha256', json, { key: privateKey, dsaEncoding: 'ieee-p1363' })
    return Buffer.concat([Buffer.from(signature.toString('hex') + '\n'), json])
  }
  function refuse(list, bytes = body, status = 2) {
    const length = Buffer.alloc(4)
    length.writeUInt32BE(list.length)
    const result = spawnSync('sudo', ['-n', 'env', '-i', 'JETTO_UPDATES=http://127.0.0.1:1/ ' + other.point,
      program, '--install-deb', '--no-sandbox'], { input: Buffer.concat([length, list, bytes]), timeout: 20_000 })
    assert.equal(result.status, status, result.stderr.toString().slice(-300))
  }
  refuse(other.list(release))
  refuse(signed(mine))
  refuse(signed('0.0.1'))
  refuse(signed(version), Buffer.alloc(body.length))
  refuse(Buffer.alloc(longestList + 1))
  for (const path of [program, '/opt/jetto/resources/app.asar', '/opt/jetto/resources']) {
    const mode = sudo('stat', '-c', '%a', path)
    try {
      // The runner can belong to the file's group. In that case the other bits have no effect.
      sudo('chmod', 'go+w', path)
      accessSync(path, constants.W_OK)
      refuse(signed(version), body, 1)
    } finally { sudo('chmod', mode, path) }
  }
  debIntact(mine)
}
