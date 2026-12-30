// An untrusted page has no origin, even with scripts on. Its address grants access to its own parts only.
import { isUtf8 } from 'node:buffer'

export function rules(policy: string, here: string, nonce: string, scripts: boolean, net: boolean) {
  const far = net ? ' https:' : ''
  const run = scripts ? here + " 'unsafe-inline' 'unsafe-eval' data: blob:" + far : "'nonce-" + nonce + "'"
  // Only Jetto's script reads a page as text. A script of the page never gets fetch access to local files.
  const ask = !scripts ? here : net ? 'https: wss:' : "'none'"
  return policy.trim().replaceAll('{here}', here).replaceAll('{net}', far).replace('{run}', run)
    .replace('{work}', scripts ? 'blob: data:' : "'none'").replace('{ask}', ask)
}

function letters(bytes: Buffer<ArrayBuffer>) {
  if (bytes.length >= 2) {
    const mark = bytes.readUInt16BE()
    if (mark === 0xfffe || mark === 0xfeff) {
      const wide = new TextDecoder(mark === 0xfffe ? 'utf-16le' : 'utf-16be')
      return Buffer.from(wide.decode(bytes.subarray(0, bytes.length & ~1)))
    }
    if (mark === 0xefbb && bytes[2] === 0xbf) return bytes.subarray(3)
  }
  return bytes
}

// Keep the doctype first, or the browser draws a modern page in quirks mode.
function doctype(bytes: Buffer) {
  let at = 0
  for (;;) {
    while ([9, 10, 12, 13, 32].includes(bytes[at])) at++
    if (bytes.toString('latin1', at, at + 4) !== '<!--') break
    const end = bytes.indexOf('-->', at + 4)
    if (end < 0) return { from: 0, to: 0 }
    at = end + 3
  }
  if (bytes.toString('latin1', at, at + 9).toLowerCase() !== '<!doctype') return { from: 0, to: 0 }
  const to = bytes.indexOf('>', at + 9) + 1
  return { from: to && at, to }
}

export function pageBytes(input: Buffer<ArrayBuffer>, here: string, nonce: string, scripts: boolean, text: boolean) {
  const bytes = letters(input), charset = isUtf8(bytes) ? '; charset=utf-8' : ''
  if (!scripts && text) return { type: 'text/plain' + charset, bytes }
  const { from, to } = doctype(bytes)
  const script = Buffer.from('<script nonce="' + nonce + '" src="' + here + '.jetto.js"' + (scripts ? '' : ' data-still') + '></script>')
  // Without scripts the browser sees none of the original markup, not even a hint to open a connection.
  // Only the doctype stays: it ends at its first >, and an old one draws the page by older rules.
  const body = Buffer.concat(scripts ? [bytes.subarray(0, to), script, bytes.subarray(to)] : [bytes.subarray(from, to), script])
  return { type: 'text/html' + charset, bytes: body }
}
