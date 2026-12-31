// Electron doesn't report an unresponsive WebContentsView. Ask its main world after
// input instead. A busy page has at most one evaluation and an idle page has none.
import type { WebContents } from 'electron'
import type { Send } from './state.ts'

// Electron 45 offers disableDialogs only at creation. Keep its own safeDialogs
// handler for visible pages and answer hidden ones before a native dialog opens.
type ShowDialog = (info: unknown, done: (yes: boolean, text: string) => void) => Promise<void>
function dialogs(page: NodeJS.EventEmitter, visible: () => boolean, showing: (open: boolean) => void) {
  const [show] = page.listeners('-run-dialog') as ShowDialog[]
  if (!show) return
  page.off('-run-dialog', show)
  page.on('-run-dialog', async (info, done) => {
    if (!visible()) return done(false, '')
    showing(true)
    // A cancelled dialog settles without calling done.
    try { await show.call(page, info, done) }
    finally { showing(false) }
  })
}

export function response(page: WebContents, send: Send, visible: () => boolean) {
  let open = 0, printOpen = false
  let pending: (() => void) | undefined
  let again = false, stuck = false, closed = false
  let timer: NodeJS.Timeout | undefined, lastInput: NodeJS.Timeout | undefined
  function repeat() { if (stuck) send({ is: 'stuck', id: 0 }) }
  function deadline() {
    timer = setTimeout(() => { stuck = true; repeat() }, 5000)
  }
  function clearWarning() {
    if (stuck) send({ is: 'over', id: 0 })
    stuck = false
  }
  function reset() {
    clearTimeout(timer)
    timer = undefined
    if (closed) return
    clearWarning()
    pending = undefined
  }
  function check() {
    if (closed || open) return
    if (pending) { again = true; return }
    function answered() {
      if (pending !== answered) return
      reset()
      if (again) check()
    }
    pending = answered
    setImmediate(() => {
      if (pending !== answered) return
      again = false
      if (closed || open || page.isDestroyed() || page.isCrashed()) { pending = undefined; return }
      deadline()
      // DevTools can wait for the next document. The current frame can still answer while the server is busy.
      void page.mainFrame.executeJavaScript('1').then(answered, answered)
    })
  }
  function dialog(showing: boolean) {
    if (closed) return
    if (showing) {
      open++
      clearTimeout(timer)
      clearTimeout(lastInput)
      clearWarning()
    } else if (--open === 0) {
      // A check sent before the dialog may still be waiting for the renderer.
      if (timer) deadline()
      check()
    }
  }
  function printing(showing: boolean) {
    if (printOpen === showing) return
    printOpen = showing
    dialog(showing)
  }
  dialogs(page, visible, dialog)
  function input(pressed = false) {
    if (closed || open) return
    // Close hides the warning until the next press. Moving the pointer can follow Close itself.
    if (pressed) repeat()
    check()
    // Chromium can answer before it delivers the click. Check once more after the gesture settles.
    clearTimeout(lastInput)
    lastInput = setTimeout(check, 100)
  }
  page.on('input-event', (_event, event) => input(['mouseDown', 'keyDown', 'rawKeyDown'].includes(event.type)))
  page.on('did-start-navigation', event => { if (event.isMainFrame) repeat() })
  // The outgoing frame can disappear without answering. A late answer belongs to that frame alone.
  page.on('did-navigate', () => {
    reset()
    if (printOpen) printing(false)
    else check()
  })
  return {
    check, input, repeat, printing,
    close() {
      closed = true
      clearTimeout(timer)
      clearTimeout(lastInput)
      if (stuck && !page.isDestroyed() && !page.isCrashed()) page.forcefullyCrashRenderer()
    },
  }
}
