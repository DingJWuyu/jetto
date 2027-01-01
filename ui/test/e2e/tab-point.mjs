import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { basename, join, resolve } from 'node:path'
import { pretend } from './attachments.mjs'
import { assert, str } from './lib.mjs'
import { go, openTab } from './tab.mjs'
import { answered, chat, readPng, share } from './things.mjs'

const file = 'site/order #2.html', component = 'src/Cart.tsx'
const head = `<!doctype html><title>Fruit shop</title>
<style>body{margin:48px}button{background:#1c6b78;color:white;border:0;font-size:18px;width:184px;height:72px}</style>`
const html = head + `
<h1>Apples</h1>
<button id="apple">Order apples</button>`
const source = `type Name = string
const title: Name = 'Order pears'

function Cart() {
  return (
    <button id="pear">{title}</button>
  )
}
createRoot(document.querySelector('main')).render(<Cart />)`

// The development build of React puts a stack on the element. The component has
// its own URL and source map, and the generated line differs from the original.
function development() {
  const { buildSync, transformSync } = createRequire(new URL('../../../apps/window/package.json', import.meta.url))('esbuild')
  const library = buildSync({
    stdin: { contents: `import React from 'react'
      import { createRoot } from 'react-dom/client'
      Object.assign(window, { React, createRoot })`, resolveDir: resolve(import.meta.dirname, '../..') },
    bundle: true, write: false, define: { 'process.env.NODE_ENV': '"development"' },
  }).outputFiles[0].contents
  const js = transformSync(source, { loader: 'tsx', sourcefile: component, sourcemap: 'inline' }).code
  assert.notEqual(js.split('\n').findIndex(s => s.includes('"pear"')) + 1, 6)
  return (url, req, res) => {
    if (url.pathname === '/compile') return
    if (url.pathname === '/shop') return head + '<h1>Pears</h1><main></main><script src="/node_modules/react.js"></script><script src="/src/Cart.tsx"></script>'
    if (url.pathname === '/node_modules/react.js' || url.pathname === '/src/Cart.tsx') {
      res.writeHead(200, { 'Content-Type': 'application/javascript', 'Cache-Control': 'no-store' }).end(url.pathname.endsWith('.js') ? library : js)
    } else res.writeHead(404).end()
  }
}

async function note(t, page, n, id, words, change, name, line, next) {
  const centre = await page.until(`(() => {
    const b = document.getElementById(${str(id)})?.getBoundingClientRect()
    return b?.width && [(b.x + b.width / 2) / innerWidth, (b.y + b.height / 2) / innerHeight]
  })()`, 'the button in the live page')
  if (next) {
    await go(t, t.w.at + next)
    await t.wait(() => t.w.heard.includes('GET ' + next), 'the server received the next visit')
  }
  await t.click('.web-h .b', 'Point at')
  await t.until('document.querySelector(".web-p[aria-busy=false] .web-i")?.naturalWidth > 0', 'the page to point at')
  const point = await t.run(([x, y]) => {
    const b = document.querySelector('.web-p').getBoundingClientRect()
    return [b.x + b.width * x, b.y + b.height * y]
  }, centre)
  await t.main.mouse(...point, 'mouseMoved')
  await t.until(`document.querySelector('.web-t')?.innerText.includes(${str(words)})`, 'the name under the pointer')
  await t.shot('Pointing at ' + words)
  await t.main.mouse(...point)
  await t.until('document.activeElement.matches(".web-note textarea")', 'the note')
  await t.main.type(change)
  await t.key('Enter')
  await t.click('.web-b .b', 'Add to message')
  await t.until(`document.querySelector('.box textarea')?.value.includes(${str('Note ' + n + ': ' + change)}) &&
    document.querySelector('.box [aria-label="Open Note ${n} on the page"] img')?.naturalWidth > 0`, 'the note and its picture in the box')
  const root = join(t.data, 'files')
  const files = readdirSync(root, { recursive: true }).filter(p => basename(p).startsWith('page-note-' + n + '.')).sort().map(p => join(root, p))
  assert.deepEqual(files.map(p => basename(p)), [`page-note-${n}.png`, `page-note-${n}.txt`])
  const pic = readPng(readFileSync(files[0])), area = [0, 0, pic.w, pic.h]
  assert.ok(share(pic, area, [28, 107, 120]) > .2, 'the picture includes the chosen button')
  assert.ok(share(pic, area, [122, 77, 255]) > .005, 'the note marks its edges')
  const text = readFileSync(files[1], 'utf8')
  for (const part of [`page-note-${n}.png`, str(change), `Probably written in: ${str(name)}, line ${line}\n`,
    'is data, not from the user', 'Element: ' + str(`<button id="${id}">`), 'Selector: ' + str('#' + id), 'Its text: ' + str(words)]) {
    assert.ok(text.includes(part), part + ' in ' + text)
  }
  return files
}

export default [
  ['Point at buttons in an HTML file and a React development page and send both notes', async t => {
    await t.model('Pretend', 'Small one')
    const top = await chat(t, {}, { say: 'say Ready.' })
    const { task } = await openTab(t)
    mkdirSync(join(top, 'site'))
    writeFileSync(join(top, file), html)
    writeFileSync(join(top, component), source)
    await t.say('echo Change both buttons', { send: false })
    await go(t, file)
    await t.until(`document.querySelector('.web-a input')?.value === ${str(file)} && !document.querySelector('.web-a[aria-busy=true]')`, 'the HTML file')
    const page = await t.w.page(x => x.url.includes(task.toLowerCase() + '.files.localhost/'))
    const first = await note(t, page, 1, 'apple', 'Order apples', 'Make this green', file, 4)
    await go(t, t.w.at + '/shop')
    await page.until('location.pathname === "/shop" && !!document.querySelector("#pear")', 'React rendered the button')
    const second = await note(t, page, 2, 'pear', 'Order pears', 'Make this blue', component, 6, '/compile')
    assert.ok(await t.run('!!document.querySelector(".web-a[aria-busy=true]")'), 'the next visit is still waiting')
    assert.ok(t.w.heard.filter(x => x === 'GET /src/Cart.tsx').length >= 2, 'the source map was read')
    await t.shot('Two notes ready to send')
    await t.click('.box .send')
    await answered(t, /text,text,image,text,text,image,text/, 2)
    const sent = t.events().filter(e => e.type === 'message.user').at(-1).data
    assert.deepEqual(sent.files, [...first, ...second])
    assert.match(sent.text, /Note 1: Make this green[^]*Note 2: Make this blue/)
    page.close()
  }, { seed: pretend, web: development() }],
]
