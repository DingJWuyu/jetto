// X11 exposes the surface with GTK's colour first, before Chromium can draw even a hidden, ready page.
// Keep just the choice needed to open it. System colours need a fresh answer at the next start.
import { join } from 'node:path'
import { desktopScheme } from './process.ts'
import { read, replace } from './save.ts'

type Theme = 'dark' | 'light' | 'system'
export function appearance(profile: string) {
  const file = join(profile, 'Jetto.theme')
  const previous = read(file)?.toString()
  let current: Theme = previous === 'dark' || previous === 'light' ? previous : 'system'

  function gtk() {
    const before = process.env.GTK_THEME
    const theme = current === 'system' ? desktopScheme() : current
    if (!theme) return
    process.env.GTK_THEME = theme === 'dark' ? 'Adwaita:dark' : 'Adwaita'
    return () => {
      if (before === undefined) delete process.env.GTK_THEME
      else process.env.GTK_THEME = before
    }
  }

  return {
    gtk,
    dark: (system: boolean) => current === 'system' ? system : current === 'dark',
    remember(choice: Theme) {
      if (current === choice) return
      replace(file, choice)
      current = choice
    },
  }
}
