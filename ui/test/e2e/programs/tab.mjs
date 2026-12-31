// A regular engine, a new home and no account. Only the two little programs below can answer for Claude and Codex.
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { delimiter, dirname, join } from 'node:path'
import { ask, assert, fact, shop, windows } from '../lib.mjs'
import { openTab } from '../tab.mjs'
import { sees } from '../things.mjs'

const kinds = ['claude', 'codex']
function seed({ top }) {
  const bin = join(top, 'programs'), home = join(top, 'home')
  mkdirSync(bin)
  copyFileSync(join(import.meta.dirname, 'agent.mjs'), join(bin, 'agent.mjs'))
  const env = {
    JETTO_TEST_NODE: process.execPath, HOME: home, USERPROFILE: home, TERM: 'xterm', SHELL: '/bin/sh',
    XDG_CONFIG_HOME: join(home, 'config'), XDG_CACHE_HOME: join(home, 'cache'), XDG_DATA_HOME: join(home, 'share'),
    CODEX_HOME: join(home, 'codex'), CLAUDE_CONFIG_DIR: join(home, 'claude'),
    GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(home, 'none'), TMPDIR: top, TEMP: top, TMP: top,
  }
  if (windows) {
    // Jetto deliberately skips command scripts. The launcher forwards stdin, stdout and arguments to Node.
    const build = join(bin, 'claude.exe')
    execFileSync('rustc', [join(import.meta.dirname, 'start.rs'), '-o', build], { cwd: top, windowsHide: true })
    copyFileSync(build, join(bin, 'codex.exe'))
    const git = execFileSync('where.exe', ['git.exe'], { encoding: 'utf8', windowsHide: true }).split(/\r?\n/)[0]
    const { SystemRoot, ComSpec, PATHEXT } = process.env
    Object.assign(env, { SystemRoot, ComSpec, PATHEXT, APPDATA: home, LOCALAPPDATA: home,
      PATH: [bin, dirname(git), join(SystemRoot, 'System32'), SystemRoot].join(delimiter) })
  } else {
    env.PATH = [bin, '/usr/bin', '/bin'].join(delimiter)
    for (const kind of kinds) writeFileSync(join(bin, kind),
      '#!/bin/sh\nexec "$JETTO_TEST_NODE" "${0%/*}/agent.mjs" ' + kind + ' "$@"\n', { mode: 0o700 })
  }
  return { engineEnv: env }
}

async function programs(t) {
  const { agents } = await ask(t, 'agents.check')
  assert.ok(!agents.some(a => a.kind === 'fake'), 'the engine started without --fake')
  for (const agent of kinds) {
    const info = agents.find(a => a.kind === agent)
    assert.equal(info?.version, agent === 'claude' ? '2.1.347' : '0.179.0')
    assert.equal(info.signed_in, true)
    const file = join(t.top, 'programs', agent + '.jsonl')
    const log = () => existsSync(file) ? readFileSync(file, 'utf8').split('\n').slice(0, -1).map(line => JSON.parse(line)) : []
    const folder = shop(join(t.top, agent)), title = 'Garden ' + randomUUID()
    writeFileSync(join(folder, agent + '.html'), '<h1>' + title + '</h1>')
    const { project } = await ask(t, 'project.add', { folder })
    const choices = { project: project.id, agent, account: '', works: 'folder', model: null, effort: null, setting: 'on_its_own' }
    // New task doesn't ask ahead in the interface yet. Use the window's own connection for both calls.
    await ask(t, 'agent.warm', choices)
    const list = await t.wait(() => log().find(x => x.step === 'tools'), agent + ' listed its tools')
    assert.ok(list.info.includes('page'), agent + ' was offered ' + JSON.stringify(list.info))
    assert.deepEqual(log().map(x => x.step), ['start', 'tools'])
    const { task } = await ask(t, 'task.start', { ...choices, files: [], text: 'Look at the garden.' })
    await t.wait(() => log().some(x => x.step === 'answer'), agent + ' heard back from the window')
    assert.deepEqual(log().map(x => x.step), ['start', 'tools', 'call', 'answer'])
    assert.ok(log().every(x => x.pid === list.pid), 'the same program from before Send made the call')
    await t.wait(() => t.events().some(e => e.task === task.id && e.type === 'turn.done'), agent + ' finished')
    const steps = t.events().filter(e => e.task === task.id && e.type === 'step.done' && e.data.step.kind === 'page')
    assert.equal(steps.length, 1)
    assert.equal(log().at(-1).info, true, agent + ' heard ' + steps[0].data.output)
    assert.ok(steps[0].data.ok, agent + ' completed the step')
    // On a small desktop the first chat's panel covers the task list.
    if (await t.run('!!document.querySelector(".panel.over")')) await t.click('.panel-h .b', 'Close')
    await t.click('.nav.task[data-key="' + task.id + '"]')
    await sees(t, title, '[data-chat] .md')
    await openTab(t)
    await t.until('document.querySelector(".web-a input")?.value === "' + agent + '.html"', 'the agent’s page in its tab')
    const page = await t.w.page(x => x.url.endsWith('.files.localhost/' + agent + '.html'))
    assert.equal(await page.run('document.querySelector("h1").textContent'), title)
    page.close()
    fact(agent + ' started once before Send and read the page through ' + list.info.join(', ') + '.')
  }
  assert.equal(t.w.started().length, 1)
}

export default ['The prestarted Claude and Codex programs both use the page in their chat', programs, { seed, limit: 90 }]
