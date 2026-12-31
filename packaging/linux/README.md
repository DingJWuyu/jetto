# Jetto for Linux x86-64

[Window packages](../../.github/workflows/window-packages.yml) makes four unsigned test downloads of the Electron window. The artifact `jetto-linux-x64-electron` also contains `SHA256SUMS.txt` and `linux-x64.unsigned.json`. It stays on GitHub for seven days. See [TESTING.md](TESTING.md) for the desktop checks.

| File | Where Jetto goes | How it starts |
| --- | --- | --- |
| `Jetto-linux-x64.AppImage` | Wherever you keep the file | `AppRun` starts `usr/lib/jetto/jetto` and keeps the mount until its engine ends. The menu and sign-in entry name the AppImage itself. |
| `jetto_<version>_amd64.deb` | `/opt/jetto`, with `/usr/bin/jetto` as a link and an entry in the menu | Ubuntu and Debian install `chrome-sandbox` as root with mode 4755. Chromium can use it where the system restricts user namespaces. |
| `jetto-<version>-1.x86_64.rpm` | The same places and permissions as the `.deb` | Fedora installs the same programs. The package has no update list of its own. |
| `Jetto-linux-x64.tar.xz` | A folder `Jetto/` you can unpack anywhere | The menu and sign-in entry start `Jetto/jetto`. This shell script runs `Jetto/app/jetto` with the same arguments. The engine, speech program and Electron files sit beside that binary. |

On Ubuntu 24.04 the AppImage and archive ask once for permission to protect web pages and files. Choose **Allow**, confirm with the system and restart Jetto. With **Not now** you can still chat and view files. The browser tab and **Run scripts** stay off. You can change your mind in **Settings**, **Privacy**.

Permission belongs to the path. Replacing a copy there keeps permission. Moving it brings the question back. Jetto leaves the AppArmor rule in place. See [how to remove it](../../docs/PARTS.md#sandbox-permission-for-a-portable-linux-copy).

On every system the engine can stay up after the window quits. Removing a system package takes away the installed files and leaves the user's data and settings alone.

## Libraries for the AppImage and archive

Both portable copies use the system's GTK 3, NSS, NSPR, ALSA, GBM and CUPS libraries. On a small desktop some may be missing. The launcher uses `ldd` to list missing libraries in the terminal. It also shows the message with the first available program among `zenity`, `kdialog`, `notify-send` and `xmessage`.

On Debian 12, install the libraries and desktop tools with this command.

```sh
sudo apt install libgtk-3-0 libnss3 libnspr4 libasound2 libgbm1 libcups2 util-linux xdg-utils
```

On Fedora, use this command.

```sh
sudo dnf install gtk3 nss nspr alsa-lib mesa-libgbm cups-libs util-linux xdg-utils
```

Other distributions may use different package names. The AppImage also needs FUSE to mount itself. To run it without a mount, use `APPIMAGE_EXTRACT_AND_RUN=1 ./Jetto-linux-x64.AppImage`.

## How to build

The workflow pins the AppImage type 2 runtime to [20251108](https://github.com/AppImage/type2-runtime/releases/tag/20251108) and checks its SHA-256 before use. It builds the engine and speech program on Ubuntu 22.04 for glibc 2.35. The same binaries run on Debian 12 and newer systems. Use the Node and Rust versions in the repository, CMake and the tools and libraries listed in the Linux job.

From the repository root, with `runtime` the checked runtime and `version` the version in `Cargo.toml`, run these commands in a fresh build folder.

```sh
npm --prefix ui ci
npm --prefix apps/window ci
node apps/window/node_modules/electron/install.js
npm --prefix ui run build
cargo build --release --locked -j 4 -p engine
node packaging/speech.mjs build
npm --prefix apps/window run pack
node packaging/licences.mjs --check
python3 -I -B -S packaging/linux/package.py --electron target/window target/release/jetto-dictation target/Jetto
mkdir downloads
export SOURCE_DATE_EPOCH=$(git log -1 --format=%ct)
bash packaging/linux/bundle.sh --electron target/Jetto "$version" "$runtime" downloads
```

- [package.py](package.py) checks the x86-64 ELF programs, icon, required resources and licences. It takes the full tree from [build.ts](../../apps/window/build.ts), including locales and any spelling dictionaries. It rejects links, special files, empty files and names reserved for packaging. The staging desktop entry names this folder only. Each download gets its own launcher or entry.
- [licences.mjs](../licences.mjs) collects the interface notices and normal Linux dependencies of the engine and speech program. Electron's `LICENSE` and `LICENSES.chromium.html` travel with the binary. Jetto's `LICENSE.txt`, `THIRD_PARTY.md` and `third-party.txt` sit beside the launcher in the archive.
- [bundle.sh](bundle.sh) uses xz for the archive, Deb and RPM, and zstd with 256 KiB blocks for the AppImage. It sets file times from the commit. The workflow packs a second time from the same files, checks all four sums and limits each download to 160,000,000 bytes. The separate test build uses `pack -- --test` and `bundle.sh --electron --fast` for the window driver.
- The Deb asks for the shared libraries found by `dpkg-shlibdeps`. Both system packages require GTK 3, xdg-utils and util-linux, and the Deb also `libglib2.0-bin` for `gdbus`. The RPM leaves the private `libffmpeg.so` out of its system requirements. Both packages recommend Git, curl and a way to run `notify-send`. The Deb also recommends pkexec for an update.
- [manifest.mjs](manifest.mjs) checks the archive and writes the unsigned body of a Linux update list. It names the archive and hashes the compressed bytes. Release signing and the updater change in later milestones.

## Tests

```sh
node --test packaging/linux/test-manifest.mjs
python3 -I -B -S -m unittest discover -s packaging/linux -p 'test_*.py'
```

The archive tests use `tar` and `xz`. [test-start.sh](test-start.sh) installs the system package in a disposable container, starts it and both portable copies on Xvfb and checks removal. On the Ubuntu host, [test-installed.mjs](test-installed.mjs) checks the sandbox, disabled Node mode and closed debugging port. [test-sandbox.mjs](test-sandbox.mjs) checks portable copies with and without permission. [test-appimage.mjs](test-appimage.mjs) uses a real FUSE mount and a working pretend agent. The window flows check the answer in the chat and the XDG sign-in command.

## The Tauri build

[linux-build.yml](../../.github/workflows/linux-build.yml) still uses the same scripts without `--electron`. Its `package.py` takes the release folder, Linux Cargo metadata and a new destination. It includes the WebKitGTK window's Rust notices and the reviewed attribution files for crates that omit their workspace licences. Its portable folder is flat and the archive ends in `.tar.gz`. The [offline VM checks](NATIVE.md) are for that eight-file staging folder only.
