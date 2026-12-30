// The normal archive is built without this switch. A test keeps only its own process ids and milestones, never a message.
import { appendFileSync } from 'node:fs'

declare const TEST_BUILD: boolean
export const drive = typeof TEST_BUILD !== 'undefined' && TEST_BUILD && !!process.env.JETTO_DATA && process.argv.includes('--fake')
export function trace(line: string) {
  if (drive && process.env.JETTO_TEST_LOG) appendFileSync(process.env.JETTO_TEST_LOG, line + '\n')
}
