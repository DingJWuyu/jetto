// Chromium reads a test tone as its microphone. No real input, speakers or model take part.
import { existsSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { assert, exe, str } from './lib.mjs'
import { crash } from './crash.mjs'
import { makeWav } from './things.mjs'
import { box, close, closed, detach, start } from './windows.mjs'

const button = '.box-r .b[aria-label^="Speak your message"]'
const state = t => t.run(() => window.jetto.call('dictation', { what: { do: 'state' } }))
const alive = pid => { try { process.kill(pid, 0); return true } catch { return false } }
const gone = (t, pid) => t.wait(() => !alive(pid), 'the speech program ended')
function seed({ top }) {
  const wav = join(top, 'tone.wav')
  writeFileSync(wav, makeWav(2))
  return { JETTO_TEST_MICROPHONE: wav }
}
const program = resolve(process.argv[2], 'examples/pretend-dictation' + exe)
const env = { JETTO_POS: undefined, JETTO_TEST_DICTATION: program }
const refusal = (t, video = false) => t.run(async video => {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video })
    stream.getTracks().forEach(track => track.stop())
    return 'allowed'
  } catch (error) { return error.name }
}, video)

async function speak(t) {
  const before = t.w.outside().length
  await t.click(button, '', 30_000)
  await t.until('!!document.querySelector(".dct-c, .dct")', 'the card or the microphone')
  if (await t.run('!!document.querySelector(".dct-c")')) await t.click('.dct-c .b', 'Start speaking')
  await t.until('!!document.querySelector(".dct-w")', 'it listens', 30_000)
  await t.until(`[...document.querySelectorAll('.dct-w i')].some(i => +i.style.scale.split(' ').at(-1) > 0.15)`, 'the bars follow the voice')
  const pid = await t.wait(() => Number(/Started dictation (\d+)\./.exec(t.w.outside().slice(before))?.[1]), 'the speech program')
  assert.ok(alive(pid))
  return pid
}
const words = (t, n) => t.until(`(${box}?.match(/Pretend words of \\d+ seconds\\./g) ?? []).length === ${n} && !document.querySelector('.dct')`, 'the words in the box')

export default [
  ['No button to speak without its program', async t => {
    assert.ok(!existsSync(join(t.w.bin, 'jetto-dictation' + exe)))
    const d = await state(t)
    assert.equal(d.can, false)
    assert.equal(d.mic, null)
    assert.ok(await t.run(`navigator.mediaDevices.enumerateDevices().then(d => d.some(x => x.kind === 'audioinput'))`))
    assert.ok(!await t.run(`!!document.querySelector(${str(button)})`))
    await t.run(() => window.jetto.call('dictation', { what: { do: 'mic' }, run: 1 }))
    assert.equal(await refusal(t), 'NotAllowedError', 'JETTO_POS refuses the microphone even after a press')
  }, { seed }],

  ['Speak a message, hide the window, crash and reload while listening', async t => {
    assert.ok(existsSync(program))
    assert.equal((await state(t)).can, true)
    assert.equal(await refusal(t), 'NotAllowedError', 'no press')
    await t.run(() => window.jetto.call('dictation', { what: { do: 'mic' }, run: 1 }))
    assert.equal(await refusal(t, true), 'NotAllowedError', 'no camera')
    const first = await speak(t)
    await t.until(`document.querySelector('.dct-t')?.textContent >= '0:05'`, 'five seconds of speech')
    await t.click('.dct .b', 'Stop')
    await words(t, 1)
    await gone(t, first)
    assert.ok(Number(/of (\d+) seconds/.exec(await t.run(box))[1]) >= 4)
    assert.equal(await refusal(t), 'NotAllowedError', 'no permission kept')
    const second = await speak(t)
    await t.until(`document.querySelector('.dct-t')?.textContent >= '0:01'`, 'the second message')
    await t.main.send('Emulation.setFocusEmulationEnabled', { enabled: false })
    t.w.control('hide')
    await t.until('document.hidden', 'the hidden page')
    await gone(t, second)
    t.w.control('show')
    await t.until('!document.hidden', 'the window came back')
    await words(t, 2)
    assert.equal(t.events().length, 0, 'nothing was sent')
    const third = await speak(t)
    await crash(t, 1)
    await gone(t, third)
    await t.until(`!!${t.find(button)}`, 'the microphone after the crash')
    assert.equal(await refusal(t), 'NotAllowedError', 'the new page has no permission')
    const fourth = await speak(t)
    await t.main.send('Page.reload')
    await gone(t, fourth)
    await t.until(`!!${t.find(button)}`, 'the new page can speak again')
    assert.equal(t.events().length, 0)
    assert.ok(!existsSync(join(t.data, 'webview/window.log')))
  }, { seed, env }],

  ...process.platform !== 'linux' ? [] : [['The microphone goes to the other window without late words', async t => {
    const id = await start(t, 'One apple.'), chat = await detach(t, id)
    try {
      const first = await speak(t)
      const other = await speak(chat)
      await gone(t, first)
      await t.until(`document.querySelector('.dct-bad')?.innerText.includes('another window')`, 'why the microphone closed')
      assert.equal(await chat.run(box), '')
      assert.equal(await t.run(() => window.jetto.call('dictation_sound', { run: 1, part: new Uint8Array(2) }).then(() => true, () => false)), false)
      assert.ok(alive(other))
      await chat.click('.dct .b', 'Stop')
      await words(chat, 1)
      await gone(t, other)
      assert.equal(await t.run(box), '')
      const last = await speak(chat)
      await close(chat)
      await closed(t, chat, id)
      await gone(t, last)
    } finally { chat.main.close() }
  }, { seed, env }]],
]
