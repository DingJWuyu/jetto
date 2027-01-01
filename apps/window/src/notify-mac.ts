import type { Act, Native, Notifications } from './notify.ts'
import { answer } from './process.ts'
import { drive, trace } from './test.ts'
import { type Card, Cards } from './words.ts'

// Chromium only knows about locks since it started. The registry also knows about an earlier one.
export async function consoleLocked(read = answer) {
  const xml = await read('/usr/sbin/ioreg', ['-n', 'Root', '-d1', '-a'])
  const flag = /<key>IOConsoleLocked<\/key>\s*<(true|false)\s*\/>/.exec(xml)
  return flag ? flag[1] === 'true' : undefined
}

export function macNotifications(Notification: Native, act: Act, locked: () => boolean, bundled: boolean,
    plain: Notifications['show'], check: () => Promise<boolean | undefined> = consoleLocked): Notifications {
  if (!bundled) return { show: plain, take() {}, clear() {} }

  // The first use asks for permission. A refusal, an error and a pending answer all stay with the centre.
  Notification.removeAll()
  // Electron withdraws a notification when its JavaScript object is collected.
  const cards = new Cards<Electron.Notification>()
  function take(tag: string) {
    cards.takeBack(tag)?.close()
  }
  function show(c: Card, loud: boolean) {
    take(c.tag)
    const actions = c.buttons.map(b => ({ type: 'button' as const, text: b.label }))
    const n = new Notification({ id: c.shown, title: c.title, body: c.body, silent: !loud, actions })
    cards.put(n, c)
    n.on('close', () => cards.gone(n))
    n.on('failed', (_, error) => {
      cards.gone(n)
      if (drive) trace('Mac notification failed: ' + error)
    })
    if (drive) n.on('show', () => trace('Mac notification accepted.'))
    n.on('click', () => {
      const open = cards.chosen(n, 'default')
      cards.gone(n)
      if (open) act(open)
    })
    n.on('action', async ({ actionIndex }) => {
      const button = c.buttons[actionIndex]
      if (!button || cards.of(c.tag) !== n) return
      if (button.args.startsWith('allow|')) {
        if (locked()) return show(c, false)
        const state = await check().catch(() => undefined)
        if (cards.of(c.tag) !== n) return
        if (state !== false || locked()) {
          show(c, false)
          if (state === undefined) act(c.open)
          return
        }
      }
      const answer = cards.chosen(n, button.args)
      if (answer) act(answer)
    })
    n.show()
  }
  function clear() {
    for (const tag of cards.tags()) take(tag)
    Notification.removeAll()
  }
  return { show, take, clear }
}
