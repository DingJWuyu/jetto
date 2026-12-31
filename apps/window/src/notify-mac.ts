import type { Act, Native, Notifications } from './notify.ts'
import { drive, trace } from './test.ts'
import { type Card, Cards } from './words.ts'

export function macNotifications(Notification: Native, act: Act, locked: () => boolean, bundled: boolean,
    plain: Notifications['show']): Notifications {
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
    n.on('action', ({ actionIndex }) => {
      const button = c.buttons[actionIndex]
      if (!button || cards.of(c.tag) !== n) return
      // Electron cannot ask the lock screen to authenticate Allow. Leave the question there, in silence.
      if (button.args.startsWith('allow|') && locked()) return show(c, false)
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
