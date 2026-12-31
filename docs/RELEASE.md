# Releasing Jetto

[Release day](#release-day) is the whole list, in order. The rest of this page explains its parts. Building and signing locally do not publish anything. Keep the tags, files and links of every version that is out.

## Before the first release

Jetto has no published release, update key or configured release address yet. `RELEASES` and `KEYS` in `apps/window/src/source.ts` and `REPO` in `ui/src/repo.ts` are empty. So no copy looks for a new version, and the app shows no link to GitHub for help or feedback. A build works without any of this. To give builds to others and let them update themselves:

1. Make the key with `node packaging/release.mjs key <file>`, outside this folder. Keep it offline, with a backup.
2. `node packaging/release.mjs trust <public half>` puts the public half in `KEYS`.
3. Set `RELEASES` to `https://github.com/<owner>/<repository>/releases/latest/download/`, `REPO` in `ui/src/repo.ts` to `<owner>/<repository>`, and `REPO` in `packaging/mac/install.sh` to the same.
4. In the commands below, replace `OWNER/jetto` with it.
5. For the very first release add `--first-release` after the folder in `owner.mjs ready` and in the steps `upload` and `draft` of `check-release.mjs`. The check asks GitHub which version is out, and before the first one GitHub answers 404. A mistyped address gives the same answer, so look at `RELEASES` once more before.

**Window packages** tests the Electron updater before the first release. On Ubuntu and on each Mac it builds this checkout twice with a temporary key and raises the number for the second build. The engine and window must both report the new number. These test downloads and keys stay on the runner. **Real window** still needs a version that is already out.

The rest of this page comes from the project this one started from. It describes a change from a first update key to a second one, in 0.2.0 and 0.2.1. With one key, leave out what is said about the OLD key and about `--key`. None of it has been done for Jetto yet.

## Release day

The signing tools now expect the Electron packages. The Windows and Linux builds must each include `programs/app.asar` and its entry in `SHA256SUMS.txt`. The checker looks for the verification key there. On a Mac it reads `Jetto.app/Contents/Resources/app.asar` and `Jetto.app/Contents/Info.plist` from the archive with the system's `tar`. The three release workflows below still build Tauri during the move. Only the tests with made-up builds exercise these steps for Electron so far.

For 0.2.1, the next version and the first one with [the new key](#change-the-update-key). Later versions skip step 1, and `trust` in step 2. **Coordinator** is whoever runs the commands, in Git Bash on the owner's computer. **Owner** is the only one who has the keys and their passwords. `node packaging/test-release-day.mjs` runs the commands below, with keys, builds and a GitHub that are made up.

### 0.2.0 keeps the first key

Its release day is the one below with `V=0.2.0`, except for this. `check-release.mjs` allows it for 0.2.0 only.

- Skip step 1, and `trust` in step 2. `which` must print exactly **`0.2.0 key`**.
- Step 7: `SIGN.cmd` asks for one key. Good is: **`SIGNED. Jetto 0.2.0 is signed for 6 of 6 systems, with your key.`**
- Step 8: `signed` has **12** files, 6 files with one list each. `upload` has **18**.
- Every copy reads `<platform>.txt`, also a new one. So the two lists for a Mac always go along, and `--no-old-mac-lists` is refused.
- If it is wrong after step 10, `v0.1.2` goes back to Latest.

### Before the build

**1. Owner: make the new key.** Double-click `packaging/NEW-KEY.cmd`, and give the coordinator the long line that it copies. That is the public half.

**2. Coordinator: put it in, with the new version.** In a clean checkout of what will be released. `PUBLIC` is the line of the owner.

```bash
# day 2
node packaging/release.mjs trust "$PUBLIC"
grep -c "$PUBLIC" apps/window/src/source.ts      # 1
git commit -am "Trust the new update key"
```

The version goes up in a commit of its own, the last one before the build: in `Cargo.toml` (`[workspace.package]`) and in `Cargo.lock` (every package of Jetto). It stands nowhere else: the interface, the installer, the `.deb`, the `.rpm` and the Mac app read it from there. Then:

```bash
# day 2b
node packaging/release.mjs which                         # 0.2.1 OLD key, NEW key
```

It must print exactly **`0.2.1 OLD key, NEW key`**. `0.2.1 key` means that `trust` was forgotten, and another number that the version is wrong. Do not build then.

**3. Coordinator: test exactly that commit.** Push it. **Checks**, **Window packages** and **Real window** have to pass on it, on every system. A job that never got a machine counts as not passed. If anything changes afterwards, start again here.

### Build and sign

**4. Coordinator: build.** Start the three builds on `main`, on that same commit. Fill these in once, for all commands below. `CODE` is a new checkout of the commit, in which nothing is changed.

```bash
# day 4
V=0.2.1; R=OWNER/jetto; COMMIT=$(git rev-parse HEAD)
W="$HOME/jetto-$V"; CODE="$W-code"
for flow in release mac-build linux-build; do gh workflow run $flow.yml --repo $R --ref main; done
git worktree add --detach "$CODE" $COMMIT
```

**5. Coordinator: download.** When all three are green, with the numbers of the runs. Each download gets the name that GitHub gives it, because the check reads the commit from that name.

```bash
# day 5
WIN=jetto-$V-windows-x64-unsigned; MAC=jetto-macos-$COMMIT; LINUX=jetto-linux-x64-$COMMIT; B="$W/builds"
gh run download $WINDOWS_RUN --repo $R --name $WIN --dir "$B/$WIN"
gh run download $MAC_RUN --repo $R --name $MAC --dir "$B/$MAC"
gh run download $LINUX_RUN --repo $R --name $LINUX --dir "$B/$LINUX"
gh attestation verify "$B/$WIN/Jetto-$V-setup.exe" --repo $R --signer-workflow $R/.github/workflows/release.yml --source-ref refs/heads/main --source-digest $COMMIT --deny-self-hosted-runners
```

**6. Coordinator: make it ready to sign.** First write `news.txt` in the release folder: 1 to 12 lines of at most 200 letters.

```bash
# day 6
mkdir "$W/sign-in"
cp "$B/$WIN/Jetto-$V-setup.exe" "$B/$MAC/"*.tar.gz "$B/$LINUX/"*.tar.xz "$B/$LINUX/"*.AppImage "$W/sign-in"
cp "$B/$LINUX/jetto_${V}_amd64.deb" "$W/sign-in/Jetto-linux-x64.deb"
node "$CODE/packaging/owner.mjs" ready "$W"
```

The folder `sign-in` has **6** files. `ready` checks all of it (see [the check](#the-check-of-a-release)), and only then makes `SIGN.cmd`.

**7. Owner: try it, then sign.** Try the installer from `sign-in`. Then double-click `SIGN.cmd` and choose the old key, its password, the new key and its password. Good is: **`SIGNED. Jetto 0.2.1 is signed for 6 of 6 systems, with both keys.`** Then say: “signed, publish it”.

### Publish

**8. Coordinator: gather what goes to GitHub.** The folder `signed` has **18** files: 6 files with 2 lists each. The others are **6**: two `.dmg`, the `.deb` under its own name, the `.rpm`, `install.sh` and `SHA256SUMS.txt`. Together **24**.

```bash
# day 8
mkdir "$W/upload"
cp "$W/signed/"* "$B/$MAC/"*.dmg "$B/$LINUX/"*.deb "$B/$LINUX/"*.rpm "$CODE/packaging/mac/install.sh" "$W/upload"
(cd "$W/upload" && sha256sum *.exe *.gz *.xz *.AppImage *.deb *.rpm *.dmg install.sh | sed 's/ \*/  /' > SHA256SUMS.txt)
node "$CODE/packaging/check-release.mjs" upload "$W"
ls "$W/upload" | wc -l                                   # 24
```

**9. Coordinator: make a draft.** Nobody sees it yet. `release-notes.md` is the text, with the commit. The draft is downloaded again, to see that it came in whole.

```bash
# day 9
gh release create v$V "$W/upload/"* --repo $R --target $COMMIT --title "Jetto $V" --notes-file "$W/release-notes.md" --draft
gh release download v$V --repo $R --dir "$W/draft"
node "$CODE/packaging/check-release.mjs" draft "$W"
```

**10. Coordinator: publish it.** Only after the owner said so. From now on every copy of Jetto can find it.

```bash
# day 10
gh release edit v$V --repo $R --draft=false --prerelease=false --latest
test "$(gh api repos/$R/commits/v$V --jq .sha)" = $COMMIT
node "$CODE/packaging/check-release.mjs" published "$W"
```

The last command downloads every file from Latest as a visitor. If it says NOT READY, wait a minute, because GitHub can be a little behind, and try once more. Still not ready: take the release off Latest at once and look then.

```bash
# only if it is wrong
gh release edit v$V --repo $R --prerelease --latest=false
gh release edit v0.2.0 --repo $R --latest
```

**11. Coordinator: see it work.** Let a separate copy of the version before it, never the owner's own, find the update with **Settings → General → Check now**. Only then change the version in the links of `README.md`, `docs/guide/start.md`, `docs/guide/faq.md` and the website.

### The check of a release

`node packaging/check-release.mjs <step> <folder>` changes nothing. It prints `READY`, or `NOT READY` with every reason. Each step does all steps before it again.

| Step | When | What it looks at |
| --- | --- | --- |
| `sign-in` | By itself in `owner.mjs ready`, and again when `SIGN.cmd` starts | The checkout: nothing changed in it, `trust` was done, `Cargo.toml` and `Cargo.lock` agree. The three builds: of this commit and version, whole, once each, and with only the new key inside (0.2.0: the first key). The 6 files that are signed: the same as in the builds. `news.txt`. The version is newer than what is out |
| `signed` | By itself at the end of `SIGN.cmd` | Both lists of all 6 systems (0.2.0: the one list), each with the right key, file, size, sum, version and news |
| `upload` | Step 8 | All 24 files (0.2.0: 18), and `SHA256SUMS.txt` |
| `draft` | Step 9 | The same files, back from GitHub |
| `published` | Step 10 | What Latest gives to somebody who isn't signed in |

- Files that are packed (the installer, the AppImage, the `.deb`, the `.rpm` and the `.dmg`) are not opened. They count as one build with the program or archive beside them, through the `SHA256SUMS.txt` of that build.
- The commit of a Mac or Linux build is only in the name of its download. Don't rename it.
- `node packaging/test-check-release.mjs` has a test for every way a release can be wrong.

## Before building

- **Window packages** passed on the exact commit of the release, including Windows, both Macs and Ubuntu. The updater in the installed copy does the work, so test it with a higher version before shipping it. A job that never got a machine still needs a run.
- Once there is a published version, check the upgrade from that release separately and run **Real window**. The two builds of one checkout cover only the updater about to ship.

1. Confirm the repository is the one you mean. Review public files, third-party rights and private vulnerability reporting.
2. Check that `KEYS` beside it has the public verification key. Keep the matching private signing key offline with a separate backup. Keep the password separate from the key and both out of chats, Git, build logs and GitHub.
3. Check that `RELEASES` in `apps/window/src/source.ts` points to the repository’s HTTPS address followed by `/releases/latest/download/`. Check `REPO` in `ui/src/repo.ts` too. Installed copies contact GitHub for updates by default.
4. Decide on Windows publisher signing. It is separate from signing updates. Windows may warn that the publisher is unknown on an unsigned download.

## Manual desktop checks

Use **Actions → Mac desktop verification** or **Linux desktop verification** on the default branch. Each is a separate manual run on a hosted machine with read-only repository access. Neither publishes a download. The Mac launch checks require the optional hidden test setting. The Linux workflow checks the package without launching it. Follow the [Linux desktop checklist](../packaging/linux/NATIVE.md) for X11 and Wayland.

## Build and test

Start with the [Windows prerequisites](../README.md#build-on-windows), NSIS 3.13, the .NET Framework 4 C# compiler for installer tests and Python with psutil for the update tests. Set `MAKENSIS` to the full path of makensis.exe if needed.

1. Check that the workspace version in `Cargo.toml` and the workspace packages in `Cargo.lock` agree. Each release has a higher version of three numbers.
2. Check that the release commit passed the GitHub checks. From a clean checkout run `node packaging/build.mjs`. For a publisher-signed release, supply the approved timestamped Windows signing command with `--sign` at build time. The builder signs the programs, uninstaller and installer in order.
3. Confirm Windows shows the right version for the installer. In an isolated Windows test environment run the following checks, stopping on failure.

```powershell
node packaging/test-window-isolation.mjs
node packaging/test-release-path.mjs
node packaging/test.mjs
node packaging/test-update.mjs target/packaging/app
```

The update test repackages this build as two simulated versions. It uses a temporary key, a local server and a pretend agent. It cannot verify migration from the actual first beta.

### Try the Electron setup on Windows

The release command above still builds Tauri with a 40 MB limit. For the Electron trial, run `node packaging/build.mjs --electron` from a clean checkout. It installs the window's build tools from `apps/window/package-lock.json`. Both builds write the same setup name. With `--electron --with <folder>`, supply the entire unpacked window including the engine and `jetto-dictation.exe`. The limit is 160,000,000 bytes. The installed `jetto-files.txt` starts with `Jetto files 1` and lists every file, including itself.

Run `node packaging/test.mjs --electron` for the tests with stand-ins. They interrupt a first install and an upgrade from Tauri twice, both with the same setup and with one translation left out. They compare the result with a fresh install, file for file.

**Window packages** (`.github/workflows/window-packages.yml`) runs those tests for both layouts on Windows. It also installs and removes the real Electron package on a disposable account, checks speech and the normal window, then runs the open flows in an installed test build. The normal unsigned setup is kept for seven days. Its byte count is in the job summary. Use the release workflow below for publishing.

In the same workflow, `pack-for-test.sh` makes two test installers with a temporary key and different versions. `test-update.mjs windows <first downloads> <next downloads> --electron` drives the installed window. The recovery job uses only the two installers and keeps them for one day. They carry the test driver, use a temporary data folder and can write the RunOnce entry. Use these only on a disposable Windows runner. The signing key stays with the build job.

### Try the Electron downloads on Mac

**Window packages** also builds [the Electron app](../packaging/mac/README.md) on Apple silicon and Intel. Each Mac signs the app ad hoc and tests the installed copies from its image and archive. The jobs record both sizes in bytes, with a limit of 160,000,000 each. A successful job keeps the normal downloads and checksums for seven days. The release workflow still builds the Tauri app.

## Build the release on GitHub

The release installer can be built by **Actions → Windows release build** (`.github/workflows/release.yml`) instead of on a personal computer. It runs only when started by hand. A pushed `v1.2.3` tag starts it too, but only after the owner sets the repository variable `JETTO_BUILD_ON_TAG` to `true`; until then tag runs are skipped. The workflow:

- uses Rust from `rust-toolchain.toml`, Node.js from `.node-version`, `npm ci` from `ui/package-lock.json`, `cargo --locked`, NSIS 3.13 from a hash-checked zip and actions pinned by commit ID;
- uses no cache, no secrets and read-only repository access. Only the provenance job can write an attestation;
- runs `node packaging/build.mjs`, the same command as on a personal computer, then the installer tests from the Checks workflow;
- keeps the installer, the three programs, `SHA256SUMS.txt` and `build-info.txt` (the tool versions) as a workflow artifact for 30 days. It makes no GitHub release and uploads no release files;
- attests the tested installer and the three programs with GitHub build provenance, but only for a run from `main` or a tag. A run started by hand on another branch builds the same artifact without an attestation, so its installer fails the check below;
- has a switched-off placeholder job for publisher signing. See [Publisher signing later](#publisher-signing-later).

Tick **Build a second time in another folder** to build twice and fail when any file differs. See [Compare two builds](#compare-two-builds).

What the workflow does, next to the steps on a personal computer:

| On a personal computer | In release.yml |
| --- | --- |
| Clean checkout of the release commit | `actions/checkout` of the commit that started the run, without saved credentials |
| The version in `Cargo.toml` | Read the same way. A tag run stops when the tag is not `v` plus that version |
| Node.js 24, Rust 1.97 | Exactly `.node-version` and `rust-toolchain.toml`. Rustup on a personal computer also follows `rust-toolchain.toml` |
| NSIS from `MAKENSIS` or Tauri's copy | NSIS 3.13, the zip with a fixed SHA-256, set in `MAKENSIS` |
| `node packaging/build.mjs` | The same. On GitHub `CI` is set, so it always runs `npm ci` |
| – `npm --prefix ui ci`, then `run build` | same |
| – `cargo build --release --locked -j 4 -p engine -p jetto` with static C runtime, path remapping and `/Brepro` | same |
| – the same for the program for speech, `-p dictation --features dictation/speech`, with CMake | same. CMake of the runner; its version is in `build-info.txt` |
| – the program for speech has to start and answer, without a model or microphone | same |
| – checks: no Visual C++ files needed, no local path inside, licence texts, `makensis`, at most 40 MB | same |
| SHA-256 printed by `build.mjs` | `SHA256SUMS.txt` and the job summary, written before the tests |
| `test.mjs` in an isolated Windows environment | `test.mjs --real` and `test.mjs` on the runner, then a check that the files didn't change |
| – | `build-info.txt` with the tool versions, and build provenance |
| `release.mjs sign` with the offline key | Not on GitHub. See below |

### Check the artifact and sign the update list

The update key and its signing stay on the owner's trusted computer.

1. Open the finished run. Check its full commit ID and that every job passed. Copy the setup SHA-256 from the summary.
2. Download the artifact into an empty folder, from the run page or with `gh run download <run id> --repo OWNER/jetto --name jetto-<version>-windows-x64-unsigned --dir <empty folder>`.
3. In that folder, replace COMMIT with the 40-character commit ID and REF with `refs/tags/v<version>` (or `refs/heads/main` for a run on main):

```powershell
gh attestation verify .\Jetto-<version>-setup.exe --repo OWNER/jetto --signer-workflow OWNER/jetto/.github/workflows/release.yml --source-ref REF --source-digest COMMIT --deny-self-hosted-runners
if ($LASTEXITCODE) { throw "Installer verification failed" }
Get-FileHash .\Jetto-<version>-setup.exe -Algorithm SHA256
Get-Content .\SHA256SUMS.txt
```

   The hash must equal the one in the run summary. `SHA256SUMS.txt` came in the same download, so the summary and the attestation are what count.
4. From a checkout of the same commit, sign the update list for exactly this file, as in [Sign the update locally](#sign-the-update-locally):

```powershell
node packaging/release.mjs sign <folder>\Jetto-<version>-setup.exe "E:\jetto-update.pem" news.txt --out target/packaging/release-<version>
```

   Check that the installer in `release-<version>` has the same SHA-256. Then continue with [After publication approval](#after-publication-approval). Once the installer is publisher-signed, the update list is signed for the signed installer, so this step always comes last.

### Compare two builds

`build.mjs` makes the bytes repeatable where it can. The linker writes no build time (`/Brepro`). Paths of the source, the build folder and the home folder are replaced. With `SOURCE_DATE_EPOCH` set, every file in the installer gets that time; the workflow uses the commit time.

To compare a build on your computer with a GitHub build of the same commit, in a clean checkout:

```powershell
$env:CI = '1'                                    # build.mjs then runs npm ci
$env:SOURCE_DATE_EPOCH = git log -1 --format=%ct
$env:MAKENSIS = '<folder>\makensis.exe'          # NSIS 3.13 from the same zip as the workflow
node packaging/build-info.mjs > build-info.local.txt
node packaging/build.mjs
Get-FileHash target\packaging\Jetto-<version>-setup.exe, target\packaging\app\jetto.exe, target\packaging\app\jetto-engine.exe, target\packaging\app\jetto-dictation.exe
```

Compare the hashes with `SHA256SUMS.txt` and the tool list with `build-info.txt` from the artifact. What can still differ:

- **Visual C++ tools and Windows SDK.** The runner image has its own versions, and they change over time. Parts written in C and the static C runtime then differ, so the programs and the installer differ. `jetto-dictation.exe` is nearly all C++, so it differs first. `build-info.txt` shows both versions. On 20 December 2026 a developer computer had tools 14.44.35207 and SDK 10.0.26100.0.
- **NSIS.** Tauri's copy on a personal computer can be older (3.11 on 20 December 2026). Use 3.13 for a comparison.
- **Folders.** The folder names are in the compiler flags. Cargo may let those flags change internal names, which changes bytes even after remapping. The second build of the workflow uses another folder and shows whether that happens.
- **Packages.** Without `CI` or a fresh `npm ci`, an older `ui/node_modules` can be used.
- **Publisher signing.** A signature includes a time, so signed files differ between builds. Compare the unsigned files.

If the programs match and only the installer differs, look at NSIS and file times. If a program differs, compare the tool lists first. A GitHub run with the second build has not happened yet, so it is unknown whether two GitHub builds match today.

### Publisher signing later

The `sign` job in `release.yml` is a switched-off placeholder for [SignPath Foundation](https://signpath.org). Before switching it on: an environment `release` with the owner as required reviewer, only for `v*` tags, holding the SignPath token; `setup.nsi` and `build.mjs` split into two rounds (programs and uninstaller first, then the installer around the signed files); the SignPath action pinned by commit ID; and provenance for the signed files. SignPath also asks for a public code signing policy, which Jetto doesn’t have. The update key stays off GitHub.

## Build a verifiable installer on GitHub

The Checks workflow can also keep a tested installer for three days. For an installer with [GitHub build provenance](https://docs.github.com/en/actions/how-tos/secure-your-work/use-artifact-attestations/use-artifact-attestations), use **Actions → Checks → Run workflow** on the reviewed main commit in OWNER/jetto. This makes a downloadable test artifact visible on GitHub. It does not create a release. The artifact expires after three days. Ordinary push and pull request runs skip this step.

Check that the run used the intended full commit ID and that all jobs passed. The Windows job records the installer hash before testing. A separate job verifies the download against that hash and attests it without running the installer. An attestation records where and how a file was built. It does not guarantee safe code or provide Windows publisher signing.

Download the windows-x64 artifact from that run and extract it in a clean folder. From that folder, use a current GitHub CLI. Replace COMMIT with the reviewed 40-character ID.

```powershell
gh attestation verify .\Jetto-<version>-setup.exe --repo OWNER/jetto --signer-workflow OWNER/jetto/.github/workflows/checks.yml --source-ref refs/heads/main --source-digest COMMIT --deny-self-hosted-runners
if ($LASTEXITCODE) { throw "Installer verification failed" }
Get-FileHash .\Jetto-<version>-setup.exe -Algorithm SHA256
```

Compare the result with the verification job summary. Use this same file for the upgrade checks and local update signature below, substituting its location in the command. Do not replace it with a local rebuild. Changing the installer, including adding a publisher signature later, changes the hash and requires a separate build and verification process. Keep the private update key offline.

## Check the upgrade from 0.1.0

The candidate uses **data format 2** for scheduled messages and pending cancellations. The first beta uses format 1 and refuses to open a folder marked format 2. The window and engine also need matching protocol versions. Keep them together.

1. In a disposable Windows environment, use the actual v0.1.0 installer and sample data. Create a chat, a draft and a task with changes. Quit Jetto completely and back up the entire test data folder. Keep the backup private and separate from the installation.
2. Upgrade with the exact candidate installer. Check that `Jetto-backup-<date>` appears next to the data folder and that `engine.log` says what was backed up. Verify the chat, draft, changes and update preference. Check the draft’s destination. Use the pretend agent for automated tests. Separately, a human tester can schedule a text-only task with a real account, restart and confirm the message waits for review. See [what changed](guide/what-changed.md) for limitations.
3. Separately test a clean installation, first start, project setup, a task, restart and removal. Record any unverified steps before deciding whether to proceed.

## Sign the update locally

Write `news.txt` with 1 to 12 short lines, each at most 200 characters. Mention the backup and downgrade limitation. The key holder runs this on the trusted signing computer using the existing offline key, replacing the example path. Choose an empty output folder. Enter the password at the prompt.

```powershell
node packaging/release.mjs sign target/packaging/Jetto-<version>-setup.exe "E:\jetto-update.pem" news.txt --out target/packaging/release-<version>
```

Check the signature verification succeeded, the reported version is <version> and the output installer matches the tested file byte for byte. **Stop here until publication is explicitly approved.**

## Sign every platform at once

macOS and Linux copies update themselves with the same trust model as Windows: one signed list per platform (two while [the key changes](#change-the-update-key)), signed offline with the **same** update key, checked by the app before anything is downloaded, and a SHA-256 checked before anything is installed. The key never goes to GitHub or CI. Only the public half is in `apps/window/src/source.ts`.

| List | `what` in the list | File it names | Who reads it |
| --- | --- | --- | --- |
| `windows-x64.txt` | `jetto windows-x64` | `Jetto-<version>-setup.exe` | Windows |
| `macos-arm64.txt` | `jetto macos-arm64` | `Jetto-macos-arm64.tar.gz` | Mac, Apple Silicon |
| `macos-x64.txt` | `jetto macos-x64` | `Jetto-macos-x64.tar.gz` | Mac, Intel |
| `linux-x64.txt` | `jetto linux-x64` | `Jetto-linux-x64.tar.xz` | Linux folder from the .tar.xz |
| `linux-x64-appimage.txt` | `jetto linux-x64-appimage` | `Jetto-linux-x64.AppImage` | Linux AppImage |
| `linux-x64-deb.txt` | `jetto linux-x64-deb` | `Jetto-linux-x64.deb` | Linux .deb |

Each list has the same form as `windows-x64.txt`: the signature in hex on the first line, then the signed JSON. The `what` field ties a list to its platform, so a list signed for one platform is refused by every other. One list per platform was chosen over one combined list because the Windows list and the app's reader stay exactly as they are.

Steps on the trusted signing computer, in a checkout of the release commit:

1. Put the release files in one empty folder, with exactly the names in the table above. The Linux build calls the .deb `jetto_<version>_amd64.deb`: copy it as `Jetto-linux-x64.deb`. The `.rpm` has no list and isn't signed here: attach it to the release beside the others. Leave out a platform that isn't part of this release; the tool names what it didn't find, and then [the check](#the-check-of-a-release) stops. Check each file first: the Windows installer as in [Check the artifact and sign the update list](#check-the-artifact-and-sign-the-update-list), and the Mac and Linux files against the SHA-256 in their build run's summary or `SHA256SUMS.txt`.
2. Optional for Mac: also put `macos-arm64.unsigned.json` and `macos-x64.unsigned.json` from the Mac build in that folder. The tool then refuses to sign when its own bytes differ from them, for example because `news.txt` differs.
3. Sign, and enter the key's password at the prompt:

```powershell
node packaging/release.mjs sign-all <folder> "E:\jetto-update.pem" news.txt --out target/packaging/release-<version>
```

4. Check that it printed the right version and every platform you expected. The output folder holds each file unchanged and its lists. Then gather and check the rest as in [Release day](#publish).

The version comes from `Cargo.toml` of the checkout; the Windows installer must say the same version. `node packaging/test-release-all.mjs` checks the tool with a key made in the test.

Each Mac offered an update through the first key must be able to start the app on macOS 13.3. The checker reads `LSMinimumSystemVersion` in the app bundle. Jetto has no earlier releases to support on macOS 11 or 12.

The other way: after step 8, delete exactly `macos-arm64.txt` and `macos-x64.txt` from `upload` (22 files are left, `.2.txt` stays), and give `check-release.mjs` `--no-old-mac-lists` after the folder for `upload`, `draft` and `published`. No Mac with 0.2.0 or older then hears of the new version, so this can't be done for 0.2.0 itself.

What each system does with a list:

- **macOS**: downloads the `.tar.gz`, checks the sum, unpacks it next to the installed `Jetto.app`, checks the bundle identifier, from 0.2.0 on also whether this macOS is new enough (`LSMinimumSystemVersion`; if not, nothing changes and Jetto says why) and the ad-hoc code signature (`codesign --verify --deep --strict`), and removes the quarantine flag from this copy only, as `install.sh` does. After Jetto quits, a helper swaps the two bundles in one step and opens Jetto again. A copy on a read-only disk or in App Translocation only says that a new version is out.
- **Linux AppImage**: copies the new AppImage next to the old one, checks the copy's sum, gives it the old file's mode (so it stays executable) and renames it over the old one after Jetto quits.
- **Linux .tar.xz folder** updates replace the whole `Jetto` folder. Jetto checks that the installed copy and its replacement contain the launcher `jetto`, `app/jetto`, `app/jetto-engine`, `app/resources/app.asar`, `LICENSE.txt` and `third-party.txt` as regular files. An extra name at the top of the installed folder stops the update, except for a regular `.directory` file. Jetto keeps that file with Dolphin’s folder settings. Keep your own files outside `app/`, whose contents are replaced. During an update, the launcher waits up to two minutes for `update/working.lock` before starting `app/jetto`.
- **Linux .deb** (dpkg lists the running program as a file of the package `jetto`): downloads `Jetto-linux-x64.deb` and checks it like every other download: the list's signature first, then the size and SHA-256. Nothing installs by itself. After the user clicks **Restart now**, Jetto closes and a helper runs `pkexec /opt/jetto/jetto --install-deb`. The desktop's own password window asks first. That part, as root, checks the signed list and the file itself and gives apt-get its own copy (see below). Then Jetto opens again, new or old. A dismissed password window or a failed install leaves the old version, and Jetto says so at its next start. The same goes when pkexec can't ask, because this session has no password window: Settings then has a button to the release. Without `/usr/bin/pkexec` or `/usr/bin/apt-get`, or when somebody other than root can change `/opt/jetto/jetto`, Settings only says that the new version is out, with a button to the release, as before.
- **Another copy under `/usr` or `/opt`**, or one this user can't write: Settings says that the new version is out, with a button to the release. Download the new version and install it.
- Electron uses the system proxy in a separate session without cookies or a disk cache. The download and every redirect use HTTPS. Only a test build can start a request over HTTP to a server on this computer.
- If the swap fails, the old copy goes back and opens again, and Jetto says that the new version couldn't be installed.

### The .deb update: what it trusts

Jetto asks for permission only when the user requests a restart. The desktop controls the password dialog. Without `pkexec`, `apt-get` or a trusted installation, Settings links to the release for a manual install.

The helper starts `pkexec /opt/jetto/jetto --install-deb --no-sandbox`. Electron requires the last switch to run as root. This entry point runs synchronously and exits before opening a page, a profile or a display. The window and the helper use their usual sandbox. The installed program must belong to the Debian package. Only root may write the program, `/opt/jetto/resources/app.asar` or any of their parent directories. Both the window and the privileged entry point check these paths. The system tools come from `/usr/bin` or `/bin`.

The download is in a folder the user can change. The helper gives root an open descriptor on standard input, with a four-byte length, the signed list and the package bytes. Root accepts up to 64 KiB of list, verifies it for `jetto linux-x64-deb` with the public key in the installed `app.asar`, and requires a higher version. The test address and key in `JETTO_UPDATES` have no say here. Root writes only the signed number of bytes to a new `jetto.deb` inside a private `/var/cache/jetto-update.<random>` directory. A short read or a different SHA-256 ends the attempt before apt runs.

Root runs `apt-get install --yes --no-remove` with the absolute name of that checked file, from `/`, with a fixed system path, C locale and noninteractive frontend. apt can install dependencies from the system sources and must refuse to remove other packages. The private directory is removed when the attempt ends. If permission is denied, the old version reopens and explains the refusal. **Window packages** tests both decisions with polkit rules on a disposable Ubuntu runner.

## After publication approval

Draft a **regular release** at the tested commit with tag `v<version>`. Include the upgrade warning in the release notes. Attach every file from `target/packaging/release-<version>` unchanged.

- `Jetto-<version>-setup.exe` is the Windows installer.
- `windows-x64.txt` contains the signed version, filename, size, SHA-256 and release notes. After [a change of the key](#change-the-update-key) there is also `windows-x64.2.txt`, and so on for every platform.
- With [Sign every platform at once](#sign-every-platform-at-once): the Mac and Linux files and their lists too. A list may only be attached together with the file it names.

Leave **Set as a pre-release** unchecked and choose **Set as the latest release**. [GitHub excludes drafts and pre-releases from Latest](https://docs.github.com/en/rest/releases/releases). There is one public update channel. Everyone following it can receive this beta. Keep internal test builds off that channel.

For a GitHub-attested build, tag the exact verified commit, include the commit ID and SHA-256 in the release notes and repeat the attestation check on the downloaded release asset.

After publishing, check [both Latest downloads](https://docs.github.com/en/repositories/releasing-projects-on-github/linking-to-releases) while signed out. Compare their hashes with the signed files. In an isolated installation of v0.1.0, use **Settings → General → Check now**. Verify the offered update, restart and confirm saved work survives. Check that <version> reports no further update. Only then switch the README and guide downloads to the verified release.

### Check the built-in address and key

The tests give Jetto another address and key, because the built-in address is the release itself. So this can only be checked on the published release. Do it right after publishing. For each line: install the **new** version fresh from the release page, start it and choose **Settings → General → Check now**. Good is **No newer version was found at the last check.** Jetto only says that after it found its list at the built-in address and the built-in key opened it. A copy that was just updated says "Updated since your last start" and proves nothing here. The names are those of a version with the new key; 0.2.0 reads them without `.2`.

- **Windows**: the `-setup.exe`. Reads `windows-x64.2.txt`.
- **Mac, Apple Silicon**: the `macos-arm64` download. Reads `macos-arm64.2.txt`.
- **Mac, Intel**: the `macos-x64` download. Reads `macos-x64.2.txt`.
- **Linux folder**: the `.tar.xz`, unpacked in your home folder. Reads `linux-x64.2.txt`.
- **Linux AppImage**: the `.AppImage`, made executable. Reads `linux-x64-appimage.2.txt`.
- **Linux .deb**: the `.deb`, installed with `sudo apt install ./<file>`. Reads `linux-x64-deb.2.txt`.

"Jetto couldn’t check for updates right now" means that the list is missing at that address or has another name: attach it. "What came in wasn’t signed by the makers of Jetto" means that the list or the program has another key. Then withdraw the release at once: a copy with a wrong key can never update itself.

## If something goes wrong

Withdraw a faulty release and verify what Latest serves. This does not undo installed updates. Provide a corrected build with a higher version for upgraded users. Keep the upgraded folder intact and reinstall a compatible version. Do not remove or lower `format.json` to force the first beta to open newer data. If a rollback test needs format 1, use a separate copy of the pre-upgrade backup, or follow [Go back to 0.1.0](guide/what-changed.md#go-back-to-010) with the automatic backup. Either lacks work created after the backup.

### Change the update key

**The new key comes in the next version after 0.2.0, and that version is signed with the old key too.** So 0.2.0 and every copy before it can go to it.

Copies up to 0.2.0 know only the first key and read `<platform>.txt`. From the version with the new key on a copy knows only the new key and reads `<platform>.2.txt`. From then on each release has both lists for every file, with the same text and another signature, so nobody is left behind.

1. The key holder double-clicks `packaging/NEW-KEY.cmd` in a checkout and passes on the public half: one line of 128 letters and digits.
2. **Before the build of the first version with the new key**, run `node packaging/release.mjs trust <public half>` and commit. It puts the new key and the new list name in `apps/window/src/source.ts`, and takes the first key out. Compare the key with `jetto-new-update-key-public.txt` of the key holder: with a wrong key here, no copy that has that version can ever update itself. `node packaging/release.mjs which` must now say `OLD key, NEW key`.
3. Sign that version and every release after it with both keys, and attach **both** kinds of list to the release. `node packaging/owner.mjs ready <folder>` makes the double-click file for it, see below.
4. Once hardly anyone has 0.2.0 or older, empty `OLD` in `packaging/release.mjs`. Only the new key signs then.

| Copy | `<platform>.txt`, old key | `<platform>.2.txt`, new key | Its list is missing |
| --- | --- | --- | --- |
| 0.2.0 and older | Any newer version | Doesn't read it, and refuses it | No update; a check by hand says it couldn't check |
| With the new key | Doesn't read it, and refuses it | Any newer version | The same |

- Somebody with the old key can still make updates for copies that never went past 0.2.0, if they can also change what those copies fetch from the GitHub release. They can do nothing to a copy that has the new key.
- A release without the `.2.txt` lists stops all updates for new copies without a message, until the next good release. Check both names after publishing.
- The password is all that protects a key file that somebody finds: at least five random words. `release.mjs key` puts 2,000,000 rounds on it (PBKDF2), so each guess costs about half a second on a personal computer. A key made before 23 December 2026 has 2,048 rounds and still opens.
- Keep the new key in two places. Without it no copy that has it can update itself.

`node packaging/owner.mjs ready <folder>` puts a `SIGN.cmd` in a release folder that holds `builds/`, `sign-in/` and `news.txt`, after [the check](#the-check-of-a-release). The key holder double-clicks it, and for each key chooses its file and types its password; the result is in `signed/`, or nothing is. `node packaging/test-owner.mjs` checks both double-click files with keys made in the test.

To see an old copy go to the new version and that one to the next, build twice: keep `target/packaging/app` of this checkout as one folder, run `trust` with a made-up key, build again, keep that as a second folder, and put `source.ts` back. Then run `node packaging/test-update.mjs <first folder> <second folder>`.

If the private key is compromised, suspend distribution, warn users, replace the key and arrange a trusted manual installation. Existing installations may still trust the compromised key.
