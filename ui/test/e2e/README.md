# End-to-end flows

## Electron on Windows, macOS and Linux

[Build the window](../../../apps/window/README.md), then run the test pack from the repository root.

```
npm --prefix apps/window run pack -- --test
node ui/test/e2e/run.mjs target/window-test --electron --only open
```

The driver in `ui/test/window/electron.mjs` starts the unpacked program with `--fake` in a fresh data folder. It uses the debugging port of that folder's Chromium profile. The same DevTools commands reach the page and its frames, send input, take pictures and read errors on all three systems. The driver keeps the process ids of this test. A second window can run alongside it with its own data folder and port. On a local Linux desktop use a private display such as Xvfb. The hosted Ubuntu runner sets up Chromium's sandbox before starting Xvfb.

`open.mjs` checks the first screen and a visible reply, reuse of a running engine, two independent drafts and profiles, startup errors and the boundary between the page and its frames. It also asks a real engine to stop after the window connects and before it shows, then checks the answer from the next engine. A blocked profile and an engine that refuses the data must each give a reason and exit.

`recovery` uses the same two flows as Tauri. `backup` puts a directory in the way of the backup id, checks the real failure and the offered button, then holds back a running engine's address and supplies a progress file to make both stages visible.

`tauri` opens a copy of `fixtures/tauri`. Jetto at `c2d56bd0` made that folder on Linux with its Tauri window, the matching engine and `--fake`. It keeps the last list entry per project and task, all six chats, both attachments, the two changed settings, one automation and the format markers. The test expands `@root/` to the temporary folder, recreates the three project folders from `fixtures/shop` and compares the engine's replies and the visible answer with the old data.

`crash` ends only the renderer whose process id the test window reported. It checks the first message and the draft after recovery, the notice, the plain page after four crashes, the way back and a normal quit immediately after typing. One flow ends the renderer before the first page has loaded. The first flow also throws an uncaught error in the main process after the window shows and checks the private log. `return` needs a window that is seen: it ends the renderer in full screen, and with an engine that doesn't answer until the message about it is open.

The `lifetime` flows close the window while an agent works, bring it back with another start, try `--tray` twice, quit while a crashed page reconnects, check the draft after Quit and send real signals on Mac and Linux. The test archive alone watches a command file beside its log, even while the page is frozen. A Windows GUI process can lose standard input. With `JETTO_POS`, `JETTO_TEST_ASK=1` lets the driver answer a question after reading it in the log. The end of a session is sent to the test window alone. Windows uses the two session messages and Mac and Linux use the shutdown event of Electron's power monitor. The test types the last letter just before ending the session. After restarting it reads the draft from storage before opening the chat and checking the text box.

`windows` opens two chat windows, sends messages, answers a question from two windows and puts a chat beside another. It checks drafts across Close, Quit, a quiet start and two separate data folders. It blocks a save, pauses a page past the fifteen-second wait and ends one renderer four times. A separate flow restarts the main page and the engine while a chat remains open. It tries the main window’s calls from a chat, drops an attachment and checks a PDF and a web page in that chat.

`attachments` drops real files through Chromium, including on the other side of a split chat. It checks the hint, the pixels, the kept copies and what the pretend ACP agent received. Put `pretend-acp` in `target/window-test/examples` as in the workflow. With `JETTO_POS`, the test archive can take absolute paths in `JETTO_TEST_DIALOGS`, a JSON object with `folder`, `files` and a list of answers under `save`. The flow chooses files and a folder, saves a picture and a chat, cancels and tries to replace a directory.

`file-actions` shows a task picture in Files and uses its menu to show the file in the file manager and open it in its own program. It checks the path and line for a code file, opening a script as text and refusing a way out. A link in an answer gets all three clicks. A new site asks first. The window records each request in `outside.txt` with `JETTO_POS`. No file manager or web browser starts. On the Windows runner the last flow opens a script in the real Notepad, sees its window and finds it still there after Jetto ended.

Run `--only files,visuals,frames` with the Electron test build on each system. `files` checks a PDF before and after replacement, sound and film with byte ranges, web pages, a letter, a sheet and a picture. While a script loops, the test times one answer from the interface (50 ms at most), types in the message box and waits for the page to close. The next script runs in another renderer, paints its page and reports back. The test checks that the previous renderer exited. `visuals` checks the colours in a screenshot and reads the explanations for two broken examples.

`frames` checks the visual, PDF and web page. A script in the file tries to send commands, read other files, open a window, go elsewhere and download a file. A local counter checks connections before and after **Allow internet**. Run `E2E_PLANT=1 node ui/test/e2e/run.mjs target/window-test --electron --only frames` to check the test itself. It lets the main page act on a message from the frame and must fail with “a frame gave Jetto a command”.

The Electron flows in `speak` need `target/window-test/examples/pretend-dictation` (with `.exe` on Windows). The test archive uses Chromium's built-in pretend microphone and mutes the output. It checks the button without the program, permission before and after speaking, the words after Stop and Hide, and the process id after a crash and a reload. On Linux it also checks a second window taking over, refusing the old sound and closing the chat. Run these flows only on a disposable desktop. The Mac test uses the fake device without asking for system microphone access.

`spelling` checks the underline, suggestions, replacement and Undo in English. It makes a second right click in the same box before the first spelling reply arrives. Only the second word gets its suggestions. Windows and Linux use German too. A local proxy counts every connection from startup until a web page with permission makes the control request. A Mac uses the system spelling service.

`writing` checks the menu with the system clipboard, including a picture. It edits a task title with a selected draft and leaves the field and its menu with F6. On X11 `clip.py` holds a copied file like a file manager does, with and without its path as text. The menu and Ctrl V both attach it, and the bytes sent are the same. It also checks a right click elsewhere before the spelling reply, and a language with no matching dictionary on Windows and Linux. It uses Chromium's input method commands for Chinese, Japanese and Korean. The page must hear Enter during composition, keep one copy of the chosen word and undo it. Enter without composition then sends one message.

Run `--only tab,tab-guard,tab-rest,tab-keys,tab-workers` for a real browser tab in the Electron window. A loopback server checks the address after a redirect, the origin of a form, individual events and a WebSocket message. A file uses its stylesheet, a script, a worker and a library on that server. On a disposable desktop Electron opens developer tools and the page then loads a project file and reads a second one. Two projects use the same address with separate cookies. The hostile page tries to reach the bridge, files and other windows. With `E2E_PLANT=1` it has a stand-in for a leaked bridge and the hostile flow must fail. All external handoffs stay in `outside.txt`. `tab-rest` checks a picture under a menu and waits for a hidden page to be released. It checks responsive layout, scroll and the saved picture across a restart, and that a page whose last picture never comes can be used. It also retries a stopped first visit, a redirect and a 204. `tab-workers` opens a page of project files with a plain, a shared and a service worker. Each may read only what the page may. The service worker keeps the page in a cache of its own. The page has to show a changed file after Load again, its address, a website in between, F5 and a restart, each time with workers that answer. A website's own service worker still answers after a restart, and in two chats of one project after it has been stopped. `tab-keys` puts shortcuts through Electron's native input path with a text box in the site focused. It checks the search count, history, both kinds of zoom input, developer tools, print and the lines of the context menu. On a disposable X11 desktop it uses the system pointer and keyboard to check side buttons and typing after Find. The test archive saves a chosen picture in the fresh data folder. `tab-place` needs a disposable desktop. It measures all four edges on the screen before and after the menu at different display and interface scales. Weston checks the bounds, the actual viewport and the menu in the interface.

`tab-asks` needs a disposable desktop for the clipboard. It checks Copy on a click and a key press, refusal without a recent press and in a frame, and pointer lock until Escape. The test archive uses Chromium's pretend camera and microphone, and DevTools supplies coordinates. Permission checks read the site's answers before and after reload. The local server asks for a name and password for a page, its style sheet and three scripts. A second test sends concurrent requests before sign-in. The server also sends a small file before the answer, waits partway through a larger one and cuts one transfer short. The test checks the saved bytes and the temporary folder after No, navigation, deletion and Quit. It drops three files and a folder on the site, as a stand-in for the dialogs of the site itself. The site may read a file at once, change it only after Allow once and write to an empty one. The test reads the files on the disk after every step. Two chats choose the same free name and another program takes the next one. All three files keep their own contents. A hidden page waits for an accepted download while another with an unanswered question goes to rest. Linux also saves to another disk in `/dev/shm`.

`tab-life` kills a renderer by its process ID and starts an infinite loop with a click. It times replies from the interface until the tab explains what happened, then starts the page again. It closes the loop warning and checks that a key, returning to the tab, reloading and entering another address each bring it back. On X11 it holds the real print dialog open for six seconds, from both Ctrl P and the site, then cancels it. A made-up print event must leave the loop warning working. The first visit moves to another window while waiting for a server or a sign-in. Another check takes the page to a chat window with an open question, answers it there and brings it back. It checks the same document and input after the interface crashes and after it reloads.

`tab-point` uses the project's HTML and a local development build of React with a TypeScript source map. It points at both buttons, checks the pixels and the element, file and line in each note, then sends them together. The next visit is waiting for the server while the user points at the React button. The pretend ACP agent tells which parts came through.

`tab-agent` uses the same page from the chat and from the agent, in sight, in the tray and in a separate window. It checks the pictures by colour and the page by its controls and address. One flow starts the engine without `--fake` under a temporary home with Claude and Codex stand-ins first on its PATH. They speak the two protocols over standard streams. The test asks for `agent.warm` on the window connection before starting the task with the same choices. On Windows `rustc` builds the small launcher because Jetto looks for an executable.

The rest of the Window run needs a disposable desktop. It moves the mouse, uses the clipboard and takes pictures of the display. The workflow runs `--electron --only all`. The files stand by name in `run.mjs`. When one is missing, or a new one is not in that list, the run stops before the first flow. There are 51 entries on Windows, and 53 on Mac and Linux including `mac-linux-page` and `mac-linux-engine`. On Linux `ui/test/window/linux.sh` uses Xvfb with Openbox, then runs `place`, `chat-desktop` and `tab-place` on headless Weston with no X display. Keep the desktop, clipboard and data of a personal session out of these tests.

The driver includes new flow files by default. `speak` loads `speak-window`. The WebKit probes in `mac-linux-desktop` and the two Tauri builds for `update` have [separate replacements](../../../docs/parity.md#the-interface-whole). The other files are helpers. See `windowFiles` in `run.mjs`.

`edits` and `review` use a fresh Git project. `paid` uses the pretend agent, a temporary key and the loopback service from `cargo build --release -p connect --example pretend-services`. Copy that program to `target/window-test/examples/` after packing. The hosted Mac has a temporary keychain and the private Linux session has a test keyring. The service counts requests before and after approval and after a refusal. There is no live account or purchase.

`place` checks the saved rectangle across launches. `controls`, `drag` and `keys` check the clock, full screen, the title bar, mouse and keyboard. `icon` compares the opaque pixels of the window icon or Dock image with the chosen colours. `paint` starts reading the display before the process starts. Each First frames file gives the previous colours, the changes, the sample count and the longest gap. `bars` reads the buttons from the desktop because a page screenshot leaves out native controls.

`dialogs` opens the real folder, file and save dialogs, checks their owner and sends Escape. Windows finds the visible system dialog by its owner, checks that the owner is disabled and posts the Escape key directly to the dialog queue. Mac checks for a sheet and X11 checks WM_TRANSIENT_FOR. It also pastes a PNG with the system shortcut, sends it and checks the pixels in the message and on disk.

The `tray` flows use an ordinary start without `JETTO_POS`. Linux uses a private session bus and the small panel in `ui/test/window/panel.py` (system Python with PyGObject), then stalonetray on X11, then neither. The panel starts after Jetto on both ordinary and quiet starts. It reads the icon and menu over D-Bus and sends the menu events. The Windows test looks up the icon with the shell, sends Explorer's click to the icon's owner and uses the keyboard in the native menu. The Mac test checks the status item's bounds again after moving the pointer. It clicks the icon before taking a screenshot, since the recording indicator can move the menu bar items. It uses the red close button, Mac shortcuts and the Dock's Quit request. Where the runner allows UI scripting, System Events clicks the Dock icon to reopen and presses Cancel in each sheet. Otherwise Launch Services reopens the same bundle and Escape cancels.

The first `startup` flow clicks the switch in Settings, General and checks `startup.txt` across a restart. Run it locally with `--only startup 'sign-in switch'`. The second flow needs a disposable GitHub runner. It sets a fresh home and omits both `JETTO_DATA` and `JETTO_POS`. With the real entry it checks `reg query`, `plutil` or `desktop-file-validate`, starts the command with the pretend agent, and runs `--uninstall` for our entry and an unrelated one. On Windows it also switches the Run value off through StartupApproved. The machine stays signed in.

`chat-desktop` checks the two chat commands in the real tray. It restores two windows with different positions and sizes, then puts one beyond the display in `windows.json` and starts again. On Windows and X11 it drags a chat out of the sidebar with the system pointer. On Wayland it checks the explanation for **Stay on top** and the draft after restart and Close.

Run `--only asks,autos,news,news-sound,notifications` for notifications on a disposable desktop. The Electron window shares `asks` and `autos` with Tauri. The first two `news` flows read the XML and withdrawals in `outside.txt`, restart the engine and send the recorded actions through the test build's `act` command. They check the words in the chat after Allow and Decline, including a repeated click and one from an older question. The last flow needs a disposable desktop without `JETTO_POS`. It holds two commands until both chats are ready, clicks Open in the message and checks focus in the main and separate windows.

`news-sound` changes individual notification sounds in General, mutes them and opens the window again. It checks the saved revision, a stale edit and the sound requested for a group of messages. With `JETTO_POS` the test reads the PowerShell command on Windows, the order and arguments of the three players on Linux or the request for the Mac alert. No player starts.

`notifications` runs without `JETTO_POS`. It closes the window twice and asks a question while the window is hidden. On Linux use an empty private session bus with dunst and dunstctl on the path, without D-Bus activation for dunst. The flow checks the service process id, reads history, presses Allow, opens the answer and stops its own service before checking the arguments of `notify-send`. On Windows, PowerShell checks that the unpacked copy has its own shortcut and CLSID. It reads the toast history before and after an answer and Quit. A second flow kills the window with a toast in Action Center and checks that it stays until Jetto starts again. UI Automation tries Allow if the shell shows it. The Mac flow times the unlocked reading from `ioreg`, logs the answer of Notification Center and runs the same program outside the bundle to check the arguments of `osascript`.

The first `waiting` flow keeps two questions across a window restart and answers both. Run it locally with `--only waiting 'Two waiting tasks survive'`. The next flow checks both the tray and the notification after four crashes, while only the plain page is running. The last flow needs the disposable desktop. It changes the colour, checks the tooltip text and opens each waiting task by name from the native menu. The test build keeps the images it gives the tray and the Windows taskbar. `badge.py` compares the colours and the digits. The Linux panel reads the image, tooltip and menu, and listens for the counts on the private bus. On a Mac, the test reads the badge and status item title and keeps pictures of the template and menu. The Windows `icon` flow checks the tray after a taskbar colour change too.

`news-of-jetto` needs `npm --prefix apps/window run pack` as well as `npm --prefix apps/window run pack -- --test`. Give both copies the same sandbox setup. The driver starts the loopback server before `seed` and passes its address as `at`. The release tool makes a fresh test key and signs made-up packages. The test window takes the test address, the program path with its installation marks and a short clock. The server uses the list suffix from `apps/window/src/source.ts`. The ordinary build starts separately with a fresh profile. Without a release address it leaves an unfinished download alone. With a built-in address the test disables automatic checks in both profiles. The ordinary build must then discard a downloaded offer signed by the key in `JETTO_UPDATES`. Only a disposable Windows runner changes Internet Settings. On Linux, use `JETTO_MEASURE_DOWNLOAD=1` with `--only news-of-jetto '150 MB'` for the separate main-process memory check.

`restart` uses the same signed offers and a real engine. In the test archive alone, `JETTO_TEST_HELPER` names a Node script. The script records the file and flags, then waits for the window to close its input pipe. It can refuse or wait while the test types a late draft. The flows check the messages in the window, a separate chat, a real local website, the engine after cancellation and the whole draft on reopening. Only the renderer's clock advances to the end of the minute after typing. The tray flow waits for two draft checks before clearing the draft and checking `--open --tray`. Quit starts the helper without either flag. The flows try Quit and Restart in both orders, and end a session with the offer still there.

Use `--only` with comma-separated file names and optional words from the flow names. Every named file and every word must match. `E2E_KEEP=1` saves a picture, page text and a window log for each successful flow too. The log records startup steps and process ids. When a page stops answering on a Linux runner, `<flow>.waits.txt` says where each program of the window waits. With `JETTO_POS` it also records the message that would go to a system dialog. `E2E_OUT` chooses the output folder. The Window workflow keeps these files as artifacts.

The driver gives the flow a page as soon as the interface mounts. Wait for the screen the flow needs. `w.again()` kills just the window and opens it again. `w.again({ close: true })` uses Quit and `w.again({ end: true })` ends only the window, keeping the engine. The optional `before` callback runs between launches and `args` supplies switches for the next launch. `w.swap(folder)` opens another test build on the same data after the engine stops. `w.pause(pid, how)` accepts only this test's window or engine and needs Python with psutil on Windows. The Window workflow puts the three pretend programs in `target/window-test/examples`.

## Tauri

These drive the real window (`jetto.exe`) and the real engine (`jetto-engine.exe`), with the pretend agents and no AI usage. Every flow gets a fresh temporary `JETTO_DATA` and its own copy of the programs. The window stays off screen (`JETTO_POS=-6000,60`). Native dialogs are written to `outside.txt` and never shown. The tests talk to the page over the WebView2 debugging port (`ui/test/window/kit.mjs`).

### Run

```
npm --prefix ui run build
cargo build --release -p engine -p jetto
cargo build --release -p agents --example pretend-acp
node ui/test/e2e/run.mjs target/release                 # all flows
node ui/test/e2e/run.mjs target/release merge stop      # flows whose name contains one of these words
```

`pretend-acp.exe` is looked for next to `jetto.exe` and in its `examples` folder. You need Python with `psutil` and `Pillow` (`ui/test/window/look.py`) and Git.

Every flow has its own time limit (`limit`, else 5 minutes). A failed one leaves `ui/test/e2e/out/<flow>.png` and `<flow>.txt`, and the logs of the window and the engine (`<flow>.window.txt`, `.engine.log`, `.outside.txt`). The picture is the off-screen window, taken with `PrintWindow`; the text is what the page said. Set `E2E_OUT` to put them elsewhere.

## Flows

| File | Flow | What it proves |
| --- | --- | --- |
| `basics.mjs` | first start | An empty data folder opens on the start screen with a box and the agents, gets format 2 and no backup, and a chat without a folder answers. |
| | new task with a folder, streamed | A folder added as a project; the answer grows on screen while it streams; the edit is in the folder. |
| | stop | Stop ends the turn and nothing more happens; Continue finishes it. |
| | two agents at once | Two tasks, one with the test agent and one with the Claude stand-in, work at the same time, each in its own chat. |
| `stays.mjs` | the box, its buttons and the sidebar stay | From Enter on a first message to the first word, without a folder and in a project, every frame has the message box, its buttons, the sidebar and the buttons of the window. Away for more than 100 ms is red, with a picture of that moment. |
| `asks.mjs` | approval under Ask me | The command is allowed once and runs. Later changes are declined, and the file stays as it was. |
| | ACP agent that refuses an asking mode | `pretend-acp --stubborn` refuses every mode switch. Under Ask me the task fails with that reason, the message stays queued and nothing runs; under Full access it answers. |
| `recovery.mjs` | recovery after the engine is killed | Killed while the agent works: a new engine notes the stop and the card offers Continue. Killed while a message is on its way (the engine is suspended first): the card says it couldn't send because Jetto restarted, and Retry sends it exactly once. |
| | data of 0.1.0 is backed up | A real chat, then `format.json` is set back to `{"format":1,"by":"0.1.0"}` while the window is held. The restarted engine makes `data-backup-…` with `backup.json`, raises the format to 2, and the chat is still there. |
| `review.mjs` | review: comment, then Send back | A task in its own copy. A comment on a changed line reaches the agent with the line and its code, and the agent acts on it. |
| | merge, then undo | Undo during the 10 seconds before a merge leaves the repository alone. Merge now commits the change. |
| `autos.mjs` | automation fires | An automation made in the window, with the engine's pretend clock (`JETTO_FAKE_CLOCK`) moved past 08:00. It starts one task, which finishes, and the run is kept. |

### On Mac and Linux too

The workflow **Real window** (`.github/workflows/real-window.yml`) runs by hand on the default branch, or with a push to `test/next`. Its part `core` runs everything above on a Mac and on Linux. Its part `systems` is for what only those two have: `mac-linux-page.mjs`, `mac-linux-desktop.mjs`, `mac-linux-engine.mjs` and `browser.mjs`. A file of these that isn't there yet is passed over. Its part `features` has the flows below, on all three systems.

With `E2E_KEEP=1`, as there, a flow that goes well leaves its picture (`<flow>.png`), its text (`<flow>.txt`) and on Mac and Linux the whole screen (`<flow>.screen.png`) too. They are the files `real-window-<part>-<system>-<attempt>` of the run.

These run with `--only`. On Mac and Linux they refuse to run anywhere else, because WebKit draws nothing in a window that nobody can see, so there the window is on the screen of the runner.

| File | Flow | What it proves |
| --- | --- | --- |
| `files.mjs` | a PDF beside the chat | Its pages are really drawn (by their colours in a picture of the window), pages and finding work, and when the agent replaces the file the new one is there at the same page. |
| | a sound and a film | Both play and jump ahead. |
| | a web page that can reach nothing | With everything off nobody connects to a listener on this computer, whatever the page tries. Windows: with scripts nothing is asked there, a page that goes elsewhere or never ends is closed, and a PDF after it works. Mac and Linux: only **Open in your browser**. With the internet on, it does arrive. |
| | an Office file and a picture | A Word file, a sheet and a PNG. |
| `visuals.mjs` | charts and visuals in an answer | Bars, a line, a drawing and a visual are drawn. Two broken ones say why and are their code. |
| `frames.mjs` | which frames can give a command | Says for each frame what it has of Tauri's start scripts (on the page of the run too). Fails when a frame has the way to send a command, when a page with scripts can read the key, or when it gets any command through. |
| `edits.mjs` | change a file and save it, with a clash | Another program changes the file meanwhile: nothing is written over before you choose, and both choices do what they say. |
| | switch branches | Another branch, a new one, and one that Git refuses, in a temporary repository. |
| `texts.mjs` (Electron) | Quit keeps what you wrote in a file and leaves a half typed name alone | The last letters in one file, and half a new name for another whose text isn't saved, in two windows. On Linux once more with SIGTERM. |
| | A chat window closes only after the text of its files is kept, and the main window goes on from there | The last letters before the close, and a name that is half typed when the button is pressed. At the end the file gets a new name while the text of the chat is still being read. |
| `paid.mjs` | a question on the side | It knows the chat, changes nothing, and the chat doesn't hear of it. |
| | another agent looks at the changes | Its list, and **Fix this**. |
| | a paid request asks first | The made-up key goes to the real key store and nowhere else, the pretend service hears nothing before the yes or after a no, and the key is gone at the end. |
| `speak.mjs` | no button to speak without its program | |
| | speak a message | From a made-up microphone to words in the box, with a pretend recogniser. On Windows the test tells the page that there is a microphone, because the runner has none. |
| `mac-linux-desktop.mjs` | the buttons of a Mac, 1100 and 620 wide | Three native buttons in the middle of our bar, nothing of the page under them, also with the sidebar away, zoomed and in a chat. Keeps pictures of the whole screen. |
| | dragging by the bar, a double click on it, and full screen on a Mac | Three flows. The first two use the real mouse of the machine. Not passed yet, see docs/GAPS.md. |
| | a page that crashes comes back with its draft | The program of WebKit is ended: the page is back with the text. The fourth time within two minutes the plain page says so. |
| | quitting at once keeps the draft | Mac: what Quit in the Dock sends. Linux: an ordinary start, where closing the last window without a tray quits. |
| | Quit in the Dock asks when an agent works | Mac only. The window stays, and quits when the agent is done. |
| | a data folder that others can write in says why | |
| `mac-linux-engine.mjs` | programs of the user's own shell are found | Mac and Linux. Jetto starts with the short PATH of the Dock, and a home folder whose shell settings add a folder. The agent's command stands only there. |
| | a shell that never ends doesn't hold up the window | The same with settings that hang. |
| | awake while an agent works | A Mac: `pmset` lists it during the turn and not after. Linux: a pretend `systemd-inhibit` writes it down. |
| `update.mjs` | an update keeps chats, settings and drafts | The programs of 0.1.1 make them, and those of this version find them. `JETTO_OLD` names the folder with the old ones. |

| `mac-linux-page.mjs` | the page in WebKit | Mac and Linux only. The box grows with ten lines and becomes small again; buttons can't be selected and an answer can; no text says Ctrl on a Mac or Explorer anywhere; a right click in a chat opens our menu, once. |
| | the menu of a text box | A right click in the box opens no menu of the page. On Linux WebKit's own one is on the picture of the screen. |

They need `pretend-services` and `pretend-dictation` next to `jetto`. How the page is driven: WebView2's debugging port on Windows, `WebKitWebDriver` on Linux, and on a Mac a small library that is loaded into our own copy of the program (`ui/test/window/mac-drive.m`), because WKWebView has nothing for it. Both give the window the focus first. When a Mac doesn't, the test tells the page that it has it and says so. On a Mac clicks and keys are events in the page and not those of the system, and what a page keeps stands in a store of its own for each flow. `things.test.mjs` tries the drivers and the tools without a window.

Not covered: one message to two agents at once. Jetto has no such feature on 21 December 2026 (`task.start` takes one agent), so "two agents at once" runs two tasks side by side instead.

## Rules for new flows

- Use only what the test started: processes by their id (`w.engines()`, `w.pid`), never by name. Leave the user's Jetto, `%LOCALAPPDATA%\Jetto`, `~/.claude` and `~/.codex` alone.
- Nothing may appear on the screen. Folder pickers are native dialogs, so flows add projects with the engine's `project.add` command (`t.folder`).
- Wait for something (`t.until` on the page, `t.wait` on the disk) rather than for a time. A card ignores clicks for 600 ms after it appears.
