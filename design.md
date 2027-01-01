> For the implementation, see [Decisions](https://github.com/DingJWuyu/jetto/blob/5f1b5fd1/task.md#decisions) 6, 8, 14, 16, 17, 19, 21 to 24, 26, 27 and 29 to 32, including Windows updates by file list, the Linux folder layout, the bridge and website permissions.

# Design: the Electron window

What is decided before the build, for [intent.md](intent.md). It says what has to be true, not which files to change or in what order.

**Rule zero.** Where this document says nothing, the Tauri window at commit `c2d56bd0` decides: its behaviour, words, limits, times and order. Its source and its 243 unit tests are the specification.

Measured on 30 December 2026 with a throwaway window that ran the unchanged interface and engine on the owner's Linux computer: 367 MB against 280 MB for the Tauri version (1.31 times), a message box after 0.81 seconds, with a cold engine. What goes into the Windows setup came to 143.5 MB with the compression of the installer, without the speech program (about 1.4 MB). The hard parts below were tried on GitHub's Windows, macOS and Ubuntu machines too.

## Contracts

### The bridge

[`ui/src/bridge.ts`](ui/src/bridge.ts) holds every call and event between the page and the window program, and the addresses of the app. What the types can't say:

- The main process answers only the top frame of a window of ours whose `senderFrame.origin` is `jetto://app`. A call from anywhere else gets no answer and does nothing. Names that aren't in the contract are refused when they arrive, on both sides.
- What a window may do depends on which one it is, as today. Decisions about updates belong to the main window, but every window answers whether it has drafts or saves (`typed`).
- Every path, task id, url and size that comes from the page is checked again by the main process. A file is opened first and then proven to be inside its folder: what was opened has to be the same file (device and number) as the one at the checked path. Checking a path and opening it later isn't enough. The only paths it takes as they are come from a dialog of the system, or from the preload script for a file that was really dropped.
- Messages of the engine stay in order, none is dropped, and the main process doesn't rebuild them. The first one after `attach` is a snapshot, also when the engine was faster than the page.
- What the engine sends for the window alone (its own requests, page requests of an agent) never reaches the page. The window's own requests count from 2^50, as today. The acknowledgement of a page request is `Number.MAX_SAFE_INTEGER`: today's `u64::MAX` can't be written by JavaScript. A request of the page with a number from 2^50 on is refused.

### What the engine expects of the window

The engine changes in one condition only. It gives the tool for the browser tab to agents on Windows and to the pretend agent everywhere, and stands in two places: `crates/engine/src/task.rs:480` for an agent that starts, and `crates/engine/src/spare.rs:212` for one that is started ahead. Both give it on every system now, or real agents on a Mac and Linux would never hear of the tab while every test passes. With only one of them changed, the agent that was started ahead would never be used. With the tool comes its reading of the user's own terminals, under the same questions as on Windows.

Everything else stays, so the window keeps to this:

- The window program is called `jetto` (`jetto.exe`), stands beside `jetto-engine`, starts it as its own child, and the engine outlives it. The engine counts the window's memory by that name.
- Pages of a project in the browser tab stand at `http://<task>.files.localhost/`.
- The data folder has the rights and the known names that `crates/engine/src/place.rs` checks.
- Version 2 of the messages, and `engine.address` read again for each connection.

### Files

| Where | What | Rule |
| --- | --- | --- |
| `<data>/webview/chromium/` | The profile of the interface: drafts, settings of the page | The engine's backup leaves `webview` out. Old files of the web views beside it stay untouched |
| `<data>/browser/chromium/<project>/` | One profile for each project in the browser tab | Shares nothing with the interface |
| `window.json`, `windows.json`, `closed.once`, `update/`, `notification-sounds` and the other small files of the window | As today | Same names and form, so that a data folder works in both windows while both exist |
| `<data>/webview/window.log` | Errors of the main process, 1 MB at most | No chats, no addresses with secrets |

The identity stays too: `dev.jetto.desktop`, the names of the packages and their files, the entries for sign-in. The list of versions and its signature keep their format. The arguments and variables used by packages and tests keep their meaning (`--tray`, `--uninstall`, `--fake`, `JETTO_DATA`, `JETTO_POS`, `JETTO_UPDATES`).

## Flows

### When something goes wrong

Only what is new or could be decided in more than one way. For all else, rule zero.

| Case | What happens | What must hold |
| --- | --- | --- |
| The page's process ends or runs out of memory | It loads again after 0, 1 and 4 seconds. The fourth time in two minutes the plain page shows | The draft is there. Agents go on. Nothing is sent twice |
| The page hangs | Nothing is ended by itself. Quit and Close still work after their usual wait | No draft is lost without a question |
| The graphics process ends | Chromium starts it again. We do nothing | |
| An unexpected error in the main process | Before the window shows: a dialog says why, and Jetto ends. Later: it is written down and Jetto goes on | Never the error window of Electron, never a half started second engine |
| The main process ends | Engine and agents go on. The next start brings the windows back | Same as a crash today |
| The engine ends while requests wait | Each gets `engine_restarted`, once. The window connects again and starts an engine when none lives | Nothing is sent again by itself |
| Two starts at once | The first has the window. The second hands over and ends | One window program for each data folder |
| A frame or a page in the browser tab never ends | It has its own process. Its place says so and offers to close it | The interface answers within 50 ms |
| A foreign page tries a command | No answer | See the bridge |
| The new version can't run on this computer | Before anything is replaced, the new copy is started once, only to say its version. No answer: the update is refused, and the old one says why | The old version was never touched |
| The new version answers, but its window doesn't open | Nothing is put back by itself: the question for its version is answered before Chromium starts and can't see this | As today. The data folder isn't touched by the swap |
| The swap fails | The old one is put back and opened, and says why once. The same version isn't tried by itself for a day | Never a mix of two versions |
| The computer stops in the middle of a swap | Windows: setup has asked Windows to run it again at the next sign-in, and puts one whole version in place. Mac and Linux: the swap is one step where the system can, as today | Repairing never needs a file that was being replaced |
| The user says no to the password of a `.deb` | Nothing changes, and it says so | As today |

### An update on macOS and Linux

```mermaid
sequenceDiagram
    participant P as Pages of all windows
    participant W as Window program
    participant H as Helper
    participant E as Engine
    W->>W: list and file fit the key, unpacked beside, starts once
    W->>P: any drafts, saves or typing?
    P-->>W: every window says no
    W->>H: starts it. It waits for its input to close
    W->>E: stop for an update
    alt agents or websites are in the way
        E-->>W: no
        W->>H: called off
    else calm
        E-->>W: stopped. The window starts no engine now
        W->>P: anything since then?
        alt a draft or save came in
            P-->>W: yes
            W->>H: called off, the engine starts again
        else nothing
            P-->>W: no
            W->>W: ends, and the input of the helper closes
            H->>H: swap, or put back
            H->>W: opens Jetto again
        end
    end
```

The helper is the program itself, started for this one job: it does it before Chromium begins, so it needs no window and no display. An AppImage starts it through its own outer file. The part of a `.deb` update that runs as root takes the file through its input, checks signature, sum and version again on its own copy, and runs only from files that root alone can write. On Windows setup is the helper, and changes whole folders where it changed single files.

## Choices

### For the whole project

- [Electron and TypeScript for the window](docs/adr/0001-electron-window.md)
- [No native code in the window](docs/adr/0002-no-native-code.md)
- [Jetto keeps its own updater and packages](docs/adr/0003-own-updater.md)

### Only here

| Question | Choice | Left out, and why |
| --- | --- | --- |
| The page's address | `jetto://app/`, a scheme of our own | `file://` has no origin of its own and gives a page more than it needs. A local server is a port that others can reach |
| The browser tab | A `WebContentsView` with a session for each project, steered with the DevTools protocol as today | `<webview>` is discouraged by Electron. A window of its own can't sit in the panel |
| Buttons of the window on Windows | The ones Windows draws (`titleBarOverlay`), in our colours and height | Our own buttons lose the snap menu, because Electron can't mark them as such. On Linux our own stay, on a Mac its own |
| A Linux that blocks the sandbox (Ubuntu 24.04) | `.deb` and `.rpm` set it up when they install. AppImage and the archive ask once, at the first start, to let the system allow it (one small AppArmor file, with the user's password; it stays valid after an update, and is asked for again when the file moved). Without that yes Jetto opens without the sandbox, also for PDFs, pictures and web pages beside the chat. So the browser tab and Run scripts are off, and Settings offers the question again | Going on without it and without a word: every page and PDF would have the rights of the user. Refusing to start: these copies start today, and the Tauri version has no sandbox on Linux at all |
| Spelling | All dictionaries of this Electron come with Jetto on Windows and Linux (about 25 MB of the installer), read from the disk | Fetching them is a connection that the Tauri version doesn't make. A choice of a few leaves people without theirs |
| Protection of the program | The page, frames and tabs run in the sandbox with an isolated preload. The switches in the program that let others run code in it (`RunAsNode`, `NODE_OPTIONS`, `--inspect`) are off, and it loads only its own archive | They would let any program act with the rights that the user gave Jetto, such as the microphone |
| Buttons in a notification on a Mac | Electron can't ask for an unlocked Mac as we do today. So Jetto asks whether the Mac is locked when Allow is pressed; then the press doesn't count and the question stays | An addon for notifications only |
| No to notifications on a Mac | Nothing is shown another way. Where macOS gives an error without a reason, that counts as a no. The plain way is only for a copy outside an app bundle | Showing private words after a no |
| Size of the Linux packages | The archive is `.tar.xz` instead of `.tar.gz`: 124 MB instead of 170, which is over the limit. The `.rpm` leaves gzip for the same reason. The AppImage gets a stronger zstd: 145 MB instead of 158 with today's setting. Its start is measured with that setting | Leaving out dictionaries still leaves the archive at the limit |
| Tests in the real window | One driver for three systems: the DevTools protocol of Chromium | Today there are three (WebView2's port, WebKitWebDriver, a library for the Mac) |
| Agents in tests | Besides the pretend agent, one check runs the engine without `--fake`, against a stand-in for an agent's program, and reads which tools the agent is offered and whether the one that was started ahead is used | The pretend agent gets things that a real one doesn't, and hid the condition in the engine |

## Interface

No prototype: the screens stay as they are, and the current version is the reference. What a user can see change:

- Windows draws the three window buttons itself. Same size, place and colours; their hover follows Windows.
- Dragging the window by the name of a chat moves it, but only the free part of the title snaps to an edge or takes a maximised window along. Under Wayland only the free part moves it.
- On a Mac and Linux a right click in a text box opens the same menu as on Windows, the browser tab is there, and a web page beside the chat has **Run scripts**.
- An AppImage or the archive asks once for a permission on a Linux that blocks the sandbox.
- The archive for Linux is called `.tar.xz`.

## Nothing is lost

[docs/parity.md](https://github.com/DingJWuyu/jetto/blob/5f1b5fd1/docs/parity.md) listed what the Tauri window could do until the move was finished. The list can miss something, so it is a floor and three checks stand beside it:

1. **Every source file and every unit test of the old window has a line in a ledger**: where its behaviour lives now and what shows it, or why it isn't needed anymore. A script compares the ledger with commit `c2d56bd0` and fails when a line is missing.
2. **The reviewer looks without the list.** Before reading it, they compare the old source with the new one and write down what is missing.
3. **The old window goes last.** Until every row has its evidence, both windows can be built and compared side by side on the same data.

Something the Tauri window could do that is in no row is a bug, and gets a row.

## Pull requests

[.github/pull_request_template.md](.github/pull_request_template.md). One milestone, one pull request, on top of the one before.
