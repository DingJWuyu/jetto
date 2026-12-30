// GNOME can have a watcher without a panel. Ask whether a host actually shows the icons.
import { readFile } from 'node:fs/promises'
import { connect } from 'node:net'
import { homedir, hostname } from 'node:os'
import { join } from 'node:path'
import { answer } from './process.ts'

const watcher = 'org.kde.StatusNotifierWatcher', path = '/StatusNotifierWatcher', host = 'IsStatusNotifierHostRegistered'

export async function panel(run = answer) {
  const reply = await run('gdbus', ['call', '--session', '--timeout', '2', '--dest', watcher, '--object-path', path,
    '--method', 'org.freedesktop.DBus.Properties.Get', watcher, host])
  if (reply) return reply === '(<true>,)'
  return await run('busctl', ['--user', '--timeout=2s', 'get-property', watcher, path, watcher, host]) === 'b true'
}

const method = 'MIT-MAGIC-COOKIE-1'

// Xauthority records have big-endian lengths even on a little-endian connection.
export function cookie(bytes: Buffer, display: string) {
  let at = 0
  const short = () => { const n = bytes.readUInt16BE(at); at += 2; return n }
  const field = () => { const n = short(); at += n; return bytes.subarray(at - n, at) }
  const local = process.env.XAUTHLOCALHOSTNAME || hostname()
  while (at < bytes.length) {
    const family = short(), address = field().toString(), number = field().toString(), name = field(), value = field()
    if (family !== 65535 && (family !== 256 || address !== local)) continue
    if (at <= bytes.length && (!number || number === display) && name.toString() === method && value.length === 16) return value
  }
}

const padded = (n: number) => (n + 3) & ~3

async function hello(display: string) {
  let key: Buffer | undefined
  try { key = cookie(await readFile(process.env.XAUTHORITY || join(homedir(), '.Xauthority')), display) }
  catch { /* A local server can also admit this user without a cookie. */ }
  const name = key ? method : ''
  const request = Buffer.alloc(12 + padded(name.length) + (key?.length ?? 0))
  request[0] = 0x6c // Little-endian, version 11.
  request[2] = 11
  request[6] = name.length
  request[8] = key?.length ?? 0
  request.write(name, 12)
  key?.copy(request, 12 + padded(name.length))
  return request
}

// On X11, i3 and tint2 own this selection. Ask only the local server, and create no atom.
export async function oldTray(display = process.env.DISPLAY) {
  const number = /^(?:unix)?:([0-9]+)(?:\.[0-9]+)?$/.exec(display ?? '')?.[1]
  if (!number) return false
  const setup = await hello(number)
  const path = '/tmp/.X11-unix/X' + number
  const socket = connect(path)
  const timer = setTimeout(() => socket.destroy(), 2000)
  try {
    socket.write(setup)
    let step = 0, buffer = Buffer.alloc(0)
    for await (const part of socket) {
      buffer = Buffer.concat([buffer, part])
      if (buffer[0] !== 1) return false
      if (!step) {
        if (buffer.length < 8 || buffer.length < 8 + buffer.readUInt16LE(6) * 4) continue
        const name = '_NET_SYSTEM_TRAY_S0'
        const atom = Buffer.alloc(8 + padded(name.length))
        atom[0] = 16 // InternAtom, only if it exists.
        atom[1] = 1
        atom[2] = atom.length / 4
        atom[4] = name.length
        atom.write(name, 8)
        socket.write(atom)
      } else {
        if (buffer.length < 32) continue
        if (buffer.readUInt16LE(2) !== step) return false
        const id = buffer.readUInt32LE(8)
        if (!id || step === 2) return !!id
        const owner = Buffer.from([23, 0, 2, 0, 0, 0, 0, 0]) // GetSelectionOwner
        owner.writeUInt32LE(id, 4)
        socket.write(owner)
      }
      step++
      buffer = Buffer.alloc(0)
    }
  } catch { /* The display disappeared or could not be opened. */ }
  finally { clearTimeout(timer); socket.destroy() }
  return false
}

export async function shown() {
  if (await panel()) return 'panel'
  if (await oldTray()) return 'x11'
}

// The Ubuntu dock and KDE listen for this signal. Send in order even if the session bus is slow.
export function launcher() {
  let next = Promise.resolve('')
  return (n: number) => {
    next = next.then(() => answer('gdbus', ['emit', '--session', '--object-path', '/dev/jetto/desktop',
      '--signal', 'com.canonical.Unity.LauncherEntry.Update', 'application://dev.jetto.desktop',
      "{'count': <int64 " + n + ">, 'count-visible': <" + (n > 0) + ">}"]))
    return next
  }
}
