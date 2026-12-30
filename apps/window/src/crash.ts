import { at } from '../../../ui/src/bridge.ts'

// The old address can be empty after a crash. Both pages have fixed addresses in the archive.
export const stopped = at.page + 'stopped.html'
const waits = [0, 1000, 4000]

export class Crashes {
  private times: number[] = []
  private back = false

  next(now: number) {
    this.times = this.times.filter(t => now - t < 120_000)
    const wait = waits.at(this.times.length)
    this.times.push(now)
    this.back = wait !== undefined
    return wait
  }

  cameBack() {
    if (!this.back) return null
    this.back = false
    return 'page' as const
  }
}

// The native buttons remain on Windows and Mac. Linux needs its own Close button.
export function plainPage(html: string, system: NodeJS.Platform) {
  html = html.replace('data-tauri-drag-region', 'style="app-region: drag"')
  if (system !== 'linux') html = html.replace(/<a class="x".*?<\/a>/, '')
  if (system === 'darwin') return html.replace(/Starting Windows [^<]+/, 'Starting this Mac again often helps.')
  if (system === 'linux') return html.replace('Starting Windows', 'Starting this computer').replace('class="x"', 'class="x" style="app-region: no-drag"')
  return html
}
