/// The sign that a shortcut is written with, on keyboards without Latin letters and on those where the digits need Shift. Such a
/// keyboard says `т` for the key of Ctrl N. The interface reads it through latin.ts, the browser tab through the window's tab/input.ts.

type Press = Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'altKey' | 'shiftKey'> & { keyCode?: number; getModifierState?: (k: string) => boolean }
/// A letter or a digit of another script. Arabic has a key that types two at once.
const FAR = /^(?:(?!\p{Script=Latin}|[\x00-\x7fªµº])[\p{L}\p{M}\p{Nd}])+$/u
const signs: Record<string, string> = { Comma: ',', Slash: '/', Minus: '-', Equal: '=', Backquote: '`' }
/// The last letter was of another script: then its `.` can be where a Latin keyboard has `/`.
let far = false

export function latin(e: Press): string {
  // AltGr types a sign, such as @ in German or ż in Polish. That's never a shortcut.
  if (!e.code || e.getModifierState?.('AltGraph')) return e.key
  // Chromium has no name for a key that types two letters, such as the B of Arabic.
  const letter = /^Key([A-Z])$/.exec(e.code)?.[1], other = FAR.test(e.key) || (!!letter && (!e.key || e.key === 'Unidentified'))
  if (letter) { if (other) far = true; else if (/^\p{Script=Latin}$/u.test(e.key)) far = false }
  const digit = /^Digit(\d)$/.exec(e.code)?.[1]
  if (other || (far && e.ctrlKey && e.key.length === 1 && e.key !== ' ')) {
    // The number of the key follows the layout, also where Z and Y have changed places.
    const n = e.keyCode ?? 0, k = letter && (n >= 65 && n <= 90 ? String.fromCharCode(n) : letter)
    const to = k ? (e.shiftKey ? k : k.toLowerCase()) : digit && !e.shiftKey ? digit : signs[e.code]
    if (to) return to
  }
  // In French and Czech the digits need Shift, so Alt 1 says Alt &. A sign with a shortcut of its own stays that sign.
  return digit && !e.shiftKey && (e.ctrlKey || e.altKey) && e.key.length === 1 && !'+-=,/`'.includes(e.key) ? digit : e.key
}
