// The Linux session bus for launcher counts and notifications. Each has its own connection.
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

export const dbus = 'org.freedesktop.DBus'
const align = (n: number, by: number) => Math.ceil(n / by) * by
type Hints = Record<string, string | boolean | bigint>
type Value = string | number | string[] | Hints

// We send method calls and one signal. Strings have byte lengths. Array lengths leave out the first alignment gap.
function message(serial: number, to: string, iface: string, member: string, signature = '', values: Value[] = []) {
  let bytes = Buffer.alloc(256), at = 16
  function space(size: number, by = 1) {
    const start = align(at, by)
    at = start + size
    if (at > bytes.length) {
      const more = Buffer.alloc(Math.max(2 * bytes.length, at))
      bytes.copy(more)
      bytes = more
    }
    return start
  }
  function number(n: number) {
    const pos = space(4, 4)
    bytes.writeUInt32LE(n >>> 0, pos)
    return pos
  }
  function string(text: string, short = false) {
    const size = Buffer.byteLength(text)
    if (short) { const pos = space(1); bytes[pos] = size }
    else number(size)
    const pos = space(size + 1)
    bytes.write(text, pos)
  }
  function field(id: number, type: string, text: string) {
    const pos = space(1, 8)
    bytes[pos] = id
    string(type, true)
    string(text, type === 'g')
  }
  bytes.set([0x6c, to ? 1 : 4, to ? 0 : 1, 1])
  bytes.writeUInt32LE(serial, 8)
  field(1, 'o', to ? '/' + iface.replaceAll('.', '/') : '/dev/jetto/desktop')
  field(2, 's', iface)
  field(3, 's', member)
  if (to) field(6, 's', to)
  if (signature) field(8, 'g', signature)
  bytes.writeUInt32LE(at - 16, 12)
  const body = space(0, 8)
  for (const v of values) {
    if (typeof v === 'string') string(v)
    else if (typeof v === 'number') number(v)
    else {
      const length = number(0), start = space(0, Array.isArray(v) ? 4 : 8)
      if (Array.isArray(v)) for (const text of v) string(text)
      else for (const [key, val] of Object.entries(v)) {
        space(0, 8)
        string(key)
        if (typeof val === 'string') { string('s', true); string(val) }
        else if (typeof val === 'boolean') { string('b', true); number(+val) }
        else {
          string('x', true)
          const pos = space(8, 8)
          bytes.writeBigInt64LE(val, pos)
        }
      }
      bytes.writeUInt32LE(at - start, length)
    }
  }
  bytes.writeUInt32LE(at - body, 4)
  return bytes.subarray(0, at)
}

const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
function check(ok: unknown): asserts ok {
  if (!ok) throw new Error('Invalid session bus message.')
}

function packet(bytes: Buffer) {
  let at = 16
  function number() {
    at = align(at, 4) + 4
    return bytes.readUInt32LE(at - 4)
  }
  function string(short = false) {
    const size = short ? bytes.readUInt8(at++) : number()
    const start = at
    at += size + 1
    check(bytes[at - 1] === 0)
    const text = utf8.decode(bytes.subarray(start, at - 1))
    check(!text.includes('\0'))
    return text
  }
  const end = 16 + bytes.readUInt32LE(12), fields = new Map<number, string>()
  let reply = 0
  while (at < end) {
    at = align(at, 8)
    const id = bytes.readUInt8(at++), type = string(true)
    check(id && !fields.has(id))
    if (id === 5 && type === 'u') { check(!reply); reply = number() }
    else if (id === 9 && type === 'u') check(number() === 0)
    else {
      check(type === (id === 1 ? 'o' : id === 8 ? 'g' : 's'))
      fields.set(id, string(type === 'g'))
    }
  }
  check(at === end && fields.get(7))
  const kind = bytes[1], signature = fields.get(8) ?? ''
  check(kind === 4 ? !reply && fields.get(1) && fields.get(2) && fields.get(3) : reply && (kind === 2 || fields.get(4)))
  at = align(end, 8)
  const values: (string | number | string[])[] = []
  if (signature === 'as') {
    const size = number(), stop = at + size, strings: string[] = []
    check(stop === bytes.length)
    while (at < stop) strings.push(string())
    values.push(strings)
  } else {
    check(/^[us]*$/.test(signature))
    for (const type of signature) values.push(type === 's' ? string() : number())
  }
  check(at === bytes.length)
  return { kind, reply, sender: fields.get(7)!, path: fields.get(1), iface: fields.get(2), member: fields.get(3), signature, values }
}
export type Packet = ReturnType<typeof packet>

// AUTH is text. From BEGIN on, one read can hold a fraction of a reply or several replies and signals.
export function conversation(write: (data: Buffer) => void, uid: number, receive: (p: Packet) => void) {
  let auth = true, data = Buffer.alloc(0)
  write(Buffer.from('\0AUTH EXTERNAL ' + Buffer.from(String(uid)).toString('hex') + '\r\n'))
  return (part: Buffer) => {
    data = Buffer.concat([data, part])
    if (auth) {
      const end = data.indexOf('\r\n')
      if (end < 0) { check(data.length <= 8192); return }
      check(/^OK [0-9a-f]{32}$/i.test(data.toString('latin1', 0, end)))
      auth = false
      data = data.subarray(end + 2)
      write(Buffer.concat([Buffer.from('BEGIN\r\n'), message(1, dbus, dbus, 'Hello')]))
    }
    while (data.length >= 16) {
      check(data[0] === 0x6c && data[1] >= 2 && data[1] <= 4 && data[3] === 1 && data.readUInt32LE(8))
      const size = 16 + align(data.readUInt32LE(12), 8) + data.readUInt32LE(4)
      check(size <= 128 * 1024 * 1024) // The D-Bus message limit.
      if (data.length < size) return
      receive(packet(data.subarray(0, size)))
      data = data.subarray(size)
    }
  }
}

// The other side may still carry out a call after its time is over.
export class Late extends Error {}

export async function session(signal: (p: Packet) => void, late?: (p: Packet) => void) {
  const path = address(process.env)
  if (!path) throw new Error('No session bus.')
  const socket = connect({ path })
  socket.unref()
  const expired = new Set<number>()
  let serial = 1, pending: ((p?: Packet, late?: boolean) => void) | undefined
  function expect(to: string, result: string) {
    check(!pending && !socket.destroyed)
    return new Promise<Packet>((resolve, reject) => {
      // Only this call expires. The connection still carries clicks for earlier notifications.
      const id = serial
      const timer = setTimeout(() => { expired.add(id); pending?.(undefined, true) }, 5000)
      pending = (p, late) => {
        clearTimeout(timer)
        pending = undefined
        if (late) return reject(new Late('Session bus call timed out.'))
        if (!p || p.kind === 3) return reject(new Error('Session bus call failed.'))
        if (p.signature !== result || ((to === dbus || to.startsWith(':')) && p.sender !== to)) {
          socket.destroy()
          reject(new Error('Unexpected session bus reply.'))
        } else resolve(p)
      }
    })
  }
  socket.on('error', () => socket.destroy())
  socket.on('close', () => pending?.())
  const hello = expect(dbus, 's')
  const read = conversation(bytes => socket.write(bytes), process.getuid!(), p => {
    // A signal in the same read as a reply must follow the caller that is waiting for that reply.
    if (p.kind === 4) return queueMicrotask(() => signal(p))
    if (expired.delete(p.reply)) return late?.(p)
    check(pending && p.reply === serial)
    pending(p)
  })
  socket.on('data', part => {
    try { read(part) } catch { socket.destroy() }
  })
  try { await hello }
  catch (e) { socket.destroy(); throw e }
  return {
    socket,
    call(to: string, iface: string, member: string, result = '', signature = '', values: Value[] = []) {
      const data = message(++serial, to, iface, member, signature, values)
      const response = expect(to, result)
      socket.write(data)
      return response
    },
    count(n: number) {
      socket.write(message(++serial, '', 'com.canonical.Unity.LauncherEntry', 'Update', 'sa{sv}',
        ['application://dev.jetto.desktop', { count: BigInt(n), 'count-visible': n > 0 }]))
    },
  }
}

// The dock forgets a count as soon as its sender leaves the bus, so keep this connection even at zero.
export function launcher() {
  let bus: ReturnType<typeof session> | undefined
  return (n: number) => {
    if (!bus && !n) return
    if (!bus) {
      const opening = bus = session(() => {})
      function disconnected() { if (bus === opening) bus = undefined }
      void opening.then(conn => conn.socket.once('close', disconnected), disconnected)
    }
    void bus.then(connection => connection.count(n), () => {})
  }
}
