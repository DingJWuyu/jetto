import { createHash, randomUUID } from 'node:crypto'
import { join } from 'node:path'
import type { Act, Native, Notifications } from './notify.ts'
import { answer, powershell, regExe } from './process.ts'
import { read, replace } from './save.ts'
import { drive, trace } from './test.ts'
import { type Card, Cards, toast } from './words.ts'

export const appId = 'dev.jetto.desktop'
export const activator = '{81E43EEC-9DF2-4CC6-ADA8-CC9182DF5E83}'
const unpackedActivator = '{8266C016-9CA0-4F30-BD87-8D8B5C6C7D6D}'

// Electron writes this program's path under the CLSID even if the shortcut already exists.
export function setActivator(app: Pick<Electron.App, 'name' | 'setToastActivatorCLSID'>, installed: boolean) {
  app.setToastActivatorCLSID(installed ? activator : unpackedActivator)
  if (!installed) app.name = 'Jetto (unpacked)'
}

// Copies with different data folders run side by side under one application id.
export const group = (data: string) => 'jetto-' + createHash('sha256').update(data).digest('hex').slice(0, 10)

// The shell reads the icon from a real file, outside app.asar.
export async function register(data: string, app: string, run = answer) {
  const key = 'HKCU\\Software\\Classes\\AppUserModelId\\' + appId
  const icon = join(data, 'icon.ico'), bytes = read(join(app, 'icon.ico'))
  if (bytes && !read(icon, bytes.length)?.equals(bytes)) replace(icon, bytes)
  const set = (name: string, value: string) => run(regExe(), ['add', key, '/v', name, '/t', 'REG_SZ', '/d', value, '/f'])
  // Electron only removes the current window's toasts. Remove those of an earlier window before showing the first new one.
  const clear = `$history = [Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType=WindowsRuntime]::History
$history.RemoveGroup('${group(data)}', '${appId}')`
  await Promise.all([set('DisplayName', 'Jetto'), set('IconUri', icon), run(...powershell(clear))])
}

type Entry = { card: Card; buttons: string[]; notice?: Electron.Notification; shown?: boolean }

export function windowsNotifications(Notification: Native, act: Act, groupId: string, registered: Promise<void>): Notifications {
  const cards = new Cards<Entry>(), pending = new Map<Entry, Promise<void>>()

  // Electron routes an action by tag alone, even after that tag was reused for the next question.
  // Its activation callback also gives the original arguments. Match the particular toast before looking up the answer.
  Notification.handleActivation(info => {
    if (info.type !== 'action' || info.actionIndex === undefined) return
    const tag = /&tag=([^&]+)&/.exec(info.arguments)?.[1]
    const entry = tag && cards.of(tag)
    if (!entry || entry.buttons[info.actionIndex] !== info.arguments) return
    const answer = cards.chosen(entry, entry.card.buttons[info.actionIndex].args)
    if (answer) act(answer)
  })

  function take(tag: string) {
    const entry = cards.takeBack(tag)
    if (entry?.shown) entry.notice?.close()
  }

  function show(c: Card, loud: boolean) {
    take(c.tag)
    const instance = randomUUID()
    const buttons = c.buttons.map((_, i) => `type=action&action=${i}&tag=${c.tag}&card=${instance}`)
    const entry: Entry = { card: c, buttons }
    cards.put(entry, c)
    const ready = registered.then(() => new Promise<void>(done => {
      if (cards.of(c.tag) !== entry) return done()
      const toastXml = toast({ ...c, buttons: c.buttons.map((b, i) => ({ ...b, args: buttons[i] })) }, loud)
      const n = entry.notice = new Notification({ id: c.tag, groupId, toastXml })
      n.on('click', () => {
        const open = cards.chosen(entry, 'default')
        cards.gone(entry)
        if (open) act(open)
      })
      n.on('close', event => {
        // A timed out toast still takes clicks and can be withdrawn from Action Center.
        if (event.reason !== 'timedOut') cards.gone(entry)
      })
      n.on('failed', (_, error) => {
        cards.gone(entry)
        if (drive) trace('Windows notification failed: ' + error)
        done()
      })
      n.on('show', () => {
        // Electron builds the toast on another thread. A withdrawal can get here before Show.
        entry.shown = true
        if (cards.of(c.tag) !== entry) n.close()
        done()
      })
      n.show()
    })).catch(() => cards.gone(entry))
    // Keep the native object alive even if a withdrawal arrived while Windows was making the toast.
    pending.set(entry, ready)
    void ready.then(() => pending.delete(entry))
  }
  async function clear() {
    for (const tag of cards.tags()) take(tag)
    await Promise.all(pending.values())
  }
  return { show, take, clear }
}
