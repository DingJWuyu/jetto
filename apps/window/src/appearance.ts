// X11 exposes the surface with GTK's colour first, before Chromium can draw even a hidden, ready page.
// Keep just the choice needed to open it. System colours need a fresh answer at the next start.
import { homedir } from 'node:os'
import { join } from 'node:path'
import { desktopScheme } from './process.ts'
import { read, replace } from './save.ts'

type Theme = 'dark' | 'light' | 'system'
export function appearance(profile: string) {
  const file = join(profile, 'Jetto.theme')
  const previous = read(file)?.toString()
  let own = false
  let current: Theme = previous === 'dark' || previous === 'light' ? previous : 'system'

  function gtk() {
    const before = process.env.GTK_THEME
    const theme = current === 'system' ? desktopScheme() : current
    if (!theme) return
    own = current !== 'system'
    process.env.GTK_THEME = theme === 'dark' ? 'Adwaita:dark' : 'Adwaita'
    return () => {
      if (before === undefined) delete process.env.GTK_THEME
      else process.env.GTK_THEME = before
    }
  }

  // Without a portal Chromium reads the system's colour from GTK, which began with the choice of the user. So say what the
  // desktop wants, until the next start.
  function system() {
    if (!own) return
    const found = desktopScheme()
    if (found) return found
    if (process.env.GTK_THEME) return /dark/i.test(process.env.GTK_THEME) ? 'dark' : 'light'
    const settings = read(join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'gtk-3.0', 'settings.ini'))?.toString() ?? ''
    return /^\s*(gtk-application-prefer-dark-theme\s*=\s*(1|true)|gtk-theme-name\s*=.*dark)/im.test(settings) ? 'dark' : 'light'
  }

  return {
    gtk,
    dark: (system: boolean) => current === 'system' ? system : current === 'dark',
    remember(choice: Theme) {
      if (current === choice) return
      replace(file, choice)
      current = choice
      return choice === 'system' ? system() : undefined
    },
  }
}
