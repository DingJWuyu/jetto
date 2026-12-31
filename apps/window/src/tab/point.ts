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
  // DevTools can keep a command until the next document loads. The user points at the current one.
  const frame = page.mainFrame
  const value = await frame.executeJavaScript(expression).catch(() => null)
  if (page.isDestroyed() || page.mainFrame !== frame || page.getURL() !== url) return null
  if (!where) return value
  if (!top) return null
  return placeOf(top, value, url, where.tag, where.words)
}
