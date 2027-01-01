// A different key in each fresh folder. The real release tool writes the lists and packages served to the window.
import { execFileSync } from 'node:child_process'
import { generateKeyPairSync } from 'node:crypto'
import { chmodSync, createReadStream, mkdirSync, readFileSync, truncateSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { LIST } from '../../../apps/window/src/source.ts'
import { checkout, numbered, releaseFolder } from '../../../packaging/made-up-release.mjs'
import { root, windows } from './lib.mjs'

const mac = process.platform === 'darwin'
export const current = /^version = "([^"]+)"/m.exec(readFileSync(join(root, 'Cargo.toml'), 'utf8'))[1]
export const next = current.replace(/\d+$/, n => String(+n + 1))
const list = (windows ? 'windows-x64' : mac ? 'macos-' + process.arch : 'linux-x64') + LIST
const other = (windows ? 'linux-x64' : 'windows-x64') + LIST

export function address(at, every) {
  const { publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
  const { x, y } = publicKey.export({ format: 'jwk' })
  const key = Buffer.concat([x, y].map(part => Buffer.from(part, 'base64url'))).toString('hex')
  return `${at}/ ${key} ${every}`
}

export function installed(top, mark = true) {
  function put(path) {
    const file = join(top, path)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, '')
    return file
  }
  if (windows) {
    if (mark) put('Jetto/uninstall.exe')
    return put('Jetto/jetto.exe')
  }
  if (mac) {
    if (mark) put('Jetto.app/Contents/Info.plist')
    return put('Jetto.app/Contents/MacOS/jetto')
  }
  if (mark) {
    put('Jetto/jetto')
    put('Jetto/LICENSE.txt')
    put('Jetto/third-party.txt')
    put('Jetto/app/resources/app.asar')
  }
  put('Jetto/app/jetto-engine')
  return put('Jetto/app/jetto')
}

// `list` is how the lists of the program under test end. That changes with each new release key.
export function signer(top, name, list = LIST) {
  const folder = join(top, name), privateKey = join(top, name + '.pem')
  const tool = (repo, ...args) => execFileSync(process.execPath, [join(repo, 'packaging/release.mjs'), ...args], {
    windowsHide: true, stdio: 'pipe', env: { ...process.env, JETTO_KEY_PASSWORD: 'a test password only' },
  })
  tool(root, 'key', privateKey)
  const key = readFileSync(join(top, name + '-public.txt'), 'utf8').trim()
  checkout(folder, current, key, undefined, { list })
  return {
    key,
    release(version, large) {
      numbered(folder, version)
      const dir = releaseFolder(folder, join(top, name + '-' + version)), out = join(dir, 'signed')
      if (large) truncateSync(join(dir, 'sign-in/Jetto-linux-x64.tar.xz'), 150_000_000)
      tool(folder, 'sign-all', join(dir, 'sign-in'), privateKey, join(dir, 'news.txt'), '--out', out)
      return out
    },
  }
}

// A failure of the list and one of the installer have different meanings.
export function releases(name, run, { same, stranger, large, every = 60_000, space, manual, recent, busy } = {}) {
  let latest, previous, foreign, file, mode = same ? 'same' : 'good'
  const headers = []
  return [name, t => run(t, {
    list, file, headers, path: join(t.data, 'update', file), signed: join(latest, file),
    serve: what => { mode = what },
  }), {
    seed({ top, data, at }) {
      const owner = signer(top, 'owner')
      latest = owner.release(next, large)
      file = JSON.parse(readFileSync(join(latest, list), 'utf8').split('\n')[1]).file
      if (same) previous = owner.release(current)
      if (stranger) foreign = signer(top, 'stranger').release(next)
      const program = installed(top)
      if (manual && !windows) chmodSync(join(top, mac ? 'Jetto.app' : 'Jetto'), 0o555)
      if (recent) {
        mkdirSync(join(data, 'update'), { mode: 0o700 })
        writeFileSync(join(data, 'update/state.json'), JSON.stringify({ looked: Date.now() }))
      }
      return {
        JETTO_TEST_PROGRAM: program, JETTO_UPDATES: `${at}/ ${owner.key} ${every}`, JETTO_TEST_FREE: space,
        JETTO_TEST_MANUAL: manual && windows ? '1' : undefined, JETTO_FAKE_COMMAND_GATE: busy ? '1' : undefined,
      }
    },
    web(url, req, res) {
      headers.push(req.headers)
      const need = url.pathname.slice(1), isList = need === list
      if ((!isList && need !== file) || mode === (isList ? 'no list' : 'no package')) { res.writeHead(404).end(); return }
      if (mode === 'redirect') { res.writeHead(302, { location: 'http://' + req.headers.host + '/forbidden' }).end(); return }
      if (isList) {
        if (mode === 'slow list') return
        // Even a cookie from the first request must not go back with the download.
        res.setHeader('Set-Cookie', 'test=ignored; Path=/')
        const dir = mode === 'stranger' ? foreign : mode === 'same' ? previous : latest
        const body = readFileSync(join(dir, mode === 'another' ? other : list))
        if (mode === 'changed list') body[body.indexOf('Faster')] ^= 1
        res.end(mode === 'too long' ? Buffer.alloc(65537) : body)
      } else if (large) createReadStream(join(latest, file)).pipe(res)
      else {
        const body = readFileSync(join(latest, file))
        if (mode === 'changed package') body[0] ^= 1
        if (mode === 'half') {
          res.writeHead(200, { 'content-length': body.length, connection: 'close' })
          res.end(body.subarray(0, Math.floor(body.length / 2)))
        } else res.end(body)
      }
    },
  }]
}
