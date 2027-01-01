// Load the real bridge factory and link routing with fake desktop calls, no webview or server.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import { test } from 'node:test'
import { at } from '../src/bridge.ts'

const source = name => readFileSync(new URL('../src/' + name, import.meta.url), 'utf8')
const plain = text => text.replace(/^import .*$/gm, '').replaceAll('import(', 'mockImport(')
const bridge = plain(source('link.ts').split('export const connect')[0])
const routing = (source('browse.ts') + source('browse-open.ts')).replace(/^(import .*|export \{.*)$/gm, '')
const load = (code, args, result) => new Function(...Object.keys(args),
  stripTypeScriptTypes(code.replace(/^export /gm, '')) + '\nreturn ' + result)(...Object.values(args))

async function desktop(platform, reply = () => undefined, scripts = true) {
  const calls = [], events = [], tabs = [], messages = []
  const pictures = load(source('pics.ts'), {}, '{ address, home }')
  const link = load(bridge, {
    ...pictures, say: text => messages.push(text), at, keep: { get: () => 'zed' },
    b: {
      can: { scripts, browser: scripts },
      on: (name, f) => events.push([name, f]),
      async call(name, args) {
        if (name === 'data_folder') return platform === 'Win32' ? 'C:\\Fixture' : '/fixture'
        calls.push([name, args])
        return reply(name)
      },
    },
  }, 'desktop(b)')
  const routes = load(routing, {
    shell: () => link, view: () => ({ task:'t' }), openTab: tab => tabs.push(tab),
    Signal: class { fire() {} }, keep: { get: () => ({ t: { url: 'http://localhost:5173/' } }) },
  }, '{ hasSite, openHere, openLink, hearPages }')
  return { link, calls, events, tabs, messages, ...routes }
}

test('Privacy can ask again for a blocked Linux copy and hears the result', async () => {
  for (const granted of [false, true]) {
    const { link, calls } = await desktop('Linux x86_64', () => granted, false)
    assert.equal(await link.allowSandbox('state'), granted)
    assert.equal(await link.allowSandbox(), granted)
    assert.deepEqual(calls, [['allow_sandbox', 'state'], ['allow_sandbox', undefined]])
  }
  assert.equal((await desktop('Linux x86_64')).link.allowSandbox, undefined)
})

for (const platform of ['Linux x86_64', 'MacIntel', 'Win32']) {
  test(platform + ' in Electron routes local links to the sandboxed tab', async () => {
    const d = await desktop(platform)
    assert.equal(d.link.allowSandbox, undefined)
    d.hearPages()
    assert.ok(d.events.some(([name]) => name === 'browser'))
    assert.ok(d.hasSite({ id: 't' }))
    d.openLink('http://0.0.0.0:5173/')
    assert.ok(d.openHere({ path: 'index.html' }))
    assert.deepEqual(d.tabs, ['web', 'web'])
    await d.link.browser('t', 'p', { do: 'last' })
    d.openLink('https://example.org/')
    assert.deepEqual(d.calls, [
      ['browser', { task: 't', project: 'p', what: { do: 'last' } }],
      ['open_url', { url: 'https://example.org/' }],
    ])
    const plain = await desktop(platform, undefined, false)
    assert.equal(plain.link.browser, undefined)
    assert.equal(plain.link.onBrowser, undefined)
    assert.equal(plain.hasSite({ id: 't' }), false)
  })

  test(platform + ' in Electron streams media and offers scripts only with permission', async () => {
    for (const scripts of [true, false]) {
      const { link: { see }, calls } = await desktop(platform, undefined, scripts)
      assert.equal(see.frame, 'doc://localhost/pdf/frame.html')
      assert.equal(see.play('t1', 'my film/a b#1.mp4'), 'doc://localhost/play/t1/my%20film/a%20b%231.mp4')
      assert.equal(see.streams, true)
      assert.equal(see.alone, scripts)
      await see.bytes('t1', 'copy.pdf')
      await see.page('t1', 'copy.html', scripts, false)
      assert.deepEqual(calls, [['see_file', { task: 't1', path: 'copy.pdf' }], ['see_page', { task: 't1', path: 'copy.html', scripts, net: false }]])
    }
  })
  test(platform + ' in Electron uses the same local image addresses and hides private failure details', async () => {
    const d = await desktop(platform, () => { throw new Error('private reason') })
    const data = platform === 'Win32' ? 'C:\\Fixture' : '/fixture'
    assert.equal(d.link.picture(data + '/files/F2/photo #1%.png'), 'pic://localhost/files/F2/photo%20%231%25.png')
    assert.equal(d.link.picture(data + '/copies/T1/docs/café.webp'), 'pic://localhost/copies/T1/docs/caf%C3%A9.webp')
    assert.equal(d.link.picture('art/logo.svg', 'T1'), 'pic://localhost/copies/T1/art/logo.svg')
    assert.equal(d.link.picture('docs/café.jpg', 'T1'), 'pic://localhost/copies/T1/docs/caf%C3%A9.jpg')
    for (const path of ['../x.png', '.git/x.png', 'file:///photo.png', 'http://elsewhere/x.png', '/tmp/x.png', 'page.svg.html']) assert.equal(d.link.picture(path, 'T1'), null)
    assert.equal(d.link.picture('/foreign/files/F2/photo.png'), null)
    assert.equal(await d.link.pickFolder(), null)
    assert.equal(await d.link.openUrl('https://example.org/?key=private'), false)
    assert.equal(await d.link.openUrl('https://example.org/', 'inline'), false)
    assert.deepEqual(d.messages, ['Couldn’t open the folder picker', 'Couldn’t open this link'])
  })

  test(platform + ' in Electron sends just an editor id and a task path, and accepts a cancelled dialog', async () => {
    const answers = [null, '/garden', [['zed', 'Zed']], undefined]
    const d = await desktop(platform, () => answers.shift())
    assert.equal(await d.link.pickFolder(), null)
    assert.equal(await d.link.pickFolder(), '/garden')
    assert.deepEqual(await d.link.editors(), [['zed', 'Zed']])
    await d.link.openEditor({ task: 'T1', path: 'notes.md', line: 12, column: 3 })
    assert.deepEqual(d.calls, [['pick_folder', undefined], ['pick_folder', undefined], ['editors', undefined],
      ['open_in_editor', { task: 'T1', path: 'notes.md', line: 12, column: 3, with: 'zed' }]])
    assert.deepEqual(d.messages, [])
  })

  test(platform + ' keeps private details out of link errors', async () => {
    const url = 'https://example.org/signin?code=private-test-value'
    const d = await desktop(platform, () => { throw new Error('Rejected ' + url) })
    d.link.openUrl(url)
    await new Promise(resolve => setImmediate(resolve))
    assert.deepEqual(d.messages, ['Couldn’t open this link'])
    assert.deepEqual(d.calls, [['open_url', { url }]])
  })

  test(platform + ' keeps private details out of folder errors', async () => {
    const d = await desktop(platform, () => { throw { text: 'Cannot open /private/example', detail: 'bridge error' } })
    assert.equal(await d.link.pickFolder(), null)
    assert.deepEqual(d.messages, ['Couldn’t open the folder picker'])
    assert.deepEqual(d.calls, [['pick_folder', undefined]])
  })

  test(platform + ' cancelling and choosing a folder stay silent', async () => {
    const folder = platform === 'Win32' ? 'C:\\Example' : '/tmp/example'
    const replies = [null, folder]
    const d = await desktop(platform, () => replies.shift())
    assert.equal(await d.link.pickFolder(), null)
    assert.equal(await d.link.pickFolder(), folder)
    d.link.openUrl('https://example.org/')
    await new Promise(resolve => setImmediate(resolve))
    assert.deepEqual(d.messages, [])
  })
}

test('a Linux copy without the sandbox sends local links to the external browser', async () => {
  const d = await desktop('Linux x86_64', undefined, false)
  d.hearPages()
  assert.equal(d.hasSite({ id: 't', programs: [{ address: 'http://localhost:5173/' }] }), false)
  assert.equal(d.openHere({ path: 'index.html' }), false)
  d.openLink('http://0.0.0.0:5173/')
  assert.deepEqual(d.calls, [['open_url', { url: 'http://localhost:5173/' }]])
  assert.deepEqual(d.tabs, [])
  assert.ok(!d.events.some(([name]) => name === 'browser'))
})

for (const platform of ['Linux x86_64', 'MacIntel']) {
  test(platform + ' distinguishes data roots by case and literal separators', async () => {
    const { link } = await desktop(platform)
    for (const outside of ['/Fixture/files/K1/a.png', '/fixture/FILES/K1/a.png', '/fixture/Copies/K1/a.png',
      '/fixture\\files\\K1\\a.png', '/fixture/copies/K1/a\\b.png', '/fixture2/files/K1/a.png']) {
      assert.equal(link.picture(outside), null, outside)
    }
    assert.equal(link.picture('/fixture/files/K1/A.PNG'), 'pic://localhost/files/K1/A.PNG')
  })
}

function attachment(root, folder) {
  const paths = load(source('pics.ts'), {}, '{ inCopy, home, learn }')
  if (root) paths.home(root)
  const whole = source('filetab.tsx').split('const wholeOf = ')[1].split('\n')[0]
  const world = { tasks: new Map([['T1', { folder }]]) }
  const wholeOf = load('const wholeOf = ' + whole, { world, ...paths }, 'wholeOf')
  return { ...paths, add: path => wholeOf('T1', path) }
}

test('Add to message keeps native separators in managed copies and project folders', () => {
  const unix = attachment('/tmp/Jetto/', null)
  assert.equal(unix.add('shots/É #1.png'), '/tmp/Jetto/copies/T1/shots/É #1.png')
  assert.equal(attachment(null, '/work/client/').add('docs/a.txt'), '/work/client/docs/a.txt')
  assert.equal(attachment(null, '/').add('docs/a.txt'), '/docs/a.txt')
  assert.equal(attachment(null, null).add('docs/a.txt'), null)
  unix.learn('/tmp/Jetto/files/K1/image.png')
  assert.equal(unix.add('docs/a.txt'), '/tmp/Jetto/copies/T1/docs/a.txt')
})

test('Windows task paths and case-folded previews keep working on drives and network shares', () => {
  const { address, inCopy, home, learn } = load(source('pics.ts'), {}, '{ address, inCopy, home, learn }')
  home('C:\\Folder')
  assert.equal(address('c:/folder/files/F2/A.png'), 'http://pic.localhost/files/F2/A.png')
  assert.equal(inCopy('T1', 'docs/a.txt'), 'C:\\Folder\\copies\\T1\\docs\\a.txt')
  learn('\\\\server\\team\\files\\K1\\x.png')
  assert.equal(inCopy('T1', 'a.png'), '\\\\server\\team\\copies\\T1\\a.png')
  assert.equal(address('\\\\SERVER\\TEAM\\files\\K1\\x.png'), 'http://pic.localhost/files/K1/x.png')
  assert.equal(attachment(null, 'C:\\').add('docs/a.txt'), 'C:\\docs\\a.txt')
})

test('A managed copy path cannot escape its task folder', () => {
  const { add, inCopy } = attachment('/fixture', null)
  for (const path of ['../other.png', '/tmp/other.png', 'a/../outside.png', '.git/config', 'a//file'])
    assert.equal(add(path), null, path)
  assert.equal(inCopy('../T1', 'image.png'), null)
})

test('literal backslashes in a Unix data root stay distinct from separators', () => {
  const { address, home, learn } = load(source('pics.ts'), {}, '{ address, home, learn }')
  home('/tmp/new\\place')
  assert.equal(address('/tmp/new/place/files/K1/x.png'), null)
  assert.equal(address('/tmp/new\\place/files/K1/x.png'), 'http://pic.localhost/files/K1/x.png')
  learn('/elsewhere\\files\\K1\\x.png')
  assert.equal(address('/elsewhere/files/K1/x.png'), null)
})
