// On GitHub the engine and speech program can be kept between trials of setup.
import { execFileSync } from 'node:child_process'
import { homedir } from 'node:os'
import { resolve } from 'node:path'
import { buildPrivacy } from './build-privacy.mjs'
import { cmake, speechArgs, speechEnv } from './speech.mjs'

const root = resolve(import.meta.dirname, '..')
export function buildRust(tauri) {
  if (process.platform !== 'win32') throw Error('Build the Windows programs on Windows.')
  const tool = cmake()
  if (!tool) throw Error('CMake is missing. It comes with the C++ tools of Visual Studio, or set CMAKE to cmake.exe.')
  const target = resolve(root, process.env.CARGO_TARGET_DIR ?? 'target')
  const flags = [
    // Start without Microsoft's Visual C++ files and keep the local paths and build time out of the programs.
    '-Ctarget-feature=+crt-static', ...buildPrivacy(homedir(), root, target).flags, '-Clink-arg=/Brepro',
  ]
  const cargo = (args, env) => execFileSync('cargo', args, {
    cwd: root, stdio: 'inherit', windowsHide: true, env: { ...process.env, CARGO_ENCODED_RUSTFLAGS: flags.join('\x1f'), ...env },
  })
  cargo(['build', '--release', '--locked', '-j', '4', '-p', 'engine', ...(tauri ? ['-p', 'jetto'] : [])])
  cargo(speechArgs(), { ...speechEnv(), CMAKE: tool })
}

if (import.meta.main) buildRust(false)
