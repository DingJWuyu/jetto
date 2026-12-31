// Portable Linux copies need permission for their permanent path, not for one version or mount.
import { createHash } from 'node:crypto'
import { statSync } from 'node:fs'
import { join } from 'node:path'
import { start } from './process.ts'
import type { Question } from './quitting.ts'
import { read, replace } from './save.ts'

export function ruleFor(path: string) {
  if (!path.startsWith('/') || /["\r\n\0\uFFFD]/.test(path)) return
  const name = 'dev.jetto.' + createHash('sha256').update(path).digest('hex').slice(0, 8)
  const literal = path.replace(/[*?[\]{}^@\\]/g, '\\$&')
  const text = `abi <abi/4.0>,
include <tunables/global>
profile ${name} "${literal}" flags=(unconfined) {
  userns,
}
`
  return { file: '/etc/apparmor.d/' + name, text }
}

// The launcher trusts the file on the next start. Only publish it if the kernel accepted the rule.
// The name contains only a digest. The path goes to the parser as data and never into a shell command.
const load = `set -C
rule=$(/bin/cat) && printf '%s\\n' "$rule" | /usr/sbin/apparmor_parser -r && printf '%s\\n' "$rule" > "$1"`

function executable(path: string) {
  try { const info = statSync(path); return info.isFile() && (info.mode & 0o111) !== 0 }
  catch { return false }
}

type Rule = NonNullable<ReturnType<typeof ruleFor>>
async function install({ file, text }: Rule): Promise<string | undefined> {
  const pkexec = ['/usr/bin/pkexec', '/bin/pkexec'].find(executable)
  if (!pkexec) return 'This system needs pkexec to ask for your password. Install it and try again in Settings, Privacy.'
  const code = await new Promise<number | null>(done => {
    const child = start(pkexec, ['--disable-internal-agent', '/bin/sh', '-c', load, 'jetto', file], { stdio: ['pipe', 'ignore', 'ignore'] })
    child.on('error', () => done(null))
    child.on('close', done)
    // Cancelling the password can close the pipe before the write.
    child.stdin!.on('error', () => done(null)).end(text)
  })
  if (code === 0) return
  if (code === 126 || code === 127) return 'Permission was not granted. You can try again in Settings, Privacy.'
  return 'Linux couldn’t turn on protection for this copy of Jetto. You can try again in Settings, Privacy.'
}

function answers(file: string): Record<string, boolean> {
  try {
    const saved = JSON.parse(read(file)?.toString() ?? '{}')
    if (saved && typeof saved === 'object' && !Array.isArray(saved)) return saved
  } catch { /* Ask again if the file is damaged. */ }
  return {}
}

export function sandbox(profile: string, copy: { path: string; launcher: string }, ask: (q: Question) => Promise<boolean | undefined>,
    restart: (launcher: string, here: () => boolean) => Promise<void>, put = install, present = executable) {
  const file = join(profile, 'sandbox.json'), saved = answers(file)
  let pending: Promise<boolean> | undefined, allowed = false, begun = false
  const question = (title: string, message: string, buttons: string[]) => ask({ title, message, buttons, line: message })
  const here = () => present(copy.path) && present(copy.launcher)
  const moved = () => question('Jetto has moved', 'Open Jetto from its new location.', ['OK'])

  async function decide() {
    if (!allowed) {
      const yes = await question('Protect web pages and files?',
        'Jetto can shield web pages and files that agents show you from the rest of your computer.\n\nLinux needs your permission once, with your password. Until then, the browser tab and Run scripts are off.',
        ['Allow', 'Not now'])
      if (yes === undefined) return false
      if (yes && !here()) { await moved(); return false }
      const rule = ruleFor(copy.path)
      const error = !yes ? undefined : rule ? await put(rule) : 'Move Jetto to a path without quotation marks or line breaks and open it again.'
      allowed = yes && !error
      saved[copy.path] = allowed
      replace(file, JSON.stringify(saved))
      if (error) await question('Protection is off', error, ['OK'])
      if (!allowed) return false
    }
    if (await question('Restart Jetto?', 'Protection will turn on the next time Jetto starts.', ['Restart now', 'Later'])) {
      if (here()) await restart(copy.launcher, here)
      // Quit can ask something else first. The copy can move until its window ends.
      if (!here()) await moved()
    }
    return true
  }

  function allow(what?: unknown) {
    // Settings can open while the question or the password still waits.
    if (what === 'state') return pending ? pending.then(() => allowed) : allowed
    if (what !== undefined) throw new Error()
    return pending ??= decide().finally(() => { pending = undefined })
  }
  return {
    // After a quiet start the first window can be a separate chat.
    first() {
      if (begun) return
      begun = true
      if (saved[copy.path] !== false) return allow()
    },
    allow,
  }
}
