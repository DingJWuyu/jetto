import assert from 'node:assert/strict'

// A hosted Intel Mac can take several times as long on the same input from one run to the next.
const report = process.platform === 'darwin' && process.arch === 'x64' && process.env.JETTO_REPORT_SLOW_TESTS === '1'

export function checkTime(fast, detail) {
  if (report && !fast) console.log('Slow on the Intel Mac. ' + detail)
  else assert.ok(fast, detail)
}
