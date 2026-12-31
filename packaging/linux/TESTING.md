# Testing the Linux downloads

## What GitHub checks

The [Window packages workflow](../../.github/workflows/window-packages.yml) builds the Electron downloads in Ubuntu 22.04. The summary lists the four sizes in bytes. It packs the same inputs twice and compares the resulting files. Each download must fit in 160,000,000 bytes.

| Where | What the test checks |
| --- | --- |
| Ubuntu 22.04 and 24.04, Debian 12 and 13, latest Fedora | `test-start.sh` starts the AppImage, unpacked folder and installed program with `--fake` on Xvfb and saves a picture of each. It checks the engine lock, types a message, copies back the reply from the chat and saves the answer on screen. It checks the sandbox permissions, removes the package and checks that the installed files went away and the user's file stayed. |
| Debian 12 and latest Fedora | Before installing anything, the test checks that both portable copies name the missing NSS and NSPR libraries in the terminal and in a simulated desktop dialog. With only the [documented dependencies](README.md#libraries-for-the-appimage-and-archive), both must load and remove a test sign-in entry without a display. The test then adds the Xvfb tools and checks both windows before installing the Deb or RPM. |
| Ubuntu 24.04 host with restricted user namespaces | The ordinary Deb runs with the root-owned mode 4755 sandbox helper. The test checks for a renderer with `Seccomp: 2` and checks the process tree for `--no-sandbox`. A supplied Node script leaves no file with `ELECTRON_RUN_AS_NODE=1`. A connection to the requested debugging port is refused. |
| Ubuntu 24.04 host, portable copies | [test-sandbox.mjs](test-sandbox.mjs) starts the mounted AppImage and the archive in a folder named `Café *{`. It checks **Not now**, **Allow** in Privacy, a cancelled Quit with a working agent, **Allow** at first start and a refusal by polkit. It checks the browser and script controls, the calls from the page and a working tab after restart with `Seccomp: 2`. Moving the AppImage asks again. Replacing either copy at its original path keeps permission. The desktop artifact includes the question and Privacy in both colours. |
| Ubuntu 24.04 host, test build | The Deb, unpacked folder and mounted AppImage run the `open` flows, which look for the pretend agent's answer in the visible chat. The Deb and folder use the XDG entry from Settings. The AppImage test checks the path for sign-in, quits while a command waits, lets the command finish and checks that the mount goes away after the engine stops. |

The containers use `APPIMAGE_EXTRACT_AND_RUN=1`. The workflow allows user namespaces on their disposable hosts and gives Docker the permissions Chromium needs to set up its own sandbox. The desktop job tests the Deb and both portable copies with Ubuntu's restriction in force. Only this disposable runner has a temporary polkit rule to grant or refuse the Jetto request without a password. It removes that rule before checking that both portable copies start without a question when the restriction is off. On the disposable runner, `/opt` starts with mode 777. The job restores the usual 755 so the sign-in entry points to a trusted directory. Leave your computer's settings alone.

## Get the ordinary downloads

Use the artifact **jetto-linux-x64-electron** from the run for the commit you are checking. The separate **linux-window-tests** artifact enables the test driver and is only for the workflow. The old [Linux downloads workflow](../../.github/workflows/linux-build.yml) builds Tauri, with a `.tar.gz` and WebKitGTK.

Use a disposable VM or a new test account with a desktop on each system listed above. The account should have no existing Jetto, credentials, personal projects or other work. Start the test from its own directory. Download the ordinary artifact through GitHub or set `run_id` to the number at the end of the run's URL and use these commands.

```sh
mkdir -p ~/jetto-test && cd ~/jetto-test
gh run download "${run_id:?Set run_id to the GitHub run number}" --repo DingJWuyu/jetto --name jetto-linux-x64-electron --dir files
cd files
sha256sum --check --strict SHA256SUMS.txt
. /etc/os-release && echo "$PRETTY_NAME"
uname -m
ldd --version | head -1
echo "$XDG_SESSION_TYPE"
```

Expect four matching sums, x86_64 and glibc 2.35 or newer. Record the desktop, session type and display scale too. For manual trials use `--fake` with a new private data folder. A test of the real sign-in switch needs both `JETTO_DATA` and `JETTO_POS` unset in the disposable account.

## 1. Install the system package

On Ubuntu or Debian use the Deb.

```sh
sudo apt install ./jetto_*_amd64.deb
apt show jetto | sed -n '/^Depends/p;/^Recommends/p'
```

On Fedora use the RPM.

```sh
sudo dnf install ./jetto-*.x86_64.rpm
rpm --verify jetto
```

On each system check the program, sandbox and menu.

```sh
readlink -f /usr/bin/jetto
stat -c '%U:%G %a' /opt/jetto/chrome-sandbox
desktop-file-validate /usr/share/applications/dev.jetto.desktop
JETTO_DATA=$(mktemp -d) jetto --fake
```

Expect `/opt/jetto/jetto`, `root:root 4755` and a valid desktop file. Check that Jetto appears with its icon in the app list. Run the desktop checks below. Keep the runtime libraries installed for the portable trials. On Ubuntu 24.04 the installed Deb should open without a question about protection.

## 2. Unpack the archive

```sh
cd ~/jetto-test/files
mkdir ../tar
tar -xJf Jetto-linux-x64.tar.xz -C ../tar
cd ../tar/Jetto
ldd app/jetto app/jetto-engine app/jetto-dictation | grep 'not found'
./add-to-menu
JETTO_DATA=$(mktemp -d) ./jetto --fake
```

Record any missing library and which package supplied it. The launcher, menu helper, icon and Jetto texts sit outside `app/`. Check the menu command after unpacking into a folder with spaces. It must name the outer `jetto` script. Run the desktop checks, then use `./add-to-menu --remove`.

## 3. Try the AppImage

```sh
cd ~/jetto-test/files
chmod +x Jetto-linux-x64.AppImage
./Jetto-linux-x64.AppImage --add-to-menu
JETTO_DATA=$(mktemp -d) ./Jetto-linux-x64.AppImage --fake
```

Use a machine with FUSE to check the mount. Record any need for `--appimage-extract-and-run` separately. The menu and sign-in entry must point to the AppImage in its permanent location. Move it, open it again and check that the sign-in entry follows the move. Register the menu again after moving the file. Use `--remove-from-menu` at the end.

Start a long task. Choose **Quit Jetto**, then **Quit the window**. Verify that Jetto's window ends, its engine keeps running and the mount stays. Check that the task finishes and that the mount goes away within about ten seconds of the engine ending. A successful start after extraction alone cannot show this.

### Check permission on Ubuntu 24.04

Use the same test data folder each time. Choose **Not now**, check that a file opens with scripts off and that the browser tab is absent. Quit and open the same copy again. It should go straight to the chat. In **Settings**, **Privacy**, choose **Allow**. Cancel the system password prompt and check the explanation. Try again, give permission and restart through Jetto. Check the browser tab and **Run scripts**. Repeat with the other portable copy, this time granting permission at the first start. See [how to remove the test rules](../../docs/PARTS.md#sandbox-permission-for-a-portable-linux-copy).

## 4. Check the desktop

Try each download in both Wayland and X11 sessions where available. Record pass, fail or untested for each check.

1. The message box takes text. Send `say: The apple is green.` and look for **The apple is green.** in the agent's reply in the chat. Check typing, scrolling, menus, opening a project folder and the terminal.
2. The tray shows the right icon where a panel is available. On GNOME record which extension supplies it. Close Jetto and open it again. Where the tray is present, the original window returns with the same engine. Check the behaviour without a panel too.
3. In the disposable account, start with `--fake` and no test variables. Under **Settings**, **General**, turn on **Start Jetto when you sign in**. Inspect `~/.config/autostart/dev.jetto.desktop`. Its command must quote the permanent program and end in `--tray`. Sign out and back in. Check that Jetto starts quietly and can be brought back. Turn the setting off and check that the entry goes away.
4. Check the menu entry from the desktop, closing a terminal that started Jetto, opening a file in an editor and stopping a command in a task. Record anything that remains after a stop. Test notification actions when the build includes them.
5. Choose **Quit Jetto** with no work running. Check that the window and engine both end.

## 5. Remove and report

Use `sudo apt remove jetto` or `sudo dnf remove jetto`. Check that `/opt/jetto`, the link and the system menu entry are gone and the test account's data stays. Package removal runs no command as the user. To remove the managed sign-in entry, switch it off first or run that copy with `--uninstall` as the test user before removal.

Record the commit, package, system, session, results and any errors in [GAPS.md](../../docs/GAPS.md). Keep account names, home paths, credentials and personal data out of the report. Discard the disposable VM or account after the test.
