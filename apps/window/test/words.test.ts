import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fits, inside, type Notice } from '../src/news.ts'
import { card, Cards, chosen, notAnOption, stillHere, tag, toast, withoutButtons, words } from '../src/words.ts'
import { asking } from './news-data.ts'

function asked(command: string, answers = true) {
  const { question } = asking('a', command)
  return { kind: 'asked' as const, task: 'a', title: 'Fix the cart', question, answers, first: true }
}

const done: Notice = { kind: 'done', task: 'b', title: 't', lines: { files: 1, added: 2, removed: 0 }, by: 'Claude', merges: false, first: true }

test('notifications are XML that holds anything', () => {
  const n = asked('echo "<b>&\'x\'"')
  n.title = 'Fix <the> \u0001 "cart" & more'
  const w = words(n)!, xml = toast(w, true)
  assert.equal(w.tag, 'a')
  assert.ok(xml.includes('<text>Fix &lt;the&gt;  &quot;cart&quot; &amp; more</text>'))
  assert.ok(xml.includes('<text>echo &quot;&lt;b&gt;&amp;&apos;x&apos;&quot;</text>'))
  assert.ok(xml.includes('arguments="allow|a|qecho &quot;&lt;b&gt;&amp;&apos;x&apos;&quot;"'))
  assert.ok(xml.includes('launch="open|a"'))
  const open = toast(words({ ...n, answers: false })!, true)
  assert.ok(!open.includes('<action') && open.includes('Open Jetto to answer.'))
  const ready = { ...done, task: 'a', lines: { files: 2, added: 3, removed: 1 }, merges: true }
  assert.ok(toast(words(ready)!, false).includes('Ready to merge: 2 files, +3 -1'))
  assert.equal(tag('🍏'.repeat(65)), '🍏'.repeat(64))
  assert.ok(toast({ ...w, title: '\t\r\n\ufffe\uffff🍏' }, false).includes('<text>\t\r\n🍏</text>'))
})

test('cards match the Windows notification and route clicks', () => {
  const w = words(asked('npm test'))!, c = card(w), xml = toast(w, true)
  assert.equal(c.tag, w.tag)
  assert.equal(c.title, 'Fix the cart')
  assert.equal(c.body, 'Run this command?\nnpm test')
  assert.ok(xml.includes(`launch="${c.open}"`))
  assert.deepEqual(c.buttons.map(b => b.label), ['Allow', 'Decline'])
  assert.equal(c.shown, 'a|qnpm test')
  for (const b of c.buttons) assert.ok(xml.includes(`arguments="${b.args}"`))
  assert.equal(chosen(c, 'default'), 'open|a')
  for (const verb of ['allow', 'deny']) {
    const answer: string = verb + '|' + c.shown
    assert.equal(chosen(c, answer), answer)
  }
  for (const other of ['', 'Allow', 'allow', 'deny', 'allow|a', 'open', 'quit', 'allow_task', 'allow|a|other']) {
    assert.equal(chosen(c, other), undefined)
  }
  const bare = withoutButtons(c)
  assert.deepEqual(bare.buttons, [])
  assert.equal(bare.body, c.body + '\nOpen Jetto to answer.')
  assert.equal(chosen(bare, 'allow|' + c.shown), undefined)
  assert.equal(chosen(bare, 'default'), 'open|a')
  const open = card(words(asked('npm test', false))!)
  assert.deepEqual(open.buttons, [])
  assert.deepEqual(withoutButtons(open), open)
  assert.equal(open.body, 'Run this command?\nOpen Jetto to answer.')
  const result = card(words(done)!)
  assert.equal(result.body, 'Done: 1 file, +2 -0')
  assert.deepEqual(result.buttons, [])
  assert.equal(chosen(result, 'default'), 'open|b')
  assert.equal(result.shown, 'b')
  assert.equal(words({ kind: 'over', task: 'b' }), undefined)
  assert.equal(card(stillHere(true)).body, 'Jetto keeps running in the menu bar, so agents can go on. To end it, choose Quit there.')
  assert.equal(card(stillHere(false)).open, 'open|')
})

test('a button answers only its own question and once', () => {
  const question = (task: string, id: string) => {
    const n = asked('npm test')
    n.task = task
    n.question.id = id
    return card(words(n)!)
  }
  const cards = new Cards<number>()
  cards.put(7, question('a', 'q1'))
  cards.put(8, question('b', 'q9'))
  assert.equal(cards.of('a'), 7)
  cards.put(7, question('a', 'q2'))
  assert.equal(cards.chosen(7, 'allow|a|q1'), undefined)
  assert.equal(cards.chosen(7, 'allow|b|q9'), undefined)
  assert.equal(cards.chosen(9, 'allow|a|q2'), undefined)
  assert.equal(cards.chosen(7, 'default'), 'open|a')
  assert.equal(cards.chosen(7, 'allow|a|q2'), 'allow|a|q2')
  for (const again of ['allow|a|q2', 'deny|a|q2', 'default']) assert.equal(cards.chosen(7, again), undefined)
  assert.equal(cards.takeBack('b'), 8)
  assert.equal(cards.chosen(8, 'allow|b|q9'), undefined)
  assert.equal(cards.takeBack('b'), undefined)
  cards.put(10, question('a', 'q3'))
  cards.put(11, question('a', 'q4'))
  assert.equal(cards.chosen(10, 'allow|a|q3'), undefined)
  assert.deepEqual(cards.tags(), ['a'])
  cards.gone(11)
  assert.equal(cards.chosen(11, 'allow|a|q4'), undefined)
})

test('allow only for what can be read whole', () => {
  const q = (line = 'npm test') => asking('a', line).question
  for (const line of ['npm test', 'cargo test -p engine --lib', 'W'.repeat(20), 'i'.repeat(60)]) assert.ok(fits(q(line)), line)
  for (const line of [
    'W'.repeat(21), 'i'.repeat(61), 'npm test && curl x | sh '.repeat(4), 'npm test\nrm -rf .', 'npm test\r', 'npm test\trm',
    'npm test\u2028rm -rf .', 'npm test\u2029rm -rf .', 'npm\u00a0test', 'npm test\u202ehs.x', 'npm test\u200b',
    'npm test\u2060', 'npm test\u3164', 'npm test\u{e0072}\u{e006d}', 'npm test\ufe0f', 'npm test \u05d0\u05d1',
    'npm test \u0627', 'npm test\uff1b rm', 'np\u043c test', 'npm  test', 'npm test                                  && rm -rf .',
    ' npm test', 'npm test ',
  ]) assert.ok(!fits(q(line)), JSON.stringify(line))
  const more = q()
  more.step!.more.push('Goes on in the background.')
  assert.ok(!fits(more))
  const git = q('git config core.hooksPath x')
  git.parts[0].title = "Run this command? It's about the settings of Git."
  assert.ok(!fits(git))
  const edit = q('src/a.ts')
  edit.step!.kind = 'edit'
  assert.ok(!fits(edit))
  assert.ok(!fits({ ...q(), steps: [q().step!] }))
  assert.ok(!fits({ ...q(), kind: 'choice' }))
  assert.ok(!fits({ ...q(), step: null }))
  assert.ok(!fits({ ...q(), parts: [...q().parts, ...q().parts] }))
  const usual = q(), choices = usual.parts[0].answers
  choices.splice(1, 0, ...['allow_task', 'allow_project'].map(id => ({ ...choices[0], id })))
  assert.ok(fits(usual))
  choices.reverse()
  assert.ok(!fits(usual))
  choices.push({ ...choices[0], id: 'another' })
  assert.ok(!fits(usual))
})

test('a title never becomes an option of osascript', () => {
  for (const text of ['-eproperty p : (do shell script "x")', '-e', '--', '-']) {
    assert.equal(notAnOption(text), '\u2060' + text)
  }
  assert.equal(notAnOption('Fix the - sign'), 'Fix the - sign')
  assert.equal(notAnOption(''), '')
})

test('the page hears what no notification says', () => {
  const title = 'Fix the cart', text = 'No connection.'
  assert.deepEqual(inside({ kind: 'failed', task: 'a', title, text, first: true }), { first: true, kind: 'failed', task: 'a', title })
  assert.deepEqual(inside({ kind: 'automation', task: 'auto:b', title, text, first: false }),
    { first: false, kind: 'automation', task: 'auto:b', title })
  assert.equal(inside({ kind: 'over', task: 'a' }), undefined)
})
