// Electron doesn't report an unresponsive WebContentsView. Ask its main world after
// input instead. A busy page has at most one evaluation and an idle page has none.
import type { WebContents } from 'electron'
import type { Send } from './state.ts'

export function response(page: WebContents, send: Send) {
  let pending = false, again = false, stuck = false, closed = false
  let timer: NodeJS.Timeout | undefined, lastInput: NodeJS.Timeout | undefined
  function repeat() { if (stuck) send({ is: 'stuck', id: 0 }) }
  function answered() {
    clearTimeout(timer)
    if (closed) return
    if (stuck) send({ is: 'over', id: 0 })
    pending = stuck = false
    if (again) check()
  }
  function check() {
    if (pending) { again = true; return }
    pending = true
    setImmediate(() => {
      again = false
      if (closed || page.isDestroyed() || !page.debugger.isAttached()) { pending = false; return }
      timer = setTimeout(() => { stuck = true; repeat() }, 5000)
      void page.debugger.sendCommand('Runtime.evaluate', { expression: '1' }).then(answered, answered)
    })
  }
  page.on('input-event', () => {
    if (closed) return
    check()
    // Chromium can answer before it delivers the click. Check once more after the gesture settles.
    clearTimeout(lastInput)
    lastInput = setTimeout(check, 100)
  })
  page.on('did-navigate', check)
  return {
    check, repeat,
    close() {
      closed = true
      clearTimeout(timer)
      clearTimeout(lastInput)
      if (stuck && !page.isDestroyed() && !page.isCrashed()) page.forcefullyCrashRenderer()
    },
  }
}
