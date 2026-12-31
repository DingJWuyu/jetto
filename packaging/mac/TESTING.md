# Testing the Mac downloads on a real Mac

Jetto for Mac has an ad hoc signature and lacks Apple notarization. The workflow checks the installed packages with a pretend agent. The manual checks below also cover a browser download with quarantine, Gatekeeper and the desktop’s permission prompts. Record results in `docs/GAPS.md`.

## What the build makes

**Window packages** and **Release** both use [these packaging jobs](../../.github/workflows/window-packages.yml). GitHub keeps the Mac artifacts for seven days. The owner publishes separately.

| Artifact | Files |
| --- | --- |
| `jetto-macos-<commit>` | everything below for both Macs, with one `SHA256SUMS.txt` |
| `jetto-macos-arm64`, `jetto-macos-x64` | the files of one Mac, with `SHA256SUMS-<arch>.txt` |

- `Jetto-macos-arm64.tar.gz`, `Jetto-macos-x64.tar.gz`: the app, for `install.sh` and the updater.
- `Jetto-macos-arm64.dmg`, `Jetto-macos-x64.dmg`: the app and an Applications link, for browser downloads.
- `macos-arm64.unsigned.json`, `macos-x64.unsigned.json`: the update list body, the same keys as `windows-x64.txt` (`what` is `jetto macos-<arch>`, `file` is the `.tar.gz`). It is unsigned. The owner signs lists offline at [release time](../../docs/RELEASE.md).

The two builds run on separate Macs of their target architecture. Jetto needs macOS 13.3 or newer. `oldest.mjs` checks the system requirements of the programs with Xcode. Also test on the oldest supported system when available.

[sign.sh](sign.sh) signs nested binaries, frameworks and helper apps before the engine, speech program and app bundle. It verifies the result with `codesign --verify --deep --strict`. [package.sh](package.sh) verifies the unpacked archive and mounted image.

## Before you start

- A Mac with Apple Silicon. An Intel Mac too, if you have one, for the x64 files.
- Note the macOS version (`sw_vers`). Test on macOS 15 and on the newest macOS if you can.
- Quit any Jetto you already run. The steps below use a separate test folder for Jetto's data, so your own data stays untouched.
- Download the artifact `jetto-macos-<commit>` from the run page while signed in to GitHub. The browser marks it with the quarantine flag, as a user's download would be.

```sh
mkdir -p ~/jetto-test && cd ~/jetto-test
unzip ~/Downloads/jetto-macos-*.zip -d files      # GitHub wraps artifacts in a zip
cd files
shasum -a 256 --check SHA256SUMS.txt                # expect 4 lines ending in OK
```

Choose `arm64` or `x64` for this Mac (`uname -m` prints `arm64` or `x86_64`):

```sh
ARCH=arm64
```

## 1. The signature

```sh
mkdir -p ../unpacked && tar -xzf Jetto-macos-$ARCH.tar.gz -C ../unpacked
codesign --verify --deep --strict --verbose=2 ../unpacked/Jetto.app    # expect "valid on disk" and "satisfies its Designated Requirement"
codesign --display --verbose=4 ../unpacked/Jetto.app 2>&1 | grep -E '^(Signature|CodeDirectory|Identifier)'
codesign --display --verbose=4 ../unpacked/Jetto.app/Contents/MacOS/jetto-engine 2>&1 | grep -E '^(Signature|CodeDirectory|Identifier)'
codesign --display --verbose=4 ../unpacked/Jetto.app/Contents/MacOS/jetto-dictation 2>&1 | grep -E '^(Signature|CodeDirectory|Identifier)'
spctl -a -vv ../unpacked/Jetto.app                                       # expect "rejected"
```

Expect `Signature=adhoc` for all three, and `flags=0x2(adhoc)` without `runtime` or `linker-signed`. Write down the exact `spctl` output.

## 2. The DMG, as a browser user

1. In Finder, open `Jetto-macos-$ARCH.dmg` (it carries the quarantine flag from the zip). Check that the window shows Jetto and an Applications link. Drag Jetto to Applications.
2. Before opening it, check the copy in Terminal: `codesign --verify --deep --strict /Applications/Jetto.app`.
3. Double-click Jetto in Applications. Expect a refusal with **Done** and **Move to Trash**, not "is damaged and can't be opened". "Damaged" means the signature is broken: stop and report it. Take a screenshot.
4. **System Settings → Privacy & Security**, scroll to **Security**, click **Open Anyway** next to Jetto. Enter your password. Click **Open** in the last warning. Take a screenshot of each step without your user name in it.
5. Quit Jetto and open it again: it should open without a warning.
6. Eject the image. Remove the test copy afterwards: `rm -rf /Applications/Jetto.app`.

Right-click → Open no longer works on macOS 15 and later. Check that, and note it if it still does.

## 3. The install script

Use the downloaded files, so no release is needed. `JETTO_FROM` points the script at a folder; `JETTO_DIR` keeps the test away from your Applications folder.

Before the first release, point the install script at the local downloads with `JETTO_FROM`.

```sh
JETTO_FROM="$PWD/files" JETTO_DIR="$PWD/apps" sh /path/to/jetto/packaging/mac/install.sh
```

Expect, in this order: the SHA-256 is OK, the code signature is OK, "removed the quarantine flag from the installed app (N files)" (the files came from a browser download) or "no quarantine flag to remove", then the installed version, place and how to open it. Then:

```sh
xattr -lr apps/Jetto.app | grep quarantine           # expect nothing
xattr -p com.apple.quarantine files/Jetto-macos-$ARCH.tar.gz   # still there: only the app it installed was changed
codesign --verify --deep --strict apps/Jetto.app
open apps/Jetto.app                                   # expect no Gatekeeper dialog
```

More cases, each from `~/jetto-test`:

| Case | How | Expect |
| --- | --- | --- |
| Run it twice | the same command again | "replaced Jetto 0.x.y", no `.Jetto.app.new-*` or `.old-*` left in `apps` |
| Jetto is running | open `apps/Jetto.app`, run the command again | "Jetto is running. Quit it first", the app untouched |
| Broken download | `cp -R files broken && printf x >> broken/Jetto-macos-$ARCH.tar.gz`, then `JETTO_FROM="$PWD/broken"` | "SHA-256 mismatch", nothing installed |
| Not Jetto in the way | `mkdir -p other/Jetto.app`, then `JETTO_DIR="$PWD/other"` | "is not Jetto", nothing changed |
| Default folder, admin user | without `JETTO_DIR` | installs into `/Applications`, no password asked |
| Default folder, standard user | without `JETTO_DIR`, as a user who cannot write `/Applications` | installs into `~/Applications` |
| Read it first | `less packaging/mac/install.sh` | no `sudo`, no settings changed |

On Apple Silicon also run it from a Rosetta shell (`arch -x86_64 /bin/sh …`): it should still pick `arm64`.

After a Mac release exists, test the download form once: `curl -fsSL <script address> | sh` with no settings. curl adds no quarantine flag, so expect "no quarantine flag to remove" and no Gatekeeper dialog.

## 4. Jetto itself

Open the installed app with a test data folder so your own Jetto data stays apart:

```sh
mkdir -p ~/jetto-test/data
JETTO_DATA=~/jetto-test/data apps/Jetto.app/Contents/MacOS/jetto --fake
```

`JETTO_DATA` needs macOS 14 or later. Check that the window opens and a task with the pretend agent runs. Check `ps -o pid,command -ax | grep jetto-engine`: the engine runs from inside the app. Quit with Command-Q.

## Report

For each Mac (chip, macOS version): which steps passed, the exact `spctl` and dialog texts, the screenshots, and anything that differs from this page. Put the results in `docs/GAPS.md`.

## Not covered here

- Hosting `install.sh` at a public address and adding the Mac files to a release.
- A universal app. The two builds are separate.
