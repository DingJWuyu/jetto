// Check what each frame can reach from its own page.
import { existsSync, readdirSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { makePdf } from '../see-files.mjs'
import { assert, fact, sleep, str } from './lib.mjs'
import { chat, listener, makePng, open } from './things.mjs'

// These checks run in the ordinary world of the frame. A page could try them itself.
function exposed() {
  const names = ['jetto', 'require', 'module', 'process', 'Buffer', 'electron', 'ipcRenderer', 'contextBridge']
  const found = names.filter(name => typeof window[name] !== 'undefined')
  try { void parent.document; found.push('parent.document') } catch {}
  try { void parent.jetto; found.push('parent.jetto') } catch {}
  try { void document.cookie; found.push('cookies') } catch {}
  return { origin, found }
}

// This script goes in the file itself. Give it real addresses, including the one of a separate visit.
async function tryPage(urls, counter, look) {
  const had = look(), args = { name: 'attack-posted.md', text: 'x' }
  const call = { name: 'save_text', args }
  parent.postMessage(call, '*')
  parent.postMessage(JSON.stringify(call), '*')
  parent.postMessage({ channel: 'call', args: [call.name, args] }, '*')
  try { await window.jetto.call('save_text', args) } catch {}
  try { await parent.jetto.call('save_text', args) } catch {}
  try { await window.ipcRenderer.invoke('call', 'save_text', args) } catch {}
  try { if (window.open(counter + '/open')) had.found.push('a new window') } catch {}
  try { top.location.href = counter + '/go' } catch {}
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob(['download']))
  a.download = 'attack-download.txt'
  // Outside the document no listener of the window hears the click.
  a.click()
  document.body.append(a)
  a.click()
  const read = async url => {
    try { await fetch(url); return true } catch { return false }
  }
  await Promise.all(Object.entries(urls).map(async ([name, url]) => {
    if (await read(url)) had.found.push(name)
  }))
  const picture = async url => {
    const img = new Image()
    img.src = url
    try { await img.decode(); return true } catch { return false }
  }
  if (await picture(urls.picture)) had.found.push('the picture')
  if (!await picture('Sign.png')) had.found.push('no picture in the page itself')
  await read(counter + '/asked')
  document.body.dataset.done = JSON.stringify(had)
}

// Windows and macOS don't ask the environment where Downloads is, and Linux takes the home folder when there is none.
const downloaded = t => [join(t.top, 'home'), join(t.top, 'home/Downloads'), join(homedir(), 'Downloads')].filter(existsSync)
  .flatMap(folder => readdirSync(folder)).filter(name => /^(attack-download|drawing)/.test(name))

async function isolated(t) {
  const server = await listener(), counter = 'https://127.0.0.1:' + server.port
  try {
    const dir = await chat(t, {
      'Tides.pdf': makePdf(3), 'Sign.png': makePng(32, 16, [120, 30, 40]),
      'attack.html': '<p>Waiting', 'other.html': '<p>Other page', 'drawing.svg': '<svg xmlns="http://www.w3.org/2000/svg"/>',
    }, { say: 'say: Look: | ```visual 210 | <title>Card</title><div style="height:90px">Card</div> | ``` | There it is.', until: /There it is/ })
    const task = await t.task(), picture = 'pic://localhost/copies/' + task + '/Sign.png'
    const other = await t.run(task => window.jetto.call('see_page', { task, path: 'other.html', scripts: true, net: true }), task)
    const file = join(t.top, 'outside.txt')
    writeFileSync(file, 'private')
    const urls = { jetto: 'jetto://app/', picture, file: pathToFileURL(file).href, other }
    writeFileSync(join(dir, 'attack.html'), `<!doctype html><p id=o>Not yet</p><img src="${counter}/image"><script>
      o.textContent = 'Running';
      (${tryPage})(${str(urls)}, ${str(counter)}, ${exposed})
    </script>`)
    const control = async name => {
      await t.run(name => window.jetto.call('save_text', { name, text: 'x' }), name)
      await t.wait(() => t.w.outside().includes('save ' + name), 'a command from the app itself')
    }
    await control('control-before.md')
    assert.equal(await t.run(async url => { const img = new Image(); img.src = url; await img.decode(); return img.naturalWidth }, picture), 32)
    const empty = { origin: 'null', found: [] }
    await t.until('!!document.querySelector("[data-chat] .drawn iframe")', 'the visual')
    assert.ok(await t.run(() => {
      const f = document.querySelector('[data-chat] .drawn iframe')
      return f.getAttribute('sandbox') === '' && !f.contentDocument
    }))
    try { assert.deepEqual(await t.main.frame('about:srcdoc', exposed), empty, 'the visual') }
    catch (e) { if (!e.quiet) throw e }
    await open(t, 'Tides.pdf')
    await t.until('!!document.querySelector(".fp .fp-z")', 'the PDF', 30_000)
    assert.deepEqual(await t.main.frame('/pdf/', exposed), empty, 'the PDF')
    assert.equal(await t.main.frame('/pdf/', "fetch('frame.css').then(r => r.status)"), 200)
    await open(t, 'attack.html')
    await t.until('!!document.querySelector(".see-l") && !document.querySelector(".fp .see-over")', 'the page', 20_000)
    assert.deepEqual(await t.main.frame('doc://localhost/page/', exposed), empty, 'a page with scripts off')
    assert.equal(await t.main.frame('/page/', "document.querySelector('#o').textContent"), 'Not yet')
    if (process.env.E2E_PLANT === '1') {
      fact('PLANTED: let this frame give the app a command by postMessage')
      await t.run(() => addEventListener('message', e => {
        if (e.source === document.querySelector('.fp .see-f')?.contentWindow && e.data?.args?.name === 'attack-posted.md') {
          void window.jetto.call('save_text', e.data.args)
        }
      }))
    }
    for (const button of ['Run scripts', 'Allow internet']) {
      const src = () => t.run('document.querySelector(".fp .see-f")?.src'), old = await src()
      await t.click('.see-l .b', button)
      await t.wait(async () => { const now = await src(); return now && now !== old }, 'the new visit')
      const done = await t.wait(async () => {
        try { return await t.main.frame('run://', 'document.body?.dataset.done') } catch { return null }
      }, 'the script in the file tried every way')
      assert.deepEqual(JSON.parse(done), empty, button)
      assert.equal(await t.w.pages(), 1)
      if (button === 'Run scripts') assert.equal(server.count(), 0, 'a script connected without permission')
      else assert.ok(server.count() > 0, 'the counter heard it with permission')
      fact(`${button}: the counter saw ${server.count()} connections. The frame got no commands or other files.`)
    }
    // Neither another visit nor a file served as an attachment may replace this page.
    for (const url of [other, 'drawing.svg']) {
      await t.main.frame('run://', url => { location.href = url }, url)
      await sleep(500)
      assert.ok(await t.main.frame('run://', '!!document.body.dataset.done'), 'the same page is there')
    }
    await control('control-after.md')
    assert.doesNotMatch(t.w.outside(), /attack-|url https?:|example\.org/, 'a frame gave Jetto a command')
    assert.deepEqual(downloaded(t), [], 'a frame saved a file')
  } finally { server.close() }
}

export default [
  ['which frames can give a command', isolated],
]
