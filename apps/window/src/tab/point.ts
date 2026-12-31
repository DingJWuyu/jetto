import { app, type WebContents } from 'electron'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Do } from '../../../../ui/src/webpage.ts'
import { placeOf } from '../site.ts'

type Where = Extract<Do, { do: 'where' }>
const scripts: Partial<Record<'marks' | 'where', string>> = {}

// React and the other tools keep the origin of an element in the page's own world.
// Only the selector goes into the script, as a string. The reply is untrusted data.
export async function point(page: WebContents, top?: string, where?: Where) {
  const url = page.getURL(), name = where ? 'where' : 'marks'
  const script = scripts[name] ??= readFileSync(join(app.getAppPath(), 'tab', name + '.js'), 'utf8')
  const expression = `(${script})(${where ? JSON.stringify(where.sel) : ''})`
  const result = await page.debugger.sendCommand('Runtime.evaluate',
    { expression, returnByValue: true, awaitPromise: true, silent: true }).catch(() => null)
  if (page.isDestroyed() || page.getURL() !== url) return null
  const value = result?.result?.value ?? null
  if (!where) return value
  if (!top) return null
  return placeOf(top, value, url, where.tag, where.words)
}
