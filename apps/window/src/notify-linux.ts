import { dbus, Late, type Packet, session } from './bus.ts'
import type { Act, Notifications } from './notify.ts'
import { sound } from './play.ts'
import { type Card, Cards, withoutButtons } from './words.ts'

const name = 'org.freedesktop.Notifications', path = '/org/freedesktop/Notifications', desktop = 'dev.jetto'
type Bus = Awaited<ReturnType<typeof session>>

export function escape(text: string) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

// No call to a slow service holds up the engine, the launcher count or the next paint.
export function linuxNotifications(act: Act, plain: Notifications['show'], play: () => void): Notifications {
  let bus: Bus | undefined, owner: string | undefined, capabilities: string[] = []
  let cards = new Cards<number>(), work = Promise.resolve(), ending = false

  // A replacement service can reuse every number, even for notifications of other programs.
  function forget() {
    owner = undefined
    cards = new Cards()
  }
  function signal(p: Packet) {
    if (p.sender === dbus && p.member === 'NameOwnerChanged' && p.values[0] === name) {
      if (p.values[1] === owner) forget()
      return
    }
    if (!owner || p.sender !== owner || p.iface !== name || p.path !== path) return
    const [id, action] = p.values
    if (typeof id !== 'number') return
    if (p.member === 'NotificationClosed' && p.signature === 'uu') cards.gone(id)
    if (!ending && p.member === 'ActionInvoked' && typeof action === 'string' && p.signature === 'us') {
      const what = cards.chosen(id, action)
      if (!what) return
      // A service can leave the question visible even after a button press.
      if (action !== 'default') {
        const from = owner
        work = work.then(() => close(from, id))
      }
      act(what)
    }
  }

  async function service() {
    if (!bus || bus.socket.destroyed) {
      forget()
      const current = bus = await session(signal, reply => {
        // Only Notify returns a number. A late card has already been sent the plain way.
        if (reply.kind === 2 && reply.signature === 'u') work = work.then(() => close(reply.sender, reply.values[0] as number))
      })
      current.socket.once('close', () => { if (bus === current) forget() })
      const listen = (rule: string) => current.call(dbus, dbus, 'AddMatch', '', 's', ["type='signal'," + rule])
      await listen(`interface='${name}',path='${path}'`)
      await listen(`sender='${dbus}',interface='${dbus}',member='NameOwnerChanged',arg0='${name}'`)
    }
    if (!owner) {
      // The first call starts services that the desktop activates on demand.
      const caps = await bus.call(name, name, 'GetCapabilities', 'as')
      const now = await bus.call(dbus, dbus, 'GetNameOwner', 's', 's', [name])
      if (!caps.sender.startsWith(':') || caps.sender !== now.values[0]) throw new Error('The notification service changed.')
      owner = caps.sender
      capabilities = caps.values[0] as string[]
    }
    return { connection: bus, to: owner }
  }

  async function send(original: Card, loud: boolean) {
    const { connection, to } = await service()
    if (ending || owner !== to) return
    const c = capabilities.includes('actions') ? original : withoutButtons(original)
    const body = capabilities.includes('body-markup') ? escape(c.body) : c.body
    const actions = ['default', 'Open', ...c.buttons.flatMap(b => [b.args, b.label])]
    const hints = { 'desktop-entry': desktop, ...loud ? { 'sound-name': sound } : { 'suppress-sound': true } }
    const replaces = cards.of(c.tag) ?? 0
    const reply = await connection.call(to, name, 'Notify', 'u', 'susssasa{sv}i',
      ['Jetto', replaces, desktop, c.title, body, actions, hints, -1])
    if (owner !== to) return
    cards.put(reply.values[0] as number, c)
    if (loud && !ending && !capabilities.includes('sound')) play()
  }
  function show(c: Card, loud: boolean) {
    work = work.then(async () => {
      if (ending) return
      try { await send(c, loud) }
      catch (e) {
        // The late answer withdraws this number, so the next question of the chat needs a new one.
        if (e instanceof Late) cards.takeBack(c.tag)
        // One refused Notify must not lose the cards the same service is still showing.
        if (!owner) bus?.socket.destroy()
        if (!ending) plain(c, loud)
      }
    })
  }
  async function close(from: string, id: number) {
    if (owner !== from) return
    try { await bus?.call(from, name, 'CloseNotification', '', 'u', [id]) }
    catch { /* The notification or its service already went away. */ }
  }
  function take(tag: string) {
    work = work.then(() => {
      const id = cards.takeBack(tag)
      if (owner && id !== undefined) return close(owner, id)
    })
  }
  async function clear() {
    ending = true
    await work
    for (const tag of cards.tags()) take(tag)
    await work
    bus?.socket.destroy()
  }
  return { show, take, clear }
}
