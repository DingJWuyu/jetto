import { appShortcut, command } from './command'
import { latin } from './latin-key'
import { view } from './ui'

/// Shortcuts on keyboards without Latin letters, and on those where the digits need Shift. Such a keyboard says `т` for the key
/// of Ctrl N. Here, before any screen sees it, the event gets the sign that the shortcut is written with. So a screen only has
/// to look at `key`. main.tsx reads this file first, because whoever listens first hears first.

/// A single letter is only a shortcut on these screens. Elsewhere it's text, or the begin of a name in a list.
const letters = (e: KeyboardEvent) => ['review', 'overview', 'pulls', 'pull', 'issues'].includes(view().at) && !(e.target as Element | null)?.closest?.('input,textarea,[contenteditable],[role=menu],[role=listbox],[role=tree]')
addEventListener('keydown', (e) => {
  if (e.metaKey) command(e, navigator.platform)
  if (!appShortcut(e)) return
  const k = latin(e)
  if (k !== e.key && !e.isComposing && (e.ctrlKey || e.altKey || letters(e))) Object.defineProperty(e, 'key', { value: k })
}, true)
