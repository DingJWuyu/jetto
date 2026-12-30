// The dock forgets a count as soon as its sender leaves the session bus.
import { connect } from 'node:net'
import { posix } from 'node:path'

export function address(env: NodeJS.ProcessEnv) {
  // systemd puts the bus there for each user, also when a start from elsewhere passed on neither variable.
  const list = env.DBUS_SESSION_BUS_ADDRESS, dir = env.XDG_RUNTIME_DIR ?? '/run/user/' + process.geteuid?.()
  if (!list) return dir.startsWith('/') ? posix.join(dir, 'bus') : undefined
  for (const item of list.split(';')) {
    if (!item.startsWith('unix:')) continue
    const match = /(?:^|,)(path|abstract)=([^,]+)/.exec(item.slice(5))
    if (!match) continue
    try {
      const name = decodeURIComponent(match[2])
      if (!name.includes('\0')) return match[1] === 'abstract' ? '\0' + name : name
    } catch { /* Try the next address. */ }
  }
}

const dbus = 'org.freedesktop.DBus'
const align = (n: number, by: number) => Math.ceil(n / by) * by

// Both messages have a fixed layout. Header fields and dictionary entries start on an eight-byte boundary.
function message(serial: number, count?: number) {
  const bytes = Buffer.alloc(256), hello = count === undefined
  let at = 16
  function signature(s: string) {
    bytes[at++] = s.length
    at += bytes.write(s, at) + 1
  }
  function string(s: string) {
    at = bytes.writeUInt32LE(Buffer.byteLength(s), align(at, 4))
    at += bytes.write(s, at) + 1
  }
  function field(id: number, type: string, text: string) {
    at = align(at, 8)
    bytes[at++] = id
    signature(type)
    if (type === 'g') signature(text)
    else string(text)
  }
  bytes.set([0x6c, hello ? 1 : 4, hello ? 0 : 1, 1]) // Little-endian, method call or signal, flags, version.
  bytes.writeUInt32LE(serial, 8)
  field(1, 'o', hello ? '/org/freedesktop/DBus' : '/dev/jetto/desktop')
  field(2, 's', hello ? dbus : 'com.canonical.Unity.LauncherEntry')
  field(3, 's', hello ? 'Hello' : 'Update')
  if (hello) field(6, 's', dbus)
  else field(8, 'g', 'sa{sv}')
  bytes.writeUInt32LE(at - 16, 12)
  const body = at = align(at, 8)
  if (!hello) {
    string('application://dev.jetto.desktop')
    const length = align(at, 4)
    const entries = at = align(length + 4, 8)
    string('count')
    signature('x')
    at = bytes.writeBigInt64LE(BigInt(count), align(at, 8))
    string('count-visible')
    signature('b')
    at = bytes.writeUInt32LE(Number(count > 0), align(at, 4))
    bytes.writeUInt32LE(at - entries, length)
  }
  bytes.writeUInt32LE(at - body, 4)
  return bytes.subarray(0, at)
}

// The bus first answers AUTH in text, then Hello in binary. Either reply can arrive a byte at a time.
export function greeting(write: (data: Buffer) => void, uid: number) {
  let auth = true, data = Buffer.alloc(0)
  write(Buffer.from('\0AUTH EXTERNAL ' + Buffer.from(String(uid)).toString('hex') + '\r\n'))
  return (part: Buffer) => {
    data = Buffer.concat([data, part])
    if (auth) {
      const end = data.indexOf('\r\n')
      if (end < 0) return data.length > 8192 ? false : undefined
      if (!data.toString('ascii', 0, end).startsWith('OK ')) return false
      auth = false
      data = data.subarray(end + 2)
      write(Buffer.concat([Buffer.from('BEGIN\r\n'), message(1)]))
    }
    if (data.length < 16) return
    if (data[0] !== 0x6c || data[1] !== 2 || data[3] !== 1) return false
    const size = 16 + align(data.readUInt32LE(12), 8) + data.readUInt32LE(4)
    if (size > 8192) return false
    if (data.length >= size) return true
  }
}

function open(path: string) {
  const socket = connect({ path })
  socket.unref()
  socket.on('error', () => socket.destroy())
  socket.setTimeout(2000, () => socket.destroy())
  const read = greeting(data => socket.write(data), process.getuid!())
  let serial = 1, pending: Buffer[] | undefined = []
  socket.on('data', function receive(part) {
    const ok = read(part)
    if (ok === undefined) return
    if (!ok) return socket.destroy()
    socket.setTimeout(0)
    socket.off('data', receive)
    for (const data of pending!) socket.write(data)
    pending = undefined
  })
  return {
    socket,
    count(n: number) {
      const data = message(++serial, n)
      if (pending) pending.push(data)
      else socket.write(data)
    },
  }
}

export function launcher() {
  let bus: ReturnType<typeof open> | undefined
  return (n: number) => {
    if (!bus && !n) return
    if (!bus || bus.socket.destroyed) {
      const path = address(process.env)
      if (!path) return
      bus = open(path)
    }
    bus.count(n)
  }
}
