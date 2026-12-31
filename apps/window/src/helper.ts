// This import comes first in main.ts. No timer, promise or window can run in these modes.
import { app } from 'electron'
import { closeSync, readFileSync, unlinkSync, writeFileSync, writeSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { detect } from './copy.ts'
import { dataFolder } from './data.ts'
import { ask, asRoot, send } from './deb.ts'
import { savedRelease } from './download.ts'
import { reopen } from './install.ts'
import { windowLock, working } from './locks.ts'
import { replace } from './save.ts'
import { source } from './source.ts'
import { discard, prepare, putInPlace, Refusal, type Staged } from './swap.ts'
import { drive, trace } from './test.ts'
import { newer, version } from './version.ts'

// Only the installed test build can stop at a named step for the interruption tests.
function checkpoint(step: string) {
  if (drive && process.env.JETTO_TEST_HALT === step && process.env.JETTO_TEST_LOG) {
    trace(`Helper ${process.pid} at ${step}.`)
    process.kill(process.pid, 'SIGSTOP')
  }
}

function reply() {
  checkpoint('before reply')
  try { writeSync(1, 'waiting\n'); return true }
  catch (error) {
    // The window closed before giving permission. The download is still good.
    if ((error as NodeJS.ErrnoException).code === 'EPIPE') return false
    throw error
  }
}

function finish(mine: string) {
  const folder = join(dataFolder(process.env), 'update')
  const lock = windowLock(folder, working)
  const copy = detect(), open = process.argv.includes('--open'), tray = process.argv.includes('--tray')
  let stage: Staged | undefined, input: number | undefined, agreed = false, done = false
  try {
    if (copy.kind !== 'folder' && copy.kind !== 'appimage' && copy.kind !== 'bundle' && copy.kind !== 'deb') throw new Refusal('permission')
    // A manual installation can put a newer helper here while the old window still offers a restart.
    const wanted = process.argv[2]
    const installed = version(wanted) && version(mine) && !newer(wanted, mine)
    if (!installed) {
      const place = source(copy.kind)
      const saved = place && savedRelease(folder, place, mine)
      if (!saved || saved.release.version !== wanted || saved.release.sha256 !== process.argv[3]) throw new Refusal('changed')
      // Quit already stopped the engine. Once we hold the lock it can close while we unpack.
      if (!open && !reply()) return 0
      if (copy.kind === 'deb') {
        if (!copy.tools || !open || tray) throw new Refusal('permission')
        input = send(saved.file, saved.list, saved.release)
      } else {
        stage = prepare({ kind: copy.kind, target: copy.target }, saved.file, saved.release, () => checkpoint('unpacked'))
      }
    }
    if ((open || installed) && !reply()) return 0
    checkpoint('waiting')
    // The last draft and the engine have to agree. Even then it is EOF that says the window has really gone.
    if (readFileSync(0, 'utf8') !== '1') return 0
    agreed = true
    if (!installed) {
      checkpoint('before swap')
      if (copy.kind === 'deb') ask(copy.tools!.pkexec, input!)
      else putInPlace(stage!)
      checkpoint('after swap')
    }
    done = true
  } catch (error) {
    const why = error instanceof Refusal ? error.message : 'files'
    replace(join(folder, 'refused.txt'), why, true)
  } finally {
    // Another program may now occupy the original name. Keep the backup and do not start that program.
    if (stage && discard(stage) === 'recovery') agreed = false
    if (input !== undefined) closeSync(input)
    try { unlinkSync(join(folder, working)) } catch { /* The lock itself goes when closed. */ }
    closeSync(lock)
  }
  if (agreed && open) {
    checkpoint('before reopening')
    reopen(copy, tray)
  }
  return done ? 0 : 1
}

if (process.argv[1] === '--version') {
  const folder = dirname(process.execPath)
  // On Windows the GUI executable can bypass setup's stdout pipe. Only the staged copy leaves its reply here.
  if (process.platform === 'win32' && basename(folder) === '.jetto-new') {
    try { writeFileSync(join(folder, '.version'), app.getVersion(), { flag: 'wx' }) }
    catch { process.exit(1) }
  } else writeSync(1, app.getVersion() + '\n')
  process.exit(0)
}

if (process.platform !== 'win32') {
  const mode = process.argv[1]
  if (mode === '--install-deb') {
    if (process.platform !== 'linux' || process.argv.length !== 3 || process.argv[2] !== '--no-sandbox') process.exit(1)
    const mine = app.getVersion()
    process.noAsar = true
    try { process.exit(asRoot(mine)) }
    catch { process.exit(1) }
  }
  if (mode === '--finish-update') {
    const mine = app.getVersion()
    // app.asar in the new copy is a file, not a directory of this process.
    process.noAsar = true
    try { process.exit(finish(mine)) }
    catch { process.exit(1) }
  }
}
