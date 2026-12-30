// Stand in for the installer. This process changes nothing. Closing its input means the window has gone.
import { appendFileSync, existsSync, watch, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const data = process.env.JETTO_DATA
const record = line => appendFileSync(join(data, 'helper.log'), JSON.stringify(line) + '\n')
record({ pid: process.pid, args: process.argv.slice(2) })
if (existsSync(join(data, 'refuse'))) {
  writeFileSync(join(data, 'update/refused.txt'), 'busy')
  process.exit(1)
}

process.stdin.on('end', () => { record('closed'); process.exit(0) })
process.stdin.resume()
// The test can type while the helper is still starting up, after the engine has stopped.
const hold = join(data, 'hold')
if (existsSync(hold)) await new Promise(resolve => {
  const watcher = watch(data, check)
  function check() {
    if (existsSync(hold)) return
    watcher.close()
    resolve()
  }
  check()
})
if (process.argv.includes('--open')) process.stdout.write('waiting')
