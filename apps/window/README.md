# The Electron window

This is the unpacked development build. The Tauri program in `apps/desktop` still uses the same interface and engine. The two windows have separate browser stores. Use a fresh, private `JETTO_DATA` for a trial.

## Build on Windows, macOS or Linux

Use Node 24 and the Rust toolchain in `rust-toolchain.toml`. Run these commands from the repository root. Install the dependencies once, and again after a lock file changes.

```
npm --prefix ui ci
npm --prefix apps/window ci
npm --prefix apps/window run build
```

The last command checks the types, builds the interface and release engine and puts them together. On Windows the result is `target/window/jetto.exe`, on Linux `target/window/jetto`, on a Mac `target/window/Jetto.app/Contents/MacOS/jetto`. Each has `jetto-engine` beside it. The Mac bundle has the identifier `dev.jetto.desktop` and an ad hoc signature. Linux needs a working Chromium sandbox and the system command `flock` from util-linux. The Window workflow sets up the sandbox helper on its disposable Ubuntu machine.

Electron is pinned. TypeScript checks both ends of the contract. esbuild makes one script for the main process and one for the sandboxed preload, which can only require Electron. `@electron/asar` puts them and the built interface into `app.asar`. `@electron/fuses` makes Electron load that archive, turns off running as Node, Node options and the inspector, and drops the extra privileges of file URLs. The window loads no npm modules at run time.

On Windows and Linux the first build needs `hunspell_dictionaries.zip` from the pinned Electron release. The build uses Electron's downloader, cache and checksums. Once the zip is in the cache, packing works offline. Keep the entire `resources/dictionaries` directory with its licences. A Mac uses its own spelling service.

On Windows, `resedit` sets the icon and version information at build time. Electron uses ProductName for its Start menu shortcut. The normal development build uses `Jetto (unpacked)` so it leaves the installed shortcut alone. Only for a setup payload, use `npm --prefix apps/window run pack -- --setup` or `npm --prefix apps/window run pack -- --test --setup` to name the product `Jetto`.

## The desktop

Both programs read and write `window.json`, `windows.json` and `appicon.bin` in the data folder. The corner is in physical pixels and the size in unscaled units. On Wayland the compositor chooses the corner. In `webview/chromium`, `Jetto.theme` keeps the choice for the first frame and Windows also has a copy of the current taskbar set in `Jetto.ico`. The page keeps zoom and text size in its own store.

On Windows the system draws the three buttons. On a Mac the window places the red, yellow and green buttons, and supplies the application, File, Edit, View, Window and Help menus. On Linux the page draws the buttons. The desktop moves the window on all three systems. The page keeps control of a press while a menu is waiting for an outside click.

Closing the main window hides Jetto where the tray or Dock can bring it back. On Linux the window checks for a panel with `gdbus` or `busctl`, then for the owner of the X11 tray. With neither available, Close quits. `--tray` starts quietly and a second normal start shows the original window. Quit checks the drafts and asks before leaving an agent or a website running.

Use Ctrl+Shift+N (Cmd+Shift+N on a Mac) in a chat to give it a window of its own. The same shortcut there puts it back. Closing that window keeps the draft. Each chat has its own connection to the engine. Quit checks all the windows and keeps their places for the next start. The tray and the Mac Window menu can bring them all forward or put all the chats back.

Settings, General can start Jetto quietly at sign-in. The Run value, XDG desktop file and Mac launch agent are shared with the Tauri window. `--uninstall` removes Jetto's entry and exits before the window starts. With either `JETTO_DATA` or `JETTO_POS` the choice stays in `startup.txt` in that data folder.

The tray lists waiting tasks by name under **Needs you**. Windows and Linux take the tray image from the same set of colours as the taskbar. On a Mac the number sits beside a template image. Linux keeps a session bus connection open for docks that understand Unity launcher counts.

## Writing and speaking

The text menu shows up to five spelling suggestions before Cut, Copy and Paste. Windows and Linux use the system's preferred languages that Chromium recognises. A Mac supplies its own suggestions.

For speech put `jetto-dictation` (with `.exe` on Windows) beside `jetto-engine`. The unpacked build leaves this optional program out. A supported computer with a microphone can then download a model from Settings or the message box. The program runs locally. The model stays under `dictation` in the data folder. The recording stays in memory.

## Files and links

The interface can ask about a file by task id and a relative path. The engine supplies the roots. The preload reads dropped paths from Chromium. The main process owns the system dialogs, the picture handler and the choice of external programs. Linux uses `gio mime` and `gio` for the plain text editor. If it cannot open the file as text, Jetto shows it in its folder.

The PDF viewer, web pages with scripts off and the media player use `doc:`. **Run scripts** gives the web page a new address at `run:`. **Allow internet** is a separate choice. Both choices last for this visit. Every system can play a recording in parts.

## Check a change

```
npm --prefix apps/window run check
npm --prefix apps/window test
node apps/window/ledger.ts 8
npm --prefix apps/window run pack -- --test
node ui/test/e2e/run.mjs target/window-test --electron --only open,recovery,backup,tauri,crash,lifetime
node ui/test/e2e/run.mjs target/window-test --electron --only files,visuals,frames,windows
node ui/test/e2e/run.mjs target/window-test --electron --only startup,waiting 'sign-in switch' 'Two waiting tasks survive'
```

The Linux notification unit tests need `dbus-daemon`, `gdbus` and PyGObject for `/usr/bin/python3`. They start a private bus and a service of their own.

Both forms of `pack` use the existing `ui/dist` and `target/release/jetto-engine`. The test pack has its own output folder. Only that archive, started with `--fake` and a data folder of its own, enables DevTools and requests a local debugging port. The ordinary build compiles this choice to false, disables DevTools in the window and removes the remote debugging switches at startup. Setting test variables or passing `--fake` to the ordinary build leaves it closed. See [the driver and the flows](../../ui/test/e2e/README.md).

## Keep the ledger

`node apps/window/ledger.ts --list` reads the old files and tests from commit `c2d56bd0` and adds the paths listed in the script. A shallow checkout needs `git fetch --no-tags --depth=1 origin c2d56bd0d28440b67ece840a04eb07231da2ff84` first.

For every source, [ledger.tsv](../../docs/ledger.tsv) gives its milestone, replacement and evidence, or a reason for retiring it. A dash marks an unused field. Only later milestones may leave all three fields open. The check now goes through M8. At 16 the whole list must be complete.
