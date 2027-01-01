# Jetto for macOS

## Build the Electron downloads

Use a Mac of the target architecture with the workspace toolchains. Use [the workspace requirements](../../README.md#build), CMake and Xcode. These commands use a new output directory and the checks in [Window packages](../../.github/workflows/window-packages.yml).

```sh
export MACOSX_DEPLOYMENT_TARGET=13.3
npm --prefix ui ci
npm --prefix apps/window ci
npm --prefix ui run build
node apps/window/node_modules/electron/install.js
cargo build --locked --release -j 4 -p engine
node packaging/speech.mjs build
cargo fetch --locked --target "$(rustc -vV | awk '/^host:/ {print $2}')"
node apps/window/build.ts --unsigned
cp target/release/jetto-dictation target/window/
mkdir -p target/mac/window/downloads
app=target/mac/window/Jetto.app
for action in build check; do
  node packaging/mac/bundle.mjs "$action" --reviewed --applications --with target/window --out "$app" || exit 1
done
node packaging/mac/oldest.mjs "$app"
bash packaging/mac/package.sh "$app" "$(node -p process.arch)" target/mac/window/downloads
```

The window build prepares the helpers and sets the switches in Electron's framework. The packager adds the speech program, icon and licence texts. The check compares the app with the pinned distribution and the prepared inputs before signing. Only the launcher may load the bundled Electron framework. The minimum system is macOS 13.3.

`package.sh` calls `sign.sh` unless given `--signed`. The workflow signs first so it can open the app before compression. It checks the signatures and relative links in both downloads. `installed.mjs` copies the app out of the mounted image and runs `install.sh` with `JETTO_FROM` for the archive. Only a separate test build has a debugging port. Run `node --test packaging/mac/test*.mjs` on Linux or Mac for the checks with stand-ins.


## What goes in the app

`Contents/MacOS` holds `jetto`, `jetto-engine` and `jetto-dictation`. `Contents/Resources` holds the icon, notices and `app.asar`. `Contents/Frameworks` holds Electron and the helper apps. The packager preserves the framework links and checks file names, permissions, architecture and contents against the input. The application identifier is `dev.jetto.desktop`.

[Window packages](../../.github/workflows/window-packages.yml) runs separately on Apple silicon and Intel. Each job makes a disk image with an Applications link and a compressed archive for the install script and updater. Each file has a limit of 160,000,000 bytes. The two jobs provide one set of [downloads and checksums](TESTING.md). [Release](../../docs/RELEASE.md) uses the same steps.

See [the local checks](NATIVE.md) and [the browser tab](BROWSER.md) for desktop tests. The signatures are ad hoc. A downloaded app may need approval in Privacy & Security.
