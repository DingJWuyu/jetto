// The helper waits for the window's end of its input pipe to close. Until then it can be called off.
import { testHelper } from './test.ts'

export type How = 'open' | 'tray' | 'quit'
export type Helper = {
  refused: () => Promise<boolean>
  callOff: () => Promise<void>
}

// M15 supplies the real installer. An ordinary copy keeps the download and reports that it couldn't start.
export function begin(file: string, how: How): Helper | undefined {
  const child = testHelper(file, how === 'quit' ? [] : how === 'tray' ? ['--open', '--tray'] : ['--open'])
  if (!child) return
  const ended = new Promise<void>(done => {
    child.once('exit', () => done())
    child.once('error', () => done())
  })
  if (!child.pid) return
  // A slow machine can take longer to start Node than the engine takes to stop. The stand-in says when it is waiting.
  const waiting = new Promise<void>(done => child.stdout!.once('data', () => done()))
  return {
    async refused() {
      await Promise.race([waiting, ended])
      return child.exitCode !== null || child.signalCode !== null
    },
    async callOff() {
      child.kill('SIGKILL')
      await ended
    },
  }
}
