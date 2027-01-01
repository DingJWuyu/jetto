# The parts and how they fit

## The Electron window under development

[Build the unpacked program](../apps/window/README.md) in `apps/window`. Both windows use the same interface. `ui/src/link.ts` takes `window.jetto` when the isolated preload supplied it and otherwise uses Tauri. Only the main frame at `jetto://app` gets that bridge. The main process checks the sender and both ends check names and request numbers. The sandboxed preload has no Node Buffer. The page loads only the built interface. Window calls use `Answer` to keep a refusal intact across IPC.

On Mac and Linux, `data.ts` follows the checks in `crates/engine/src/place.rs` before the window opens its profile. It looks up each entry by the bytes of its name. Decoding a bad UTF-8 byte first could hide a link. If an engine the window started exits with an error before connecting, Jetto reports the failure and stops trying.

Each data folder has its own Chromium store in `webview/chromium` and its own instance lock. Chromium on the Mac runner opened a profile with a regular file named `SingletonLock`. Jetto checks first that this name is free or holds a link on Mac and Linux. Chromium can refuse the lock when the profile is unusable. Only when `window.lock` is also held does a second start end quietly. The Tauri window and setup use that file too. Windows opens it without sharing, macOS uses `O_EXLOCK`, and on Linux the system command `flock` locks the descriptor the window keeps. To recognise a live engine on btrfs, match the inode in `/proc/locks` and check the holder's open files. The device numbers can differ.

The engine starts while the page loads. The reader stops just after the version 2 hello until `attach`, even when the snapshot came in the same read. An engine can already be gone by then. The reader connects again after an end or a broken pipe. Only after the next snapshot does the new connection take requests, including any that have not been sent yet. Replies from 2^50 onward stay in the window. The last safe integer acknowledges a request for the browser.

Each pipe keeps the numbers of the page's unanswered requests. Once a write begins it may have arrived. A broken connection gives each remaining number one `engine_restarted` reply before the next snapshot. Only the user can retry. In the test a suspended parent could leave the dead engine's process id visible. The lock showed when it was safe to change the format marker.

The window checks both format markers. Only the engine changes them. While it copies the chats, `backing-up.txt` gives the counts and starts the 20 second wait over. A new `backup-needed.txt` ends the attempts with the reason and **Open data folder**. New means since this window started the engine, also when the page crashed meanwhile. An engine that can't start at all ends the first start with its reason. Once the window has had an engine it tries again every three seconds and says so after 20. It goes on trying while that message is open. A first start has no list to draw yet, so the message also shows the window with only its bar, or nothing would be there to close. After a reason that ends the window no page starts an engine again. The copy in `fixtures/tauri` came from the old window at `c2d56bd0`. The test reads its chats through the same bridge as the page.

When `format.json` names an older engine, the window asks it on a separate connection whether work, running programs or an automation due soon need it. Even when calm it must agree to `engine.stopForUpdate` and release its lock. A busy engine serves the page and gets another question after a minute. Closing that connection cancels the wait.

After the first three renderer crashes the window drops its pipe and loads the interface again after 0, 1 and 4 seconds. Each new page gets a snapshot and hears once why it came back. Four crashes of the main page in two minutes bring up `stopped.html` with no scripts or bridge. Its links work only from that page. Loading the interface by hand keeps the crash count. The interface has a button of its own for when it can't be drawn. That one reloads the page, so a navigation of the interface to itself is let through and every other one is refused. A crash during a load rejects `loadURL` just before Electron names the crash, so the window waits a second before it calls the page unreadable. The next load can hear that late word too and reject although its page is there, so `did-finish-load` decides. The picture that is taken before the first showing can fail in the same way, and then the next page shows the window. A page that comes back hears whether the window is in full screen. A history fragment on the interface itself must still let replies through. Closing the window flushes Chromium's draft store. After the window shows, unexpected main process errors leave only their time and a short description in `webview/window.log`. While it ends they leave nothing: the page can still send a word when its window is already gone, and a message about that would hold a Jetto that has no window.

The first start creates one hidden main window per profile. A normal start shows it after painting. A second normal start, Open Jetto and a Mac Dock reopen bring the same window back. A second `--tray` leaves it alone. New task and Settings use `jetto-go`. Closing the main window hides it and writes `closed.once` on the first close. On Linux `linux-tray.ts` asks the StatusNotifierWatcher for a host at startup and on every close. A watcher alone can have no panel. Without a host, Jetto asks the local X11 server who owns `_NET_SYSTEM_TRAY_S0`. Without either place for an icon, Close goes through Quit. Both kinds of start give the panel or X11 tray half a minute to appear. Creating an icon before the panel arrived left Electron using GTK, so the panel never got the icon. Only a quiet start brings the window forward when that wait ends.

The main process keeps a map by page number in `windows.ts`. Each chat opens at `jetto://app/?chat=<task>` in the same Chromium profile. The session serves files and previews once. Each page has its own checks, file dialogs, replies and crash count. Only the main connection starts the engine, counts waiting tasks and reports news. The other connections join the same engine. Two windows can use the same request number. The role assigned at creation decides which calls `contract.ts` lets through, even if a page changes its address. A window that has lost its page and waits for the next one hears nothing. Asking for the frame of such a page throws, so `tell` skips it, and the other windows still get the news and the question to save.

The preload reads the zoom before the page draws. That can be so early that the main process hasn't heard yet that the page is there, and then Chromium refuses that page the local storage. The page asks for it only once, so until its next load it had no drafts and no settings, and closing such a chat wiped its good draft. In four of 113 restarts with two chats, one of the three pages began like that. The preload now begins with `arrived`, a question that waits for its answer. It takes the same way as the news of the page, so the answer can only come after it. In 499 restarts since, no page was without its storage. On Windows it was five of 93 before and none of 122 since. Each restart in the placement test checks both message boxes and a shared value.

`chats.ts` keeps the Tauri list in `windows.json`. A quiet start waits until the main window opens to restore it. The command to put all chats back can return them straight to the sidebar before that first showing. Wayland leaves the saved X11 position and pin in the file. Each close asks the page to save and waits up to fifteen seconds. A failure brings the chat back. A second failure or a missing reply asks whether to close anyway. Each attempt and each question has its own number, so a late reply cannot close a window. Only the draft of that task goes back. The chat has then confirmed its save and is gone, so Jetto flushes Chromium's store at once, and again a quarter second later for what the main page wrote of it: without that a draft was lost, or a sent message came back into the box, when Jetto was killed within the next second. The main window gets the new list before the instruction to open it. A fourth crash of a chat returns it to the main window with the last saved draft. Quit asks every page and keeps the list for the next start.

Start at sign-in is off until chosen. `startup.ts` uses the same command as the Tauri window, the quoted program and `--tray`. The Windows Run value is `Jetto`. A pipe from `reg query` lost letters outside the system code page. The window now exports Run to a UTF-16 file in a new folder for temporary files, reads the value in the top key and removes the folder at once. The data folder would be the wrong place: the engine copies it into backups, and Run holds the commands of other programs. When the export fails but the key is there, or Windows doesn't answer in three seconds, nothing is changed and Settings says that it didn't work. Uninstall does the same before Chromium starts. An odd first byte in StartupApproved leaves it off until the user chooses it again. On Linux, the XDG entry is published by a hard link after checking the program, owners, permissions and every folder. Only an AppImage follows a move there. On a Mac, launchd starts the program in the bundle. A mounted disk image or a translocated app cannot opt in. A moved program can replace its old path only once the old copy has gone. `--uninstall` runs before Chromium takes the profile lock. Either test override, `JETTO_DATA` or `JETTO_POS`, puts the choice in `startup.txt`.

The window forwards the engine's JSON unchanged. It reads a snapshot or a batch with task or project changes once for the folders, the tray and notifications. A project change alone leaves the tray alone. `waiting.ts` keeps the names, ids and times of questions, failures and tasks ready for review, newest first. The page alone knows which answers have been read. A menu choice uses the task id, even for two equal titles. Windows takes a 32 pixel overlay for each window, because the main window can be in the tray while a chat stays in the taskbar. It forgets the one of a hidden window, so each window gets it again when it shows. A Mac puts the number in the Dock and beside a template image. Dash to Dock clears the count when its sender leaves the bus. On Linux, `bus.ts` opens one session connection at the first positive count, sends changes in order and keeps the connection even at zero. If it closes, the next change opens another. The Windows and Linux tray uses the first size in the taskbar set large enough for 16 scaled pixels. The circle and digits match the Tauri window, including the limit of 99 on the drawing.

The main connection also reads changes to agents and automations and the receipt `turn.done`. A quick answer can reach the window without an intervening Working state. The receipt can even arrive in an earlier batch. `news.ts` matches it by task, chat and sequence. The first snapshot gives the starting point. After a reconnect Jetto compares the new list with what it last saw. `history.ts` remembers each question, result and automation run before checking focus or mute. A replay can restore the words in silence. When the main page crashes, the main connection drops only the page listener. The tray, the notifications and their answers go on while the page comes back, and after the fourth crash while the plain page loads.

At each notice `windows.ts` checks which visible, unminimised window has focus. A chat in its own focused window speaks for itself. The main page gets `jetto-news` and groups what the user cannot see. `words.ts` gives a card and Windows XML the same text and buttons. Only a short, fully readable command gets Allow and Decline. A button counts once for the exact question on the current card. The tray, Dock and notification actions use the same window list. The main pipe sends an answer under a private request number from 2^50. The engine checks the question again.

`sounds.ts` saves each switch and its revision in `notification-sounds` through `save.ts`. A stale edit has to read again. A failed write keeps the profile quiet until a successful edit. The page requests one alert for a group of new messages. `play.ts` uses the current Notification.Default file through PowerShell on Windows, the system beep on a Mac and canberra-gtk-play, pw-play or paplay in that order on Linux. With `JETTO_POS` the test records the request and plays nothing.

An ordinary window sends the card to the desktop. The first close uses the same route once per data folder, marked by `closed.once`. Answering takes the question back. Quit asks the desktop to remove the remaining cards while the pages save their drafts. It gives the desktop at most a second. With `JETTO_POS` only `outside.txt` gets the XML and withdrawals.

On Windows `notify-win.ts` registers the name and icon for `dev.jetto.desktop`. Electron only clears a whole notification history on a Mac. On Windows PowerShell clears the toasts of this data folder at startup, before the first new one, in case the previous window crashed. Electron takes the Start menu shortcut name from the executable's ProductName and writes the program path under the activator's CLSID. The unpacked program has its own name and fixed CLSID so trying it leaves both entries of an installed copy alone. The group is `jetto-` and a hash of the data folder, so a second copy with its own data keeps its toasts. A task keeps its tag across questions. Electron routes a button by tag alone. Jetto checks the original arguments of the activation, including a fresh id for that toast, before looking up the answer in the main process. A toast that timed out can still be in Action Center.

On a Mac `notify-mac.ts` clears old notifications at startup and keeps each object alive until the card goes away. Chromium can miss a lock that happened before startup. Allow needs a clear unlocked reading of `IOConsoleLocked` from `ioreg` and the same question after that check. A locked Mac gets the question again in silence. If the reading fails, Jetto also opens the chat. A refusal, a pending decision and a failure all stay with Notification Center. Only a program outside an app bundle uses `osascript`.

On Linux `notify-linux.ts` opens its own session bus connection on demand. `bus.ts` reads one reply at a time and keeps signals in order, including a click in the same read as the number it names. After five seconds only the outstanding call expires. A late reply is recognised by its serial number and a late notification is withdrawn. The next question of that chat asks for a new number. Earlier buttons still work. A service can reuse another's numbers. Jetto sends to the current owner's unique name, takes clicks from it alone and forgets its numbers when the owner changes. It escapes the body for services that read markup and supplies a sound name or asks for silence. Without button support the card directs the reader to the chat. Without a service Jetto calls `notify-send`. Both plain programs take the title and body as separate arguments and get no buttons.

Each engine connection learns project and task folders before forwarding the list to the page. With no separate folder, a task uses `copies/<id>`. The page can name a relative file. `files.ts` checks every component, including the target of a Windows directory link before following it. For a picture it refuses every link below the root. The device and file number of the open handle must match the file at the checked real path. It reads through that handle. A picture is read to its end, because an agent can still be writing it. User files go through `disk.ts`: Electron's own `fs` takes an `.asar` archive for a folder. `pic://localhost/` serves pictures up to 25 MB, including SVG under a policy without scripts, and kept speech with a single byte range.

The isolated preload gets a dropped file's path from Chromium. A file made by the page has no such path. Pictures chosen or dropped get separate copies in `files`, even with the same name. The composer keeps pasted bytes through the engine. Paste in the text menu asks the window to do what Ctrl V does (`paste` of `window`). The page itself sees text and pictures on the clipboard. Of a copied file it sees nothing, or only its path as text. The test agent received the image parts after the originals were removed. Save as checks a picture again, writes a temporary file beside the chosen destination, syncs and closes it, then renames it. An occupied directory tests failure at this last step. The new file gets the rights that the user gives to any new file. Electron opens the choosers for files and folders in Downloads each time, so `picked.json` keeps the folder of the last choice of each kind.

`opening.ts` distinguishes a file for its usual program, a file for the plain text editor and an item to point at in its folder. Editor settings count by their real names. The page sees only editor ids and names. `editor-places.ts` looks in installation folders and absolute PATH entries on demand. Windows batch launchers receive quoted variables with delayed expansion off. Any other editor starts detached and without `windowsHide`: Node would hide its first window and end it together with Jetto. A middle click goes through the same website question as an ordinary click. Only HTTP, HTTPS and mail links can go outside.

The `doc:` handler gives the PDF viewer its own files from the archive. The interface sends the checked PDF over a message port. The media player asks for byte ranges, also on Linux. An explicit range gets at most 4 MiB. Chromium took the first 4 MiB of an open range for a whole recording and showed 8:44 for 20 minutes of sound. The handler now streams an open media range to the end in small pieces and closes the handle on cancellation. `site.ts` checks both the requested name and the real path below the page's folder before it reads the open handle.

A web page starts at `doc:`. Only Jetto's script may run there. It reads the original as text and removes connection hints and active content before showing it. **Run scripts** moves the page to `run:`. Each choice of scripts or internet gets a fresh random address. The window keeps the last 50. Each frame has an opaque origin. Its content policy and the window check what it may load and where it may go. The window refuses downloads. A visual in an answer runs without scripts.

A script that loops holds up its own renderer. The interface drops the frame when it stops answering. On Windows and Mac another page at the same site could then hang too, even with the debugger detached. Each scripted visit now has its own subdomain of `run://localhost/` so Chromium can give it a separate renderer. `files.mjs` checks typing, the next script's message and the colour it painted, and that the old process ended.

On Windows and Linux the build gets the dictionaries with Electron's downloader and pinned checksums. The profile's `Dictionaries` links to `resources/dictionaries` before the first window opens. The link can change on every AppImage start. Chromium gets the user's languages that it knows, first by the whole name and then by the language alone. A missing file can only be requested at a closed local port. The proxy in `spelling.mjs` sees no connection until the test gives a page permission to make one. A Mac uses system spelling. Each editable box gets one menu with up to five suggestions from the window. A replacement uses the same undo history as typing. Moving between a field and its menu keeps the edit open, including names that save on blur. An edit needs the same field in focus, also when the clipboard answers. Each spelling reply from Electron carries the click in page coordinates and the misspelt word. The menu checks both, so a late answer for another word in the same box stays out. A suggestion replaces just that word, keeping any spaces and punctuation selected with it.

The main frame of a Jetto window can use the clipboard. Only that frame can ask for audio, within 20 seconds of pressing the microphone, and only without `JETTO_POS`. A Mac checks the system answer too. The page counts input devices. The window asks about processor instructions only when the speech program is there. Windows saves the result with the processor name. The first PowerShell check can take longer than a registry query, so it runs in the background while the user can type.

One run belongs to a page and a number. Sound goes straight to the child in memory. A slow pipe waits for `drain` while the page keeps listening. After a write fails, the window drops further sound and reads any words left on stdout before reporting `broken`. Cancellation or a change of window still ends the run at once. Starting in another window ends the old run and tells its page why. The child also ends on reload, crash, close or quit. Hiding finishes the message in the draft. Models use a separate in-memory session. `model.ts` checks space, writes each block into a private `.part` file and checks length and SHA-256 before renaming. The tests use a local server, a made-up microphone and `pretend-dictation`.

The browser tab loads `apps/window/src/tab` on its first call. The engine supplies the project and folder of each task. A chat without a project reveals its folder with its first file. The open page keeps its forms and can then load that file. When a known folder or project changes or the task is deleted, even while Undo can bring it back, the main process revokes file access and closes the view before passing the change to the interface. The owning window can still put the old page away. Each task has a sandboxed `WebContentsView` without a preload. Its project has a separate session in `browser/chromium/<project>`. The window checks the destination of a navigation, redirect or new window. A press in the last second can open a site outside once. A project file, a redirect or a page acting on its own asks first.

Chromium loads a blank document before the debugger can intercept requests for `http://<task>.files.localhost/`. The window keeps that first document out of the history and its loading notices out of the interface. A blank document after Stop, an external redirect or a 204 ends the pending visit. The address stays editable and Load again retries the requested address. The session checks the task before interception and stops a missed request before its headers go out. The tab answers from the same checked handle as a preview in Files. Electron sets `devToolsWebContents` only after the tools load. Only the remote view created during `openDevTools` gets to load `devtools://devtools/`. Shared and service workers have debugger sessions of their own, which answer for their requests. A service worker waits at its start until its session intercepts. One left from an earlier view hung when the debugger attached during its start, and Chromium's own check for a newer service worker passes the debugger and fails. So a new view, and every visit or reload that the user asks for, first removes the service workers of its project files. The page registers them again. A shared worker that starts again after a reload would wait for the session of the one before, so that session ends with its worker. Workers wait like this only while the tab holds project files. The service worker of a website also belongs to the tabs of other chats, and with two debuggers waiting at its start it hung in both. A page that comes back leaves its old picture one second after its document is ready, although a file may still be on its way. `executeJavaScript` of `webContents` waits for the end of loading, so its scroll position goes through the main frame. Only the user gets the question about leaving a page with unsaved changes. A command from a menu, the address bar, the history buttons or a shortcut counts even while an agent works. Chromium asks before it reports the navigation. If the agent tries to leave, the form stays and the agent hears why the visit failed. Plain HTTP keeps its own redirects, form headers, event streams and WebSockets. The test waits for the first event before it sends the second.

The folder for an asset comes from the last committed document. Delaying the navigation notice in a trial made a project's first image get a 404. Checking the committed address lets that image use the folder Jetto chose while the old page keeps its own access. The picture test checks both response codes and saves two different pictures with the same name. On a busy computer even the committed address can be late: the `app.js` of a file that followed a website got a 404 in 5 of 300 visits on two or three processor cores. A request that arrives while another document is on its way waits for that document, for at most two seconds, and only then the folder is chosen. In 180 visits with the change one request had to wait and none failed.

The interface measures the four edges of the tab in physical pixels. The window converts each edge into display units. Before a menu covers the page, `capturePage` supplies its picture. The view stays alive but invisible until the menu closes. A page out of sight keeps its size in a window that has never been shown. Electron 45 only sets its dialog preference at creation. The tab wraps Electron's internal `-run-dialog` listener so a hidden page continues after `alert` and gets no for `confirm`. Visible pages keep Electron's dialog and repeated dialog protection. A site dialog suspends the response deadline. Electron can cancel the dialog without calling its answer callback, so Jetto waits for its promise to settle before checking the page again. The Print command, Ctrl P and a site's own `print()` all send trusted `beforeprint` and `afterprint` events. An isolated world uses them to suspend the same deadline until the dialog closes or the document changes. A wider layout could shorten the document and lose its scroll position. On return, a new view gets the panel size before its first navigation, just outside the window until the picture comes down. A view created invisible gave the first script a zero width and height. A view without a panel starts at 1280 by 800. Hiding a window that was visible stops captures there. After five minutes out of sight the view closes. A download with a chosen destination holds the view open. Its five minutes begin again when the transfer ends. An unanswered question leaves the clock alone. The next visit uses the address, scroll position and last picture saved under `browser/last`. The test changes the colour behind the menu and holds up a real request across a restart to see which picture is on screen.

The page gives Jetto its shortcuts through `before-input-event`. The test uses `sendInputEvent` because a key sent through DevTools skips that handler. The mouse side buttons step through the history on release. On X11 the window also receives an `app-command` on the press. Acting on both took two steps. On Windows the focused page accepts a standalone browser command, skipping the matching command in the same turn as a side button. The search bar takes a row above the native view. Chromium highlights the words and the interface shows the final count for the latest request. Finding a match moves focus to the document body. The page remembers the previous control in an isolated world. Escape and Close restore it in the visible page of the active window. The window checks its own focus because Chromium can receive the script before its focus event. Switching tasks leaves the keyboard with the new task.

On Windows and Linux a wheel gesture and its end can both request a zoom change in one turn. Those two requests count once. Chromium skips wheel zoom on a Mac, so Electron gets no `zoom-changed` event there. A listener in an isolated world sends just the direction of a trusted wheel gesture with Control or Command. The site cannot use that binding, and a wheel event from its own script has no effect.

The native context menu uses Chromium's editing operations and spelling suggestions. Its links follow the navigation rules. Choosing a picture permits one Save As dialog for its address in the current document. Electron 45.8.2 on Linux reported the site's origin even for a download the window started. The test waits for Chromium to finish the download and checks the saved bytes. On Windows the name of the first file can still be there just after deletion. The test waits for it to go before asking the site to try another download. The file must stay gone and the count of completed downloads must stay the same.

Each permission belongs to the current document of one tab. The session looks up its WebContents before it answers a check or asks a question. For one second after a mouse or key press in the visible page, its main frame can write to the clipboard or lock the pointer. A new document clears this permission, as does each click, edit or key down sent by the agent. Reading the clipboard still asks. Escape releases the pointer. Camera and microphone each need an answer, even when the site asks for both at once. On a Mac the system has the last word. Jetto cancels Bluetooth selection and refuses screen capture and other devices. When a page asks a question during an agent visit, the window first tells the panel which tab and address to show. The agent can keep using a page while a background request waits for sign-in. A sign-in that holds the main document also holds debugger commands. The agent hears the pending address and that only the user can answer. The visit has no picture. After sign-in the next read sees the page. The sign-in line shows the origin that asked. Pending HTTP challenges in that tab with the same origin, authentication scheme and realm share the answer. A wrong password lets the site ask again. Chromium keeps HTTP sign-ins in memory for the project until Quit or **Clear cookies**. Jetto writes no passwords to disk.

A site can open a file, save one or read a folder with the dialogs of `showOpenFilePicker`, `showSaveFilePicker` and `showDirectoryPicker`, or get them by a drop. Chromium asks about a folder before it hands it over, and one answer covers reading and changing it. About a file Electron 45.8.2 only makes a synchronous check with a path and an origin, without a WebContents, and it is the same after Save and after Open. By then Save has emptied the file. So the tab lets a site read every file that the user chose for it and write to an empty one, as soon as the user has pressed or dropped something in the document. A site can keep a file in its own storage, and without that rule it would read the file again at each start. With the same site in two chats, the tab in front asks. The first write to a file with contents is refused, the file stays whole, and the tab asks. After **Allow once** the next write goes through until the page loads again. Holding the check with a dialog would run a nested event loop inside Chromium's file code.

If the agent's first visit returns an attachment, the panel takes over the blank tab with its Save question. Loading it again would cancel the download. The agent hears that the user chooses where to save it. Chromium ends such a visit before it announces the download, on a busy Windows machine by more than the time that a page gets to settle, so a visit that ended on the blank page waits up to three seconds for it. The blank page has no picture to send. A small download can finish before Chromium pauses it. Each tab accepts one download at a time in a private directory under `browser/part`. **Save as** opens a dialog on the window that answered. The main process takes the destination only from that dialog. Jetto replaces a file only if it was there when the user chose it. A transfer across disks first makes one complete copy on the other disk. Jetto takes a free name with a hard link, trying numbered names on a collision. On a disk without hard links it reserves the name with an empty file and renames the complete download over it. A failed rename removes the empty file. The line shows the final name. A No, a new document or closing the tab's page removes the temporary files. Quit cancels transfers immediately and waits up to two seconds for local copies to close their files and remove temporary copies on the other disk. The first tab at the next start cleans the private directory after a crash.

Pointing uses the same two scripts as the Tauri window. The current main frame runs them in the page's own world so they can see how React made an element, even while the next visit waits for a server. The interface draws the pointer and notes on a picture. The window checks a suggested source file against the project. With no usable suggestion, it looks for one occurrence of the tag or its words in the HTML at that address. The test makes the generated JavaScript line differ from the original TypeScript line, so a missing source map shows up.

Electron's unresponsive event missed an infinite loop in a view. After input, navigation or a call, the tab asks the current main frame to evaluate `1` directly. The agent sends input by script. Each click, edit, key press and release starts the same check before the window waits for the script to answer. DevTools held that question while a new document waited for the server or for a sign-in. The old document could still count the seconds and take input. Asking the frame also catches a loop in that document during the wait. Chromium can answer before it dispatches the last click, so the tab checks again after 100 ms without further input. At most one evaluation waits per document. A new document gets a fresh check because a frame that went away can leave its last question unanswered. After five seconds the user can stop the renderer and start again. Close hides the warning. If the same check still waits when the user presses a key or mouse button in the page, comes back to the tab or starts another visit, the warning returns at once. A late answer clears it. A crash closes the view and leaves the interface and its draft alone.

When a chat changes windows, its page waits out of sight until the new panel gives its size. Its menu, keys and questions follow the chat. During a first visit the new window sees the pending address even while Chromium reports the blank document. Cancelling the visit leaves the blank view available for a retry. The new connection checks the task against the original project and folder on its first snapshot. The main window does that when the chat comes back, before the other window closes. A reload or crash of the interface also puts the view out of sight. The next interface takes it back without loading the site again. The test checks a value that only the first document knows.

The engine offers `page` to agents on Windows, Mac and Linux, both before Send and at task start. It reads the task's terminals itself. The newest window connection gets the other requests. A program started ahead can ask before the first batch names the folder of its new task. The window waits for that task on the same connection, uses the view of the window that owns the chat, and replies only on the original connection. Losing it stops a sequence after releasing the current key. Each request has its own ID. Until the last request ends, an outside link asks first and the view cannot rest. A press during that time cannot open an outside site afterwards. A local link that wants a new window opens in this tab after the user's click or **Open link** in the menu. Electron reports the user's press in the view. The agent's clicks, typing and keys in the document give no such press. A hidden view keeps drawing for another 20 seconds before the usual five minutes begin.

The tab runs the unchanged `agent.js` in an isolated world of the current document. The numbers of controls last until navigation. The same debugger that serves project files runs the script and replays console errors. To replay them the tab turns `Runtime` off and on. That takes away the binding that reports the wheel and the print dialog, so the tab adds it again. A call to a blocked renderer ends after 20 seconds. A missing picture can keep a document loading, so the script reads what is already there. The agent's JPEG uses quality 80 and at most 1568 pixels on the longer side. The first capture in a hidden window sometimes lost Chromium's drawing surface during navigation. The tab retries that failure once. The test checks two colours in the first picture and again after the agent uses the form.

Quit, the Dock and an update share the claim in `quitting.ts`. Until cancellation, both reconnect and attempts to retire an older engine wait. Each page answers a numbered request to save, before the engine is asked and again after its answer or the user's choice. A late answer from an earlier check cannot count. A message or attachment still being saved keeps the window open. When the store still refuses a file draft after a retry, the page sends only its file name, even if the chat is now in the trash. Quit names one such file and offers to keep the window open or quit without installing the update. A restart still waits for every save. After three seconds without an answer the user can leave the engine alone and quit anyway. Quit asks the connected engine. If the page is reconnecting after a crash and an engine still holds the lock, Quit opens a private pipe to it. The same five seconds cover waiting for the address, the greeting and the reply. A stop is sent once and cannot go to a replacement. `engine.stopForUpdate` checks for a running website as well as active work. Only a confirmed stop and a second successful save allow an update.

Some ends say nothing at all: a Wayland session whose compositor goes first (niri closes the connection, and GDK ends the program), a power cut, a killed window. Chromium holds writes of local storage back for five seconds, and for up to a minute when there are many, so the last sentences were lost. `enable-aggressive-domstorage-flushing` is Chromium's own switch for this. It writes one second after a change. With the 400 ms of the composer, a draft is safe after a second and a half.

The page listens for draft requests as soon as it connects. Waiting for the update controls lost a request during a quick restart. The composer can still have 400 ms of typing in memory when a signal comes. On the last check of Quit or a restart, `updates-last` stops input in each page before it saves and replies. Until input resumes, the page also ignores file drops from the window. Otherwise a page that has answered can take more letters while another waits for the database, and Jetto can leave without saving them. Leaving the box ends a composition. The page keeps the blur and focusout events from the interface so a half typed name in Files stays in the box. A `pagehide` saves what the interface holds back, such as the last 300 ms of typing in a file. If a save fails or an answer is missing, `updates-thaw` lets every remaining page take input again and restores focus before the question or message. The interface hears neither `focus` nor `focusin` when the box gets focus back, so the address bar keeps the cursor where it was instead of selecting the whole address. A page paused in a `pagehide` listener can hear that message before the listener returns, so it prepares to restore focus before sending `pagehide`.

Once Jetto has decided to leave, it asks once more with `updates-last` and allows one second for a missing reply. A page that already stopped taking input just answers again. This also covers a signal that came without the earlier checks. Hiding the windows would stop the typing too, but a page whose window goes in the middle of a drawing can stand still until the window is shown again (on X11: 7 of 20 on a display that draws without a graphics card, and up to a second in 2 of 48 on one with it). The reply can overtake what the page wrote just before, because the two reach the store by different ways: with an exit right after the reply, 5 of 300 ends under load lost the last letter. So Jetto waits another quarter second before the last flush, and 600 such ends lost nothing. Only `session-end` on Windows, which has done its own waiting, leaves at once. Linux shutdown takes the same route without a question. Before the first picture there is nothing to lose, so then both a signal and Quit end Jetto at once: Electron can hand a signal from the first tenths of a second to us as Quit. A Mac always brings the window back for a question. Without a window Electron shows it in a loop of its own that holds the main process, and then no signal or sign-out gets through. Electron looks for a `shutdown` listener just before it adds the first `powerMonitor` listener of any kind, so on Linux another one has to come first (`suspend`), or Jetto never hears of a shutdown. systemd-logind waits for Jetto only while that event is prevented. The tests announce it on a private system bus (`logind.py`), which also says how long it was held up. A signal can come while Quit waits for an answer, so each draft check waits on its own. A later check used to end the earlier one, and the last edit was lost. A Mac shutdown waits for one save and asks only about active work, with a 25-second deadline for the whole decision.

On Windows, `query-session-end` asks for the draft early. Electron can end the process as soon as `session-end` returns, before the reply runs on the main thread. Inside that last event Jetto gives the page half a second to save, calls `flushStorageData()` and gives Chromium's storage service another quarter second for the write. Both run independently of the main thread. The test types the final letter separately, sends the session messages and checks both storage and the composer after a restart.

Chromium can announce the first paint while the window still holds just a background. The preload restores zoom before layout and waits for the first usable screen, including a backup or an error. The window asks the compositor for one pixel before showing. On Wayland the compositor needs the window first. The page draws the first snapshot without waiting for an animation frame, and the window skips the capture there. The welcome screen asks about imports as soon as its script arrives. Waiting for React to reveal a suspended screen added about 300 ms.

On X11 even a painted page could show a light GTK rectangle first. The desktop recorder caught it where the callbacks missed it. The preload reports the theme choice with the bar. The main process keeps that choice in `Jetto.theme` in the Chromium profile and sets the GTK theme for initialisation. A system choice asks the desktop again: first GNOME's setting, then the portal, which knows it for the others. Without a portal Chromium takes GTK's colour for the system's. After the user's own choice that is the colour it started with, so `appearance.ts` says what the desktop wants when the user goes back to the system. Child programs inherit the user's GTK theme.

Windows refuses to replace a file that another program has open, and a virus scanner or a backup opens each new file for a moment. `save.ts` therefore tries again for up to two seconds, as the engine does in `crates/computer/src/files.rs`. With one try, a reader that looked ten times a second made about one save in 500 fail, without a word.

`screen.ts` keeps the Tauri form of `window.json`. Each display has its own scale and work area. The corner is in real pixels, the size in unscaled units. Windows includes the invisible resize border in the saved corner. The preload gives its position before showing so the window can account for the difference. A maximised window remembers its normal size. Full screen leaves that record alone. Wayland leaves the last X11 corner alone. On Xvfb the two ordinary programs took turns moving and resizing the same window across four launches. Each opened where the other one left it.

The desktop handles dragging and double click. The page takes the press back when a menu needs to close. The name of a chat stays with the page, because a double click edits it: there the preload follows the pointer and the main process moves the window. Chromium asks a Mac for the state of the button only when it handles a move. When it is a little late, the last move says that no button is pressed, and the release comes right after it. The preload took that move for the end, and about 1 in 90 quick drags stopped short. Now only the release or the next press ends a drag. On a fractional display scale Chromium gives back other numbers than it was asked for, so `screen.ts` takes a difference of up to two units for rounding. Without that the window wandered and grew with each start. Windows draws the three symbols on a transparent background, and in full screen none, so there the page draws its own. Only a dialog that covers the buttons dims them. They get every press on their place, so a dialog that would rise under them in a low window begins below them (`electron.css`). On a Mac the three buttons follow the height of the bar and the Edit menu supplies the text shortcuts. The page draws the Linux buttons. `clock.ts` reads the user's hour setting. `appicon.bin` keeps seven sizes for each of the two taskbar colours. Windows loads both system sizes from `Jetto.ico` in the profile. Changing the taskbar colour alone could leave Electron reporting the previous colour even after a restart. Jetto reads `SystemUsesLightTheme` at startup and on WM_SETTINGCHANGE. The Dock gets the large image with a transparent margin.

On 30 December 2026, five runs each on CachyOS gave medians of 581 ms and 396.4 MB with Electron, 710 ms and 281.6 MB with Tauri (1.41 times the memory). The ordinary unpacked build and `target/release/jetto` took turns on the same Xvfb display. Each used a new home and data folder, a cold engine, warm system caches and `--fake`. XTEST sent a key every 10 ms from the time the window appeared. Timing began at process launch and ended at the first matching glyph in the box. Ten seconds later the sum of Linux PSS covered the window, engine and all their helpers. These are first measurements on empty folders. See [the limits of this test](GAPS.md#the-unpacked-electron-window-30-december-2026).

At M2 the same test on a 1600 by 1000 X11 display with a 1360 by 860 window gave 393 ms and 401.29 MB (1.43 times Tauri). Alternating with a fresh copy of M1 gave M1 635 ms and 378.22 MB. M2 used 23.07 MB more in that session. An earlier series gave 402 ms and 395.15 MB for M2 against 659 ms and 373.80 MB for M1. On two virtual X11 displays M2 also kept the restored size when one went away, even while maximised.

At M3 on a private Xvfb display, five starts each in turn gave Electron 375 ms and 414.64 MB at the median. Its slowest start took 522 ms. Its median memory was 13.35 MB above the M2 reading. The Tauri build at `c2d56bd0` gave 4,287 ms and 349.89 MB with WebKit's DMA-BUF renderer disabled on Xvfb. This put Electron at 1.19 times Tauri in these runs and 1.47 times the earlier 281.59 MB baseline. The Tauri timings varied from 1,751 to 4,365 ms on this display.

At M4a five starts each in turn on a private Xvfb display with Openbox and stalonetray gave medians of 369.62 MB for Electron and 263.73 MB for Tauri, a ratio of 1.40. Both had a 1280 by 860 window and a new home and data folder for every start. The sum of PSS included the engine and helpers ten seconds after a character appeared. The Tauri reading also changed substantially from M3, so the difference between runs cannot tell us the cost of the tray.

At M9, after typing a misspelt English word, the median of five starts was 384.15 MB for Electron and 462.45 MB for Tauri in the same turns. The 1360 by 860 windows took turns with fresh homes and data folders on a private 1600 by 1000 Xvfb display without a window manager. Ten seconds after typing, PSS included the engine and all descendants. The new window stayed below 423 MB in all five runs. The old window's figure here is well above the earlier readings, so this comparison says little about the cost of spelling itself.

### The Electron downloads for Mac

`apps/window/build.ts` gives the app and its four helpers their Jetto names before it sets the Electron switches. [The Mac builder](../packaging/mac/README.md) adds speech and notices, checks the files against the inputs, then signs the libraries, programs and bundles from the inside out. A copy that resolves the framework's relative links changes the bundle. The tests compare the links again after unpacking the archive and mounting the image.

The launcher uses the bundled Electron framework. The engine and speech program still have to use system libraries alone. The three programs must run on macOS 13.3. That minimum in `Info.plist` lets macOS tell the user when their system is older, before Jetto starts.

### Finding a new version in Electron

The address and key in `apps/window/src/source.ts` are empty. When set, `copy.ts` recognises the Windows uninstaller, a Mac bundle, an AppImage containing this program, the outer script of a Linux archive or the exact program in dpkg's list. A read-only copy or a system package only tells. A Debian copy can ask for permission if the system tools are there and only root can change the program, `resources/app.asar` and their parents.

`updates.ts` sets one timer. It waits three minutes before asking `engine.calm` on the existing pipe, one minute after a busy or missing engine and an hour after no connection or a missing installer. These waits use elapsed time. A change to the date affects only the daily limit while the computer runs. The running clock can stop during sleep, so on resume the hourly retry goes by the date. Nothing is asked in the first minute after a resume: Wi-Fi needs some seconds to come back, and a check without it would cost an hour. In a simulated month of 45 minutes awake and 5 hours asleep, 1 of 26 checks got through before that. Ten resume events after 25 hours asleep lead to one new check. A check that is called off changes neither date, and `state.json` is flushed to the disk. Node turns delays above 2,147,483,647 ms into one millisecond, so longer waits take more than one timer in succession. A click goes ahead even with automatic checks off. In `update/state.json`, `looked` limits checks and `seen` is the time shown. A missing list changes only the first. A backup can link `state.json` without turning checks back on. The signed list and installer still have to be regular files with one link each.

The update session uses the system proxy, with no disk cache, cookies or user language. Electron 45 can close the writable side of a request before the response arrives. The response's end, an error or 30 seconds without data decides. Time spent writing a block to disk is left out. Only HTTPS redirects are followed, up to ten. The first line signs all bytes after it with ECDSA P-256. Only then does Jetto read the version, platform, name, size, SHA-256 and news. The list fits in 64 KiB. Jetto writes `coming.part` as it computes the sum, reads the file back before offering it, and checks the saved `ready.txt` and file again at startup. Cleanup leaves `state.json` and the verified pair, if any. Jetto writes and flushes the list asynchronously to a new file beside `ready.txt`, then checks for cancellation before renaming it. With a 1.5 second delay on this write, another call to the window took 3 ms instead of 1,481 ms on Linux. Running out of room while saving the list has the same message as running out during the download. On Windows, if another program holds the installer or the list open, Jetto retries the rename asynchronously every 20 ms for up to two seconds. The tests hold each file open in another process for 400 ms.

The pipe from Electron waits for each asynchronous write and releases the block's storage. A synchronous write held the window for 1,477 ms in a trial with a 1.5 second disk delay. With the pipe the same call took 2 ms. On Linux a download of 150,000,000 bytes raised main-process RSS by 75,538,432 bytes with an async iterator. The pipe keeps the original blocks separate and raised it by 6,742,016 bytes, from 209,448,960 to 216,190,976. The test samples every 5 ms and also reads the kernel's high-water mark. The signing and checking tests use a 160 MB package and read it in blocks.

### Agreeing to restart in Electron

Only the main window hears about updates. A separate chat answers a numbered draft check and gets an empty receipt. Returning the state with that receipt had let a chat read an offer even though it could not ask for one. Settings and the update dialog listen for changes within tasks. On Windows the sidebar had already shown the task as finished while the dialog still said **Restart when agents finish**.

`restart.ts` decides after `engine.calm` and a fresh answer from every page. A click accepts recent typing. Delayed and quiet restarts wait a minute after the last input. A browser tab has its own renderer, so the main process adds the time of the last user key in any tab to each draft check. It keeps no letters and ignores keys while an agent uses the page. A quiet one also waits for all saved drafts, websites, pending questions, downloads accepted in the browser tab and imminent work to clear. A missing answer or a save still in progress blocks all three. Only **Restart anyway** can stop a website. If a site appears while Jetto stops the engine, the question comes back.

`updates.ts` uses the check timer for a postponed restart every three seconds and for a quiet one after ten minutes hidden with no separate chat. Cancel invalidates even an answer still on its way. Quit and restart share one claim that holds off reconnects. The helper starts before the engine stops. If it agrees to wait, Jetto checks the drafts again. For a postponed or quiet restart it first asks with input still enabled, once when the new version is unpacked, which can take a minute, and again after the engine stopped. If the user has started typing by then, Jetto calls off the restart without ending a composition, the first time with the engine still running. A quiet restart also waits for a new unsent draft. Only then does Jetto freeze the pages for the last check. A late failed save calls off the helper, releases the claim and lets the engine return. Every check waits for file drafts in IndexedDB, including the last edit in a closing chat. A failed write gets one more try at each check, so a store that works again can keep the text without another keystroke. Saving or discarding a file clears its failed write, even if the failure arrives afterwards.

A quiet restart asks to reopen in the tray. Quit starts the helper without reopening only after a confirmed stop and two complete draft checks. It cancels a request for the daily list and uses the checked package on disk. Once another download has begun, installation waits. Signing out skips it. A Mac sign-out cancels a pending restart and takes its claim as soon as it is free. Waiting for the helper before taking the claim let the old engine start again. Staying signed in leaves the offer in place. Automatic installation needs checks on, a copy that needs no password and a day since a failed try. The test helper waits for the window to close its input pipe. It signals when it is ready so a slow start can be distinguished from an early refusal.

### Installing a new version on Windows

**Setup.** The Electron window checks the signed size and SHA-256 of the download again, checks for the uninstaller and starts setup hidden from the download folder. NSIS reads the rest of the command line after `/D=`, including spaces, so only the program name gets quotes. A click asks for `/R`, a quiet restart adds `/TRAY`, and Quit leaves both out. While the window holds its lock it can still call off setup if the engine or a draft prevents the restart. It allows two seconds from launch for an early refusal. The window reads `update/refused.txt` once. A failed installation defers another automatic attempt for a day.

**Files change in this order.**

1. Setup checks the destination and takes the locks. It saves itself as `update/mend.exe` before writing `.jetto-new/installing`. Setup and the window use `%LOCALAPPDATA%\Jetto\update` for the recovery program and lock even when `JETTO_DATA` selects another profile. A cut during extraction can leave that marker too. The record lists existing files, additions and obsolete names.
2. The unpacked `jetto.exe --version` has up to 60 seconds to report the expected version. On Windows its output reached the caller of setup instead of the pipe of NSIS. Only the staged copy writes its reply to `.jetto-new/.version`. A wrong or missing answer leaves the installation alone and gives the reason `starts`. The staged program moves to `.window` and a second name, `jetto.exe`, signals an unfinished swap to the Tauri window.
3. With the backups in `.jetto-old` complete, setup writes `!Jetto` in the user's Windows RunOnce key and flushes it to disk. A failed write or flush stops the update. After a successful flush, setup writes `.backed`, replaces the engine and the other files, then moves `.window` to `jetto.exe` last. If that move is still pending, repair restores the originals and removes additions. After it, repair retires obsolete files. Setup clears its matching RunOnce command before cleaning the backup and staging folders.
4. RunOnce invokes the saved setup with `/S /UPDATE /MEND /D=<folder>`. It only finishes the recorded work. With no marker, RunOnce leaves the engine alone. A click that reaches `/MEND /R` after recovery still opens the installed copy. If Jetto starts first, only the first instance of the profile asks for the same repair with `/R`. It releases the Chromium lock before starting setup and exits without taking `window.lock` or tidying downloads. A missing recovery program stops that start with a message. A start or a second repair with `/R` while setup holds `update/working.lock` leaves an open request and exits so Windows can replace the executable. Setup collects the request when it releases its lock. A tray start passes `/TRAY` or leaves `open-tray` instead of `open`. A foreground request takes precedence.
5. A failed restore stops the start. If the installed version is whole but another program holds a backup open, setup keeps the marker and starts Jetto with `--cleanup-pending`. That window skips repair. Once `.window` has moved, a start that finds the profile’s engine still running also skips repair so the user can answer an agent. Download cleanup keeps `mend.exe` while either recovery folder exists, even if the marker is unreadable. A second click shows that window. The next start after the window and engine have both closed tries cleanup again.

[The Windows test ledger](ledger-windows.md) follows the old update and migration trials step by step. The real package tests use two builds of the same checkout and compare the installation with both clean copies.

### Installing a new version on macOS and Linux

The first import in `main.ts` handles `--version`, `--finish-update` and the Debian installer before a profile, a display or the event loop is needed. The helper is the installed program, started separately through the outer AppImage or the archive's launcher on Linux. If someone installed the offered version or a newer one by hand while the old window was open, the helper waits for permission as usual and skips the exchange. Otherwise it checks the saved list again and matches the version and SHA-256 to the offer.

A second start waits up to two minutes while the helper holds `update/working.lock`, however old the saved attempt is. The computer may have slept. Clearing old downloads leaves the lock file alone. The Linux archive's launcher uses `flock` on a read-only descriptor before loading any libraries. Loading the old program just before the exchange once left Chromium looking for a missing `libffmpeg.so`. The launcher skips this wait for `--version` and `--finish-update`. A missing or unreadable file or a missing `flock` leaves the check to the window. The window also checks the lock on Mac and in the AppImage. If it had to wait, it starts from the installed path afresh when the lock comes free. A timeout ends the second start.

`swap.ts` checks the ancestors of the data folder by device and inode. An installation containing its own data stays in place. Someone may have copied only the launcher and `app/` into a folder with their own `LICENSE.txt`. For a Linux archive, `completeFolder` checks the directory types and requires the launcher, window, engine, application archive and both notices as regular files. Jetto checks the installed copy at detection, before preparation and again before the exchange. It checks the new copy by the same rule. The installed version knows its own list of top-level names. The package test compares that list with the actual archive. A later version can ship different names. The only extra entry allowed is a regular `.directory`. The helper copies Dolphin’s latest settings just before the exchange.

The helper makes a private folder beside the installation and checks the bytes there. It unpacks the whole archive or copies the AppImage with its original permissions. On a Mac it checks the identifier and minimum system version, clears quarantine in this copy and verifies the signature, including the nested programs. The new program has 60 seconds to print the exact version. A missing library must end this check without opening a dialog.

On a restart the engine keeps running until the helper is ready. On Quit the engine has stopped and both draft checks have passed, so the window can leave as soon as the helper holds the lock. The first reply has ten seconds at Quit and five minutes on a restart, which includes unpacking and checking the download. The helper needs both a byte of permission and the end of its input. Closing the pipe without that byte cancels the update. If the window has already gone when the helper sends its first reply, the helper keeps the download and leaves no refusal. Cancel closes the input and gives the helper two seconds to leave. If it stays, the window stops its whole process group, including tar or codesign, and waits up to two more seconds. A missing first reply also stops the group. These limits end when the window gives permission.

A folder or bundle changes places with its replacement in one system call through Perl. If that fails, the helper moves the old copy aside and puts it back if the second rename fails. An AppImage takes a single rename. Just before that the helper compares the device and inode of the installed copy with those from the start. If the user moved Jetto and something else stands there, or Jetto with another data folder put in its own update first, it refuses and leaves everything as it is. The profile stays in the data folder. A later start removes private leftovers older than ten minutes once their owner has gone. If both the old and new folders are still there, the replacement was interrupted. Cleanup preserves both, even if another program has taken the original name.

The Debian helper passes the signed list and package through standard input to the installed program under `pkexec`. [The release guide](RELEASE.md#the-deb-update-what-it-trusts) describes the independent checks by root. Only a click can ask for this permission.

The helper reopens the installed version after success or failure, in the tray for a quiet update and without reopening after Quit. On a Mac, `/usr/bin/open -n` asks Launch Services to open the bundle so the window and microphone permission belong to Jetto. A quiet start adds `--args --tray`. Only a test passes its settings through `--env`. A refusal is shown once. Its time stays with a saved offer so the next automatic try waits a day.

`packaging/test-self-update.mjs` starts two versions built from the same checkout with a temporary key. It compares the installed files, links and permissions, checks the engine's version in `format.json` and sends a draft from the first version in the second. After killing the helper it opens the installation at the original path. A page that has yet to show can report itself visible. The tray test therefore checks the native window's first show event.

### Light and fast

The [Window comparison](../.github/workflows/window-compare.yml) runs on request. It builds Tauri at `c2d56bd0` in its own worktree and Cargo target directory, including the interface and engine of that revision. Both builds use the release window and the pretend agent. Immediately after each Vite build, `node ui/test/window/compare.mjs --prepare <ui/dist>` adds the same small measuring script to that copy of the interface. This keeps the debugging port closed. Use a fresh Vite build for distribution.

With Python 3 and psutil installed, run `node ui/test/window/compare.mjs <Tauri release> <Electron folder>`. The table and `compare.tsv` give five starts of each program in turn and their medians. On a private Linux display, set `JETTO_COMPARE_DISPLAY=1` and use a session bus. A bare Xvfb server also needs xdotool and python-xlib. The Wayland test uses niri. A final `5` or `5000` selects one history. Add `--once` for a single pair, `--times` for five pairs without the idle measurements, or `--focus` on Xvfb for one pair with a blinking cursor. Each option writes its own file.

Each window gets a copy of the same chats and opens it once to finish indexing. The larger history has 20 projects and 5,000 tasks. Each has 12 to 60 events except one with 2,000.

Start ends when both the letter and the window are visible. The script inserts an `x` in the active editor, waits two animation frames and checks that the editor and the letter are there. A separate process watches for the launched program's window. It checks `IsWindowVisible` on Windows, the on-screen list from Core Graphics on macOS, the map state on Xvfb and window events from niri on Wayland. Once the observer has seen the window, the page checks that the letter is still visible and then clears it. Each start takes the later of `drawn_ms` and `shown_ms` before computing the median. A page can draw while its window is still hidden. With the first picture refused on Xvfb, Electron drew the letter at 325 ms and showed the window at 1,316 ms. The Mac figures below were measured before the page kept the letter. They are the later of two observations made apart from each other: the letter was drawn, and the window was visible.

A mouse press in Chromium gave the chat button focus before the click. Calling `click()` alone left focus in the editor that React removed. The script starts the clock before giving the button focus and clicking it. It waits for the chosen chat's final answer, waits two animation frames, then checks that the answer is visible. It discards the first round of five chats and takes the median of the next 20 clicks.

Memory includes the window, renderer, engine and helpers 30 seconds after launch. The counters are proportional set size on Linux, private working set on Windows and physical footprint on macOS. Processor use is the percentage of one core over 60 seconds after 30 seconds at rest, first without focus, then hidden in the tray. The test uses the window's ordinary hide action with its offscreen stand-in for the tray icon.

**31 December 2026, Linux.** The machine ran CachyOS with Linux 7.4.0-6-cachyos on an Intel Core Ultra 7 255HX with 20 logical processors and 14 GiB of memory. Xvfb drew in software at 1600 by 1000. The Wayland desktop used niri at 2560 by 1600, 165 Hz and 150% scale.

The times in the table come from separate runs of `--times` that began at one-minute loads of 0.36 on Xvfb and 1.61 on Wayland. Each time is the median of five alternating starts or five sets of 20 clicks. The memory and processor readings on Xvfb come from five pairs per history on separate displays, with the two histories staggered by one launch. On Wayland they come from one pair per history.

| Display | Tasks | Window | Start (ms) | Switch (ms) | Memory (MiB) | Open (%) | Tray (%) |
| --- | ---: | --- | ---: | ---: | ---: | ---: | ---: |
| Xvfb | 5 | Tauri | 477 | 32.00 | 317.37 | 0.083 | 0.083 |
| Xvfb | 5 | Electron | 315 | 33.00 | 343.46 | 0.216 | 0.116 |
| Xvfb | 5,000 | Tauri | 529 | 47.00 | 490.20 | 0.183 | 0.200 |
| Xvfb | 5,000 | Electron | 366 | 33.10 | 480.80 | 0.299 | 0.249 |
| Wayland | 5 | Tauri | 500 | 33.50 | 307.99 | 0.083 | 0.100 |
| Wayland | 5 | Electron | 562 | 35.60 | 375.21 | 0.183 | 0.100 |
| Wayland | 5,000 | Tauri | 608 | 46.50 | 479.25 | 0.133 | 0.083 |
| Wayland | 5,000 | Electron | 602 | 42.40 | 500.13 | 0.250 | 0.200 |

On Xvfb, Electron used 1.08 times Tauri's memory with five tasks and 0.98 times with 5,000. Switching took 1.00 ms longer with five tasks and 13.90 ms less with 5,000. The earlier runs that included the idle samples began at loads of 0.41 and 0.44. Those runs measured the editor alone. Tauri took 1,282 and 1,297 ms to draw the letter and Electron took 334 and 351 ms. Switching took 32.00 and 39.00 ms in Tauri and 33.10 and 33.80 ms in Electron.

On Wayland, Electron used 1.22 times Tauri's memory with five tasks and 1.04 times with 5,000. Switching took 2.10 ms longer with five tasks and 4.10 ms less with 5,000. On all ten Electron starts niri reported the window after the letter was drawn. The letter alone took 488 and 511 ms. Load rose to 5.38 during the larger history. One Tauri start took 7,622 ms and is included in the five readings.

In a separate Xvfb sample with five tasks and the cursor blinking in the focused editor, Tauri used 1.446% of one core and Electron 0.532%. The 0.5% limit applies with focus elsewhere and in the tray.

The main process reads the engine's list for folders, notifications and the tray, and sends the same JSON to the interface. With 5,000 chats on Linux, `performance.now()` around those steps gave a median of 10.16 ms in five starts. Parsing took 6.21 ms. A task absent from the previous list now supplies just its starting state to `News`. Only a task seen before needs the comparison that can produce a notification. The five starts then gave 9.60 ms for the whole list, including 6.20 ms for parsing.

On X11, hiding a window during a long script can leave Chromium waiting for a frame that the compositor has stopped drawing. The window asks the page to evaluate `void 0` on Hide. With no answer in half a second, it lets the compositor draw in the background for 100 ms. The window stays hidden. There is no check while the window sits idle.

On 31 December 2026 on Xvfb with software drawing, the test changed the page colour for six frames, then asked Jetto to close during a 300 ms script. It began with a fresh window for each first hide. Taking a picture with `stayHidden`, asking for a repaint and changing the size each left 18 of 20 pages waiting. With the same 30 attempts on both builds, 29 needed Show before the change. After the change, all 30 answered while hidden, including 29 that needed the extra frame. All 30 answered again and reported that they were hidden after background throttling came back on. The `lifetime` flow used to ask whether to quit without checking drafts when this happened. It quits without asking now and restores the draft on the next start.

The [Linux x64 AppImage](https://github.com/DingJWuyu/jetto/actions/runs/53005481766) was 156,146,168 bytes. These were the ten largest files after extraction, in decimal MB. The four dictionaries are part of Electron's offline spelling support. The spelling test also checks for both versions of the Ukrainian dictionary in Electron's archive. Chromium uses its own translations for native controls. The package had one copy of the Chromium notices, no source maps inside or outside `app.asar`, and no duplicate files over 2 MB.

| File | MB | File | MB |
| --- | ---: | --- | ---: |
| `jetto` | 235.67 | `tr-TR-4-0.bdic` | 9.64 |
| `jetto-engine` | 21.55 | `app.asar` | 8.20 |
| `resources.pak` | 13.43 | `de-DE-3-0.bdic` | 6.81 |
| `ko-3-0.bdic` | 11.48 | `el-GR-3-0.bdic` | 6.45 |
| `icudtl.dat` | 10.82 | `LICENSES.chromium.html` | 5.61 |

**31 December 2026, Windows.** Each pair used one Windows Server 2025 x64 machine with an AMD EPYC processor. The [final timings](https://github.com/DingJWuyu/jetto/actions/runs/53039677716) include native window visibility. Memory and processor use come from the [full comparison](https://github.com/DingJWuyu/jetto/actions/runs/53025986764) on the same processor models before the changes to chat switching. A small tool window held the keyboard during the open sample. Each number is the median of five runs.

| EPYC | Tasks | Window | Start (ms) | Switch (ms) | Memory (MiB) | Open (%) | Tray (%) |
| --- | ---: | --- | ---: | ---: | ---: | ---: | ---: |
| 9V74 | 5 | Tauri | 670 | 43.55 | 209.82 | 0.182 | 0.078 |
| 9V74 | 5 | Electron | 390 | 45.10 | 155.70 | 0.182 | 0.104 |
| 7763 | 5,000 | Tauri | 886 | 61.35 | 294.31 | 0.286 | 0.156 |
| 7763 | 5,000 | Electron | 595 | 62.05 | 240.29 | 0.312 | 0.104 |
| 9V45 | 5,000 | Tauri | 570 | 45.00 | | | |
| 9V45 | 5,000 | Electron | 383 | 46.45 | | | |

Electron used 0.74 and 0.82 times Tauri's private working set. The 9V45 ran only the timing test. Both windows switched in under 50 ms on the 9V74 and 9V45 in the final comparison. On the slower 7763 both took over 50 ms and were level within the variation of repeated runs. The gap was 0.70 ms (1.1%). The five Tauri medians ranged from 60.25 to 62.35 ms and Electron's from 61.75 to 64.85 ms.

These are the earlier switch times in milliseconds. Each pair ran on a separate machine.

| Run | EPYC | Tasks | Tauri | Electron |
| --- | --- | ---: | ---: | ---: |
| [Original](https://github.com/DingJWuyu/jetto/actions/runs/53025986764) | 9V74 | 5 | 43.20 | 45.00 |
| Original | 7763 | 5,000 | 57.00 | 62.85 |
| [First repeat](https://github.com/DingJWuyu/jetto/actions/runs/53034617489) | 9V74 | 5,000 | 46.40 | 57.60 |
| [Second repeat](https://github.com/DingJWuyu/jetto/actions/runs/53037288803) | 9V45 | 5,000 | 44.35 | 47.90 |
| Second repeat | 9V45 | 5,000 | 45.55 | 47.05 |
| [Remembered chat height](https://github.com/DingJWuyu/jetto/actions/runs/53038009394) | 9V74 | 5 | 45.05 | 45.70 |
| Remembered chat height | 9V74 | 5,000 | 47.30 | 49.85 |
| Remembered chat height | 9V74 | 5,000 | 47.90 | 49.40 |

The other machine in the first repeat ran out of time while Tauri indexed the chats. The comparison now gives this preparation eight minutes and still waits for every chat. The largest original differences on the 7763 came from the two longest chats. Across 20 returns to each, the 14-exchange chat took 59.15 ms in Tauri and 74.10 ms in Electron, and the 12-exchange chat took 60.55 and 78.60 ms. In the final comparison those pairs were 64.80 and 65.05 ms, and 64.70 and 64.50 ms.

The [timing by stage](https://github.com/DingJWuyu/jetto/actions/runs/53035266787) used a 1920 by 1080 desktop. Both windows fitted on it and used the Microsoft Basic Render Driver through Direct3D 11. WebView2 used Chromium 158 and Electron used 156. The table gives milliseconds since the click on the chat with 14 exchanges, before the two changes below. Each entry is a median over five first visits or 20 returns.

| Stage | Tauri first | Electron first | Tauri return | Electron return |
| --- | ---: | ---: | ---: | ---: |
| Click | 0 | 0 | 0 | 0 |
| Page requests the chat | 1.20 | 0.60 | Cached | Cached |
| Engine receives it | 6.27 | 1.31 | | |
| Reply reaches the window's main process | 12.58 | 13.11 | | |
| Reply reaches the page | 71.80 | 51.60 | | |
| Page finishes parsing | 72.60 | 51.70 | | |
| React first commits the chat | 82.20 | 60.60 | 37.80 | 44.95 |
| Last answer appears in the page | 110.30 | 138.40 | 50.80 | 71.45 |
| First animation frame | 121.00 | 140.50 | 62.45 | 78.55 |
| Second animation frame | 147.40 | 151.10 | 71.70 | 86.85 |

All 100 returns in each window used the chat cache. The engine sent only replies during these switches. On all 40 returns to the two longest chats each window drew 32 rows, measured 698 pixels of space instead of the initial guess of 600, then drew 34 rows. For the 14-exchange chat, the time between the two measurements of the rows was 11.60 ms in Tauri and 25.75 ms in Electron. The chat now remembers its last viewport height alongside the row heights. At the same size it starts with 34 rows. It measures again on each visit and resize.

[Timing the click itself](https://github.com/DingJWuyu/jetto/actions/runs/53038140007) showed that saving the sidebar position before each switch cost Electron 11.80 ms with five tasks and 12.80 ms with 5,000. Reading `scrollTop` after the button took focus forced a layout of the outgoing chat. The list notes its first visible row and how far into it you were only when React takes it off the page. It finds that row again once the heights there are measured, so a new text size in Settings keeps your place. Another open chat is brought into view instead, also when rows above it had another height than guessed. Seven views of a chat, including returns after resizing and scrolling, matched the earlier pictures pixel for pixel.

**31 December 2026, macOS.** The [comparison](https://github.com/DingJWuyu/jetto/actions/runs/53042969670) ran on one of GitHub's virtual Apple M1 machines with macOS 26. Each number is the median of five alternating pairs.

| Tasks | Window | Start (ms) | Switch (ms) | Memory (MiB) | Open (%) | Tray (%) |
| ---: | --- | ---: | ---: | ---: | ---: | ---: |
| 5 | Tauri | 3521 | 49.00 | 126.54 | 0.222 | 0.295 |
| 5 | Electron | 1589 | 33.60 | 171.69 | 0.304 | 0.126 |
| 5,000 | Tauri | 2699 | 66.00 | 306.23 | 0.337 | 0.505 |
| 5,000 | Electron | 1567 | 41.50 | 301.89 | 0.416 | 0.241 |

Electron used 1.36 times Tauri's physical footprint with five tasks and 0.99 times with 5,000. Neither window opened within one second there. While it was open, Electron went over 0.5% of a core in one of five samples with five tasks (0.580%) and in two of five with 5,000 (0.510 and 0.633%). In the tray one sample was over it (0.516%). The same run first took the times alone, while the machine was still busy at loads between 72 and 20: with five tasks Tauri started in 3,106 ms and switched in 69.00 ms, Electron in 1,479 and 48.50 ms. With 5,000 it was 3,559 and 97.50 ms against 2,703 and 83.25 ms.

Two earlier runs stopped because the counter could not find Tauri's WebKit processes. For Tauri it now checks the full executable name, launch time and [responsible process](https://www.qt.io/blog/the-curious-case-of-the-responsible-process), which it can share with its launcher. A missing WebContent process fails the sample.

## Desktop platform checks

### The interface in Electron's Chromium

`ui/test/edge.mjs` starts the Electron installed in `apps/window` with a temporary profile. The demo gets one hidden, sandboxed page. DevTools talks over two pipes. The tests give the page focus and draw off screen so keyboard shortcuts, timers and wheel input work. The native drawing surface covers a 1920 × 1080 desktop. At 800 pixels wide it received wheel events further right but the chat did not scroll. Emulated sizes change the viewport independently of the display so the clock appears at full screen and goes away in a small window.

Window runs the 164 click scripts in four groups on Windows and Linux. Each group also checks two eighths of the screens, with separate profiles. On a Mac both run when the workflow is started by hand. GitHub's Macs draw in software, and a few scripts that watch every frame fail there, other ones each time. [The last run of all 164](https://github.com/DingJWuyu/jetto/actions/runs/53047988015) had four red: `follow`, `subagents`, `frame` and `clash`. The last three passed in earlier runs, and so did every part of `follow`, but not all of them in one run. Checks calls the same workflow. The demo uses Ctrl for shortcuts, including on a Mac, where the driver also asks the text editor to select all on Ctrl+A. The packed window uses the keys of the system, a fresh data folder and a pretend agent for each flow. [The count and exceptions](parity.md#the-interface-whole) include the old WebKit and WebView2 drivers. The guide walk added G1 to G29, from the first task to upgrades and recovery.

On 31 December 2026, on Linux with Xvfb, Chrome 159 and Electron 45.8.2 (Chromium 156) drew the same demo build. For this comparison the two ran with the same starting clock, without emulated focus. The picture run took every screen of `sizes.mjs` at 480 × 400 dark and 1366 × 768 light, plus the three sets of looks. Both measured 682 layouts without an error. A script compared all 934 pairs. 817 were byte for byte the same. [The other 117 pictures](interface-pictures.tsv) list the changed pixels and the largest difference in any red, green or blue value. Looking at each changed area showed these differences.

- In 28 size pictures the caret blinked, the duration of a chat changed by a second, the charts and progress marks moved or the first suggestions were still appearing. Three Done screens put tasks created a few milliseconds apart in a different order. A fixed time and a wait for the suggestions removed the order and text differences. Two Storage and memory screens were scrolled differently behind the question or the new name. The test had scrolled to Rescued files while the page height was still changing. Scrolling after it settled gave four identical pictures.
- Six Plugins pictures differed by one or two colour values at the edges of the tabs. Fourteen sign-in pictures differed in the busy marks, the account rings and the shading as a panel opened. The 69 update pictures differed at the logo, progress marks, shadows or edges of letters. No control or text remained missing.

Typing in Search just after opening it from a draft lost the query in 3 of 200 parallel trials. The input event carried the letters. The examples under New task listened to every input during capture, which let a redraw put the previous value back before Search read the new one. They now listen to their own box. The active case of `palette-draft.mjs` kept both texts in 200 more trials with two browsers, and in 45 trials typing as soon as Search took focus.

Closing a separate chat blurs the current field to finish editing a name. If an unsent edit prevents the move, the field gets focus back unless the user has already moved it. `detached-close.mjs` caught Enter doing nothing after a refused move. `offline.mjs` caught a connection change between the first drawing of a chat and the start of its listener. React now checks the connection again when it subscribes. The 600 ms guard against answering a new card starts when the card appears. Starting it when the page loaded lost 15 of 15 early presses of Merge. With the change, all 15 worked and `second-press.mjs` still caught a double click after Undo.

The file preview test waits for a document, its fonts and a paint while scripts are off. It keeps listening for connections through the scripted page, including four seconds for asynchronous requests. This took 29.4 seconds on Linux, down from 41.1. The demo driver sends mouse input for a document in its own process straight to that frame. A click in the outer page reached only the frame element.

On Mac and Linux a file that arrives between listing the data folder and looking up a known name starts a fresh check of the whole folder, up to three listings. This also checks the exact spelling and the replacement itself. The test replaces `windows.json` after the first listing, first with a file and then with a link.

### Account folders and the login environment

Linux account folders use device and inode identity when both exist. An absolute Linux path keeps its trailing spaces. Migration checks the expected file and folder types for accounts, recovery and automations. **Finding programs there** (`crates/computer/src/login.rs`): from the Dock or a menu PATH is short, so the engine asks the user's shell once for its PATH (`computer::begin`), and again when its settings changed (`computer::refresh` looks at their times). Nobody waits but `computer::settle`, 5 seconds at most, and `agents::ready` before an agent is looked for or started. The PATH of our own process never changes: `computer::folders` gives the merged one, and `computer::equip` gives it to every program we start, so a new place that starts programs has to call that. The order is that of the shell, unless a terminal started Jetto. `keep_out` holds for all that is added. The manual packaging trials live in packaging/mac and packaging/linux.

## Starting an agent

The agent launcher creates a single command for each invocation. On macOS a recognised Node wrapper can use a resolved interpreter with the wrapper path as its first argument. Windows still uses the shared hidden process flags.

**It starts while the user types.** The first time you type in a chat, and every 20 seconds while you go on, the window sends `task.warm`. If the agent of that chat isn't running, its worker starts it (`crates/engine/src/task/ahead.rs`). No message goes, so nothing of a plan is used, and nothing shows it. Send then finds the agent there, or waits for that same start. It goes to sleep as usual when nothing is sent. Only opening a chat starts nothing.

**An agent that ends before it gets its message** is started again, because a single crash passes. After three in a row the task fails with a message, and Try again sends the message that still waits (`ended_early` in `task.rs`). Before that there was no end to it: the look at the files comes before the message, and an agent that ended during that look left nothing to show.

Nothing starts ahead for a chat that works, waits, has a problem, is merged, put away, archived or deleted, for an agent that is known to be signed out or missing, while a limit in money counts, or for agents through ACP: those can open a browser when they start. A start that fails says nothing and isn't tried again until the next message, which goes as if nobody had typed. A setting or model that changes during the start ends it, and one starts with the new choice.

New task does the same with `agent.warm` (`crates/engine/src/spare.rs`), only for a task that works in the project's folder. One agent at most is kept, for exactly the choices on screen. The task takes it when its own `Start` is equal in every part: folder, account, model, effort, setting, plugins and environment. Otherwise it's closed and the task starts its own. Another choice, 2 minutes without typing, or the end of the engine closes it too. A task with a second agent, a model for its helpers or a time doesn't ask for one.

Tests: `crates/engine/tests/whole/ahead.rs` and `ui/test/typing-starts.mjs`. `cargo test -p engine --test whole ahead::how -- --ignored --nocapture` says what it saves.

## Agents that stay up to date by themselves

Claude Code and Codex, on until the user turns it off in Settings > Agents (`agents-new.json`). `crates/engine/src/self_update.rs` decides, `updates.rs` does it, the same way as after a click on Update.

1. Two minutes after the engine starts, and then once a day, it asks `registry.npmjs.org` for the `latest` version (`connect::latest`, no key, nothing of the user). Also for who has the agent's own installer: both companies give out the same numbers there.
2. `agents::before::parts` says how the agent was installed: its own installer or npm. Anything else (WinGet, Homebrew, Scoop, pnpm, Yarn, Bun, Volta, a loose program) gives None, and then Settings only says that a newer one is out. So does an agent whose own settings turn updates off (`DISABLE_AUTOUPDATER`, `DISABLE_UPDATES`, `check_for_update_on_startup = false`).
3. It waits while a task with that agent works or asks, and while a program with its name runs on this computer (`outside.rs`), also one that sleeps in an open chat. The desktop apps don't count: they have a copy of their own. Then it looks every 5 minutes, and once when the last window closes.
4. The agent is copied whole to `before-update/<agent>` in the data folder, then its own command runs, 15 minutes at most. If the program doesn't say its version afterwards, or a failed command left a part away, the copy comes back. The folder is there only during an update, so one that is there when the engine starts is of an update that was cut off, and is settled before a task starts an agent.
5. A version that failed is tried again after a day. `Change::AgentsNew` tells the windows; `ui/src/agents-new.tsx` says a success once in the main window, and Settings shows a failure as one line.

**When Jetto is closed:** the engine stays about a minute after the last window, or as long as something works, and an update that began holds it until it's done. The system gets no task of its own, so uninstalling leaves nothing behind. Quit ends the engine at once.

A click on Update has the way back too when the installer is known. Tests: `crates/engine/tests/whole/self_update.rs` (`JETTO_FAKE_NEWEST` says the newest version, `JETTO_FAKE_INSTALL` makes the installer unknown), `before.rs`, `outside.rs` and `ui/test/agents-new.mjs`.

With real agents, only on a clean machine of GitHub and never in the normal checks: `packaging/test-agent-updates.mjs <engine> [npm|own|all]`. It installs older versions with the official commands and lets the engine update them with a short clock (`JETTO_AGENTS_EVERY`, in ms, only in a debug build of the engine): busy, updated, a broken new version, a download cut halfway, and the computer going off. It refuses to start anywhere else.

## What a new task starts with

A new task takes the agent from your last pick (`choice` in local storage), or else the first ready one. Its model is the one picked in the box; without that, the one set in Settings > Agents and models (`agent-models`), or else the agent's own default. Its effort comes the same way: the box, then Settings > Agents and models (`agent-efforts`, through `startEffort` in `ui/src/store.ts`), then High when the model has it. A project's own start (`project-starts`) comes before all of these. Settings > Agents and models shows the result on the row of each agent (`ui/src/set-start.tsx`, with helpers in `ui/src/start-of.ts`), kept out of the first script.

## Opening a terminal from the keyboard

On the first visit, the terminal panel focuses its Open button before the browser paints the panel. Enter then opens the terminal. The test checks focus when the button appears and verifies the keyboard shortcuts inside the simulated terminal.

## Local preview paths

For file URLs, the browser removes the query and fragment before decoding the filename. A number sign encoded as %23 stays part of that name. Page source hints still use URL syntax. Both paths use the same project and secret-file checks.

## Waiting for a restart

The restart prompt follows the engine’s task states, including a question in another window, a merge, running checks and project setup. The engine has the final say when the user clicks. While the user types, the updater refreshes the list of unfinished tasks so the sidebar can explain why it is still waiting.

## Drafts across windows

The editor separates readable attachment paths from damaged entries. It keeps the original list when saving the destination on open. The user can check the remaining files and confirm before sending or scheduling. The page annotation tool counts only readable paths. Pasted files are saved by the attachment module.

The main window subscribes to window changes before asking which chats are detached. A live list takes precedence over the startup reply, even if the reply arrives while the window code loads. A file read or save failure cancels a waiting send and any move already waiting for that chat. Page annotations enter the draft only when every picture and text file is saved.

If a different window replaces a scheduled draft, local edits can be recovered separately in New task. When writing recovery copies, Jetto applies the changes since the last successful save to the latest list on disk. Each new recovery copy has a stable ID. Each edit gets its own storage key before the shared list changes. Reopening also checks for keys missing from the list, so an overlapping write cannot hide a new copy. Removing a copy retires only the revision you saw. The previous list format stays readable. The recovery data loads with the editor. Each copy is one card (`recovery-card.tsx`, loaded only when a copy exists) that says what wasn't confirmed, where it was going and one next step. A first message stores its time and destination, so the card can look for a task whose title is its first line, created from a minute before. Found: Open task, and that chat shows a strip to discard the copy. Not found: Put back in the box, in front of what you typed since. Nothing is sent by itself. Discard has Undo. A follow-up remembers its task and can be added to it. When a copy can't be saved, the card says it is only in this window. The folder menus load on demand. The current choice stays visible when selecting a folder. A malformed attachment path gets a placeholder so the remaining text and files stay accessible.

While an ordinary first message waits for confirmation, Jetto saves the original text, follow-up and destination details in a temporary local record. On restart, the main window checks the text, file list, destination and scheduling state. If they match, it saves the original and file paths under Earlier draft before putting just the follow-up in the editor. A retry checks the send ID, original text and attachment paths before reusing a saved copy. If clearing an attachment fails, the editor tries to restore the previous draft before opening. Check whether the task started before sending again. A new task or different account takes priority. The editor loads this code on the first send or when it finds an interrupted send. Each first send gets its own send ID (`send` in `task.start` and `task.schedule`). The engine keeps it on the task (`Task::send`, part of data format 2, absent in older data), and the saved copy keeps it as its `id`, so the recovery card finds the task by ID, also after a rename. Copies and tasks without an ID still go by folder, agent, first words and time; a task with another send's ID never counts. A first send that got no answer because the engine restarted (`engine_restarted`, made by the window for every open request) is kept aside the same way, not put back in the box: the card says Still starting until the task is found or surely isn't there. A follow-up in a chat gets a "Not confirmed as sent" card instead; see Queued messages in GAPS.

## Subagent lists and saved pictures

Each task assigns planets in creation order. The overview keeps up to three planets in place as the row controls appear. Each planet describes its current step on hover and in the accessibility tree. Helpers waiting for an answer come first and omit the previous step. Clicking a planet opens the task. Adding a helper updates the colour choices and agent badges without walking the full history again. Reading a replacement list rebuilds both. A correction to the reported agent can remove a badge. The list and open helper chat also follow the display name for the reported model as the agent updates its model list.

The desktop asks Tauri for the local picture origin. Windows uses http://pic.localhost and WebKit uses pic://localhost. The path validator encodes each part once. The image policy allows those origins only for images. The answer names our own page as the only one that may read what is in a picture, which copying needs.

**Pictures in an answer** (`ui/src/answerpic.tsx`): `![chart](chart.png)` shows when `answerpath.ts` finds the path below the task's folder, and `picture` in `apps/desktop/src/files.rs` judges it again. A path that leaves the folder, another computer, a device such as `COM1.png` or anything behind a link or junction gives nothing. Links are refused before the file is opened, because opening one to another computer already tells it. A picture from the internet stays a link. An SVG is only ever drawn in an `<img>`, with a policy that allows no program and no address. Copy and Save as (`picdo.ts`) are in the large view and the right click. `save_picture` takes the address of the picture and asks for the place itself.

**Files to use that were made in a project** (`ui/src/made.tsx`): PDFs, documents, sheets, presentations, pictures, sound and video get Open and Save as under the last answer that changed them. Code, Markdown, web pages and what tools keep in folders such as `.next/` get none. A picture that the answer shows gets none either. One that the agent sent into its answer is another file, so there the cards compare what is in them. Git leaves ignored files out of the list, so a PDF in an ignored folder has no card.

**Every kind of file beside the chat** (`preview.tsx` chooses, `see.tsx` has the list and what the viewers share). Each viewer comes in a file of its own the first time it's needed:

| Kind | Viewer | How it's kept apart |
| --- | --- | --- |
| Picture | `picview.tsx`, and `viewer.tsx` for a large one. Zoom, wheel, drag and keys are in `zoom.tsx` | An `<img>` runs nothing |
| PDF | `pdfview.tsx`, with PDF.js in the frame `pdf/frame.html` | A frame with `sandbox="allow-scripts"`: no origin, no way out. The window reads the bytes (`see_file`) and hands them over a port. The part of PDF.js that runs scripts of a PDF isn't in the app |
| Web page | `pageview.tsx` | The same kind of frame. Its rules are `apps/desktop/src/see/policy.txt`, filled in by `see.rs` |
| Sound, film | `playview.tsx`, our own buttons on a `<video>` | The web view plays it. `see.rs` gives it in parts of 4 MB. Linux gets it as a whole, because WebKitGTK doesn't play from our own address |
| Word, Excel, PowerPoint, CSV | `docview.tsx`, from `task.document` | Read by the second program with limits (`look.rs`), which gets the opened file and not its path |

- **The address `doc`** (`http://doc.localhost` on Windows, `doc://localhost` on WebKit) has the frame of a PDF, web pages and films. A web page whose scripts run stands at `run` instead (Windows only), so that a script that never ends can’t hold up anything else. The page of the app may only frame those addresses, so a page that sends itself elsewhere goes nowhere, and `pageview.tsx` closes it. A web page stands at an address with a word nobody can guess; what the user allowed belongs to that word, so a page can't give itself more by going to another address.
- **A frame can't use commands**, by three things that each hold without the others. *No key*: Tauri means its start scripts for the main frame only, but wry 0.58 gives them to every frame on Windows (`with_initialization_script_for_main_only` says so), and one of them holds the key. So `build.rs` makes that script from Tauri's own files with a condition around it, and `main.rs` hands it over with `invoke_system`; our own `SNAP` has the same condition. A frame still has `__TAURI_INTERNALS__`, without the key and without a way to send. *No origin*: Tauri refuses a command without one. This has to stay, because Tauri counts every address we register, so `doc.localhost` and `run.localhost` too, as our own page. *The rules*: `connect-src` never has the address for commands. A new start script of ours or of a plugin runs in frames as well, so it needs the same condition. The one of the opener plugin is off for that reason: it took the click on a link before `see/page.js`.
- **Web pages begin without scripts and without the internet.** Our own small script (`see/page.js`) goes first and tells what was held back, and the line above the page offers exactly that. Nothing it says is trusted: with scripts on, a link always asks first. Scripts only run where a frame has a program of its own (WebView2). WebKit runs it together with the app, so there the button opens the browser.
- **Only a page fills the frame.** `see/page.js` stops every link, also one whose address it can't read, and everything that isn't HTML comes with `Content-Disposition: attachment`: as a part of a page that means nothing, as a page of its own it isn't shown. A web page with scripts that sends more than 200 messages in a second is closed, and only the answer to a question of ours shows that it still works.
- **Another version of a PDF gets a new frame**, at the place where you were (`Place` in `pdf/said.ts`).
- **When something writes the open file again**, the engine says so (`task.file.watch`, `useFileAt` in `tree.ts`), and every viewer reads it anew. A file that isn't open is watched by nobody.
- **`frame-src`, `media-src` and the rules of `doc` belong together.** `ui/test/see.mjs` reads the real rules from these files and tries to get out in Edge.
- The frame of a PDF is built apart (`ui/pdfframe.ts`), because a page without an origin can't load modules.

**What Open does** (`opening` in `files.rs`): sound and video play in the program that belongs to them, when what is in the file isn't a program or a list for a player. The last ending decides, so `song.mp3.exe` and `song.mp3.lnk` are only shown in their folder. So is a zip: opening one runs nothing, but a program inside it would start with one more click and without the question that Windows asks about downloads.

Pictures that the user didn't give come as `Body::Pictures`: from a tool or tool server, in an answer over ACP, or made by Jetto itself. `crates/agents/src/picture.rs` finds them in every shape, and `Out::Pictures` hands them to the engine. `crates/engine/src/picture.rs` looks at the bytes (PNG, JPEG, GIF or WebP, at most 25 MB and 40 million dots; what they're said to be doesn't count) and saves them in `files/<id>/`, as for what the user pasted. They go with the last chat that shows them. An address is never followed, and the chat says why a picture isn't shown. Something new that makes pictures calls `picture::keep` and adds the event: `step` for one of a step, none for one in the answer. The window draws both in `ui/src/shots.tsx`. `picsOf` in `ui/src/pictures.tsx` names those of one step or row, and `allPictures` in `answerpic.tsx` puts all of a chat in order for the viewer.

## Review: comments, Run it and the keys

In these notes and in the code "Review" is the page with the changes (`review.tsx`). People don't meet that word for it: the way there is called **Read the changes**, and an agent that looks at them is **Get a second opinion**. "Review" stays where GitHub uses it, and for a planned message you look at before it goes. Searching for "review" (Ctrl K, or `/review` in the box) finds both.

Line comments that are not sent yet collect under the files in Review (`Tray` in `review.tsx`). One click on Send back sends them as one message with `task.send`: each comment starts with its file and line, and the code there when it is short. "See the message" shows that text before it goes. While the agent is busy the message waits for the end of its step, as before. Run it (`review-run.tsx`) shows only when the task has something to open: a program it started with an address, the last page of its browser, or an HTML file it changed. It opens that in the browser next to the chat, else in your own browser. Its picture is the last one the task's browser kept (`page.last`). Discard goes through the same Delete window and Undo as the sidebar. In Review J and K go to the next and previous file, N and P to the next and previous change, Shift N to the next comment. These are in the shortcut list and can be changed there.

## Overview rows

Each task row shows its state, the agent's logo, the lines added and taken away, and the time. Pointing at a row or reaching it with the keyboard shows what you can do: Answer when it asks something, Read the changes when it changed files, Merge when it is ready, Try again when it failed, and Open. Merge from Overview reads the files of the task first (`task.files`) and merges that state, with the same 10 seconds to undo. A conflict opens the chat, and a missing Git name opens Review. The buttons are in their own column, so the row keeps its size and place when they show. With less room they show as icons.

## Drafts during startup and restart

The waiting box accepts follow-up text while a new task starts. It keeps that text for the next turn. If another window takes over the task, New task holds a separate recovery copy. Closing a detached window waits for a queued edit to be saved or cancelled. A file read can finish after the account, model or project changes. The composer checks the current destination before sending and holds a late attachment separately if its original destination has changed.

Once the engine accepts a task, the waiting box saves further typing against the new chat ID. The New task box is then free to send another task while the first chat loads. A separate text key protects a follow-up when writing its normal key fails. A successful save retires the extra copy. If neither key accepts the transfer, keep the existing saved text and warn before the user sends again.

Search checks for a draft before starting a task from a query. Overview and New task share an editor key. When an Overview send is still waiting, writing a second task keeps the earlier text and files in a separate recovery copy. A late reply cannot change the screen after another navigation request.

Overview and chat use the same scheduled message labels. One deadline wakes the filtered Overview list. Due reviews move Scheduled above In progress and suppress the all-clear. A clock marks automatic delivery still waiting. A yellow question mark means the user must review.

Scheduled drafts pair the saved text and time with their project, account, model and work location. Review checks that pair again on confirmation, including when the delay was removed. When storage refuses to replace a scheduled message, the retry remembers which saved revision it is replacing. A new task does not inherit the previous time. An optional helper model also has to match the currently advertised version and capabilities.

A new-task draft stores the permission choice shown in its editor. If a folder changes with a saved attachment, the agent and account stay with the file. A missing account or model choice requires review. The stored permission choice and folder default are compared so a folder move cannot grant extra access to an attached draft.

The edit and close dialogs check the pull again before opening GitHub. Cancelling or receiving a conflicting account, repository or pull update invalidates an outstanding lookup even if the old values return.

Pull review drafts include the project, repository, GitHub login and pull number. Replies also include the original comment ID. Older local text is available on request in a read-only area. A late successful post checks the saved copy and any edits made while posting before clearing it.

The composer can load independently of the history rows. A failed history import offers a retry without replacing the editor. Settings displays a loading status until its selected page arrives.

On Windows the tray and updater share one quit decision. The main and detached windows confirm draft saves before the engine stops and again before exiting. While quitting, a stopped engine waits to reconnect until cancellation. The desktop discards expired internal calls before writing to a new engine. A page that cannot answer can be closed explicitly without updating.

## Mac package notices

The Mac bundle builder and checker accept `--reviewed` to collect locked runtime dependencies for the architectures in the desktop and engine. Both commands use offline Cargo metadata and check the reviewed Rust and interface inventory. The objc2 workspace notice and linked MIT terms are pinned for the reviewed versions. A basic bundle without this flag is for local testing only.

## Linux package notices

[The Electron packages](../packaging/linux/README.md) take the whole Linux folder from `build.ts`. The licence generator follows Linux dependencies from the engine and speech program. Electron and Chromium bring their own notices. The Deb and RPM put a root-owned `chrome-sandbox` with mode 4755 beside `/opt/jetto/jetto`. The RPM excludes the private `libffmpeg.so` from its requirements because it supplies that library itself.

In the archive, both the menu and sign-in command run `Jetto/jetto`. That script starts `Jetto/app/jetto` in the same process. Sign-in checks the permissions of both files. In the AppImage, `AppRun` stays up while its own engine runs. The test quits during a turn, finishes the turn without a window and checks that the mount disappears after the engine stops.

Using 256 KiB blocks in the AppImage brought the median time to type and copy back the first letter from 1,340 ms with 1 MiB blocks to 895 ms. Each run on a private X11 display on CachyOS used fresh data and the pretend agent. The five starts after one warm-up took 895, 881, 866, 942 and 913 ms. The smaller blocks added 5.64 MB to the download. With the spelling dictionaries the downloads are 156.2 MB for the AppImage, 128.4 MB for the `.deb`, 124.6 MB for the `.rpm` and 124.3 MB for the archive, against a limit of 160 MB (30 December 2026).

The Tauri packager reads the exact dependency versions and licences from the reviewed build graph. When the dlopen2, dlopen2_derive or libappindicator-sys archive lacks its workspace licence files, the packager checks the package name, version and licence before including the matching files from packaging/attribution. A missing file, changed text or unknown version stops packaging. Run `python3 -B -E -s -S packaging/linux/test_package.py` to exercise the notice output with temporary inputs.

### Sandbox permission for a portable Linux copy

On Ubuntu 24.04, Chromium needs permission to create a user namespace before the window can open. Both launchers use `portable.sh`. They pass `--no-sandbox` and `JETTO_SANDBOX=blocked` together only when the kernel restricts user namespaces, the copy lacks its AppArmor file and it has no root-owned mode 4755 helper. Electron can report a sandboxed preload even then. The main process also reports whether the browser is available when the preload first calls it. With protection off, `can.browser` and `can.scripts` are false and the main process refuses both the browser and a file with scripts.

Electron rejects a line break in the path to `app.asar` before the window code runs. The launcher explains how to move that copy. A quotation mark or line break in the path for AppArmor also gets directions before Jetto asks for a password.

After the first show, `sandbox.ts` keeps the answer for this path in `webview/chromium/sandbox.json`. A refusal stands. If Linux blocks a copy that had permission, Jetto asks again. **Settings**, **Privacy** can ask again through `allow_sandbox`. After **Allow**, `pkexec` passes a rule for just the AppImage or `Jetto/app/jetto` to AppArmor. The script saves the rule only after the parser accepts it. **Restart now** goes through the usual Quit checks.

Electron's own relauncher failed to reopen a mounted AppImage in the test. A system shell outside that mount now waits for its pipe from the old window to close, then runs the permanent launcher. Replacing a file or folder at the same path keeps permission. Moving it gives it a new name in AppArmor.

Jetto leaves these rules in place. To remove one, quit Jetto and its engine. Set `path` to the original absolute path, including the file name. For the archive use the executable inside `app`. Check that the printed rule names that exact copy.

```sh
path='/absolute/path/to/Jetto.AppImage'
hash=$(printf '%s' "$path" | sha256sum | cut -c1-8)
file=/etc/apparmor.d/dev.jetto.$hash
cat -- "$file"
```

When the path matches, unload that rule and remove its file.

```sh
sudo /usr/sbin/apparmor_parser -R "$file" && sudo rm -- "$file"
```

## Windows beta builds

Projects require Git 2.45.1 or newer, or an older one from 2.43 on that has the security update of May 2024, such as the updated Git of Ubuntu 24.04 (it still says 2.43.0). 2.43 is where `git merge-tree` learned `-X`. The update brought `GIT_NO_LAZY_FETCH`, which keeps Git in a partial clone from contacting a remote, and with it from starting a program that the folder names. The version doesn’t show it, so `stays_offline` in `crates/git/src/run.rs` asks Git itself, with a small partial clone of our own whose remote can’t be reached. A Git that fails this is refused as a whole; nothing is checked per project, so a folder can’t change the answer later. `packaging/linux/older-git.sh` tests all of this in containers with the distribution’s own Git. The first matching Git on the search path determines the result. Agent discovery skips clearly broken Windows executables and allows app execution aliases. The setup prompts link to Git and Codex CLI installation instructions. The desktop chat client alone does not confirm that the CLI is available.

The interface uses the system math font for formulas. The Vite build excludes Temml’s font file. After a production build, `node ui/test/math-font.mjs ui/dist` checks the assets and styles. The package check also verifies that licence texts are available for the Windows distribution. See [Third-party notices](../THIRD_PARTY.md) and the [release guide](RELEASE.md).

```
window (React in Tauri)  <->  engine  <->  agents  <->  claude, codex
                                |
                          store, git
```

| Folder | Responsibility |
| --- | --- |
| `crates/protocol` | Messages and events. Generates `ui/src/protocol.ts`. |
| `crates/agents` | Launches agents and translates their messages. |
| `crates/store` | Chat files, event history and search index. |
| `crates/git` | Project copies, snapshots, diffs and merges. |
| `crates/github` | GitHub requests through the user’s `gh` client. |
| `crates/old` | Reads existing Claude Code and Codex chats for import. |
| `crates/computer` | Shared file operations and program discovery. |
| `crates/engine` | Tasks, permissions, queues and communication with the window. |
| `apps/desktop` | Tauri window, engine startup and system tray. |
| `ui` | React interface. |

Read [Known limitations](GAPS.md) before relying on recovery or automatic approvals. Run Jetto as a standard user. A task copy helps separate changes, but programs can still use the permissions available to your account.

## Rules for all code

- Keep the implementation simple and dependencies small.
- Comments say why, in simple English, only where the code can't.
- Rename and save files of ours only with `computer::rename` and `computer::save`, and read them with `computer::load`. Windows refuses a
  rename while a virus scanner or OneDrive has the file open, so these wait for that. A broken file is put aside, never written over.
- Find programs only with `computer::find` and `computer::git`. They know what was installed after Jetto started, and never give a
  program out of a project, a copy or the folder of a chat (`computer::keep_out`).
- Return a `protocol::Problem` with a clear message. Remove sensitive details before displaying or saving diagnostics. Handle errors from files, processes, agents and the pipe.
- Keep failures local to each task. Save completed messages before acknowledging them.
- Network activity includes agent requests, enabled integrations, browser requests and optional update checks. Review the services you enable.
- Keep sign-in credentials out of messages, logs and fixtures.
- Isolate platform-specific code with `cfg`. Windows is the primary target.
- CI checks formatting, Clippy and workspace tests. Use temporary projects and simulated services. Exclude live accounts, private chat histories and personal Git settings from tests.

## The functions between the crates

The examples below show the main interfaces. Consult the corresponding Rust types and the generated TypeScript declarations for the full definitions.

### agents

```rust
pub struct Start {
    pub cwd: PathBuf,
    pub setting: Setting,
    pub model: Option<String>,
    pub effort: Option<Effort>,
    /// The agent's own number of a chat that goes on.
    pub resume: Option<String>,
    /// With `resume`: what the agent said in the last turn, as saved. What its own chat lacks is told to it again.
    pub said: Vec<String>,
    pub env: Vec<(String, String)>,
}
pub enum In {
    Send { id: Id, text: String, files: Vec<PathBuf>, when: When },
    /// Taken back before the agent read it. Answered with `Out::Dropped` if that worked.
    Drop { id: Id },
    Allow { ask: Id },
    Deny { ask: Id, why: String },
    /// For choices and plans.
    Answer { ask: Id, given: Vec<Given> },
    Set { setting: Option<Setting>, model: Option<String>, effort: Option<Effort> },
    /// Ends the turn and every program it started. Messages that weren't read yet come back as `Out::Dropped`.
    Stop,
    /// Ends one subagent and those it started.
    StopHelper { helper: Id },
    Close,
}
pub enum Out {
    /// Save this number. It's needed to go on after a crash.
    Session { id: String },
    Body { helper: Option<Id>, body: Body },
    Delta { id: Id, kind: DeltaKind, add: String },
    /// An agent can request permission before a step. See ACP below for provider differences.
    /// The adapter classifies the location. The engine applies the permission policy.
    /// `also`: the other files of the same edit. One answer counts for all of them, so judge and show each.
    Step { ask: Id, helper: Option<Id>, step: Step, place: Place, also: Vec<(Step, Place)> },
    /// A choice or a plan.
    Ask { ask: Id, helper: Option<Id>, question: Question },
    /// A message reached the agent.
    Read { id: Id },
    Dropped { id: Id },
    /// The process is gone. Nothing comes after this.
    Gone { problem: Option<Problem> },
}
/// Where the file of a step really is, judged for exactly the path the agent uses, after links.
pub enum Place {
    Inside,
    /// In a `.git` of the copy, also through a link or as `git~1`.
    Git,
    Outside,
    /// We can't tell, or it isn't a file: commands, websites, tools. Then ask.
    Unknown,
}
pub struct Session { pub tx: UnboundedSender<In>, pub rx: UnboundedReceiver<Out> }
pub async fn start(kind: AgentKind, how: Start) -> Result<Session, Problem>;
/// Which agents there are. Never starts a conversation.
pub async fn check() -> Vec<AgentInfo>;
/// For paths that don't come from an agent, such as a file the window opens. Written exactly as it will be used, from
/// `top` or whole. Never touches anything outside `top`. An empty path is Unknown.
pub fn place(top: &Path, file: &str) -> Place;
/// `NUL`, `nul.txt`, `COM1`: a name that Windows can make a device of.
pub fn is_device(name: &str) -> bool;
```

For steps that request permission, the adapter waits for the engine’s decision. A missing answer does not grant approval. Agent support varies. See [Known limitations](GAPS.md).

What the engine can count on:

- The adapter never sends `message.user`, `question.asked`, `question.answered`, `setting.changed` or `snapshot`. Those are the engine's.
- `step.started` comes after Allow. A refused step only gets `step.done` with `ok: false` and the reason as `output`. `step.id` stays the same from `Out::Step` on.
- `step.done` has the WHOLE output in `output` and nothing in `full`. The engine shortens it and calls `put_output`.
- `turn.done` has empty `lines`. The engine fills them in from Git.
- An ask that can't be answered anymore is followed by `Body::Expired { question: ask }`. A late answer does nothing, and the engine says so to the window that sent it.
- A question may wait for hours. What the agent gave up itself gets `Body::Expired` at once, and then `step.done` with `ok: false` and why, without a `step.started`. The window shows that as "Didn't change ..., not done" and never as a step that worked or failed.
- `question.id` in `Out::Ask` is the same as `ask`. A plan has one part, the plan itself is its `line` (Markdown). The answer `start` begins, text asks for a change. Send `Set { setting }` before that answer, otherwise it goes on as Ask me.
- `Step::file` is a path from the top of the project, with `/`; the top itself is `.`. A file outside the project is the whole, real path, also when a link leads there. **No file means that nobody can tell** (a network path, a device, a pattern with `..`): then ask. Commands, websites and tools never have a file.
- Nothing outside the project is opened before the answer, not even to look whether it exists. So the diff of a file outside only shows the new text.
- A new setting counts right away. Claude takes a new effort right away and a new model from the next turn; Codex takes both with the next message. Neither can do that earlier.
- `Out::Gone` while a turn is open means that the turn ended there. No `turn.failed` comes before it.
- `When::Now` ends the running step and its programs, and goes on in the same turn.
- Plan first refuses every step that isn't reading or web by itself. Those never arrive as `Out::Step`.
- A plan of Claude comes from its answer. Claude Code only takes a plan from a file of its own: it drops one in the input of `ExitPlanMode`, or refuses it (from 2.1.352). So our note asks for the plan as an answer, with `ExitPlanMode` right after it. Later Claude Code puts its plan file in the question by itself, of any age, also over a newer plan in the input, and then it says nothing of that plan. So `Chat::plan_now` takes the newest: a plan that the model streamed as input of that same step (`plan_raw`), a file that Claude just wrote, or everything Claude said since its last step that anybody sees (`said_since`). A whole text that is newer than the file goes back to Claude once, so that the file gets the new plan. If it doesn't, both show. A few words after an older plan show together with it, and so does a plan in the input next to another one in the file that Claude just wrote. What shows is what Start approves: when it isn't what the file says, it goes along as `plan` in the answer, and Claude Code saves it in its file. Jetto never reads that file. A few words alone show with Ask for the plan again beside Start. With nothing at all there is no Start.
- `Step::title` of a command is exactly the command. `Step::why` is only what the agent says. `Step::more` is ours: every other input, in plain words where we can ("Goes on in the background."), otherwise as `name: value`, also inputs we don't know.
- An edit of a notebook shows each cell as `# [kind] id` with its text, before and after, also for deleting a cell.
- Files in `In::Send` are sent by us, named: text up to 256 KB and pictures up to 5 MB whole, of anything else only the name. Claude itself attaches nothing, also not for `@path`.
- The to-do list is `Body::Todo`, always whole. `TodoWrite` tells it whole. `TaskCreate`, `TaskUpdate` and `TaskList` tell changes, so `old::Tasks` keeps the list, and a chat that goes on reads it from Claude's own file. Since 2.1.268 Claude Code only has these tools by default for Opus 4.7, Sonnet 4.6, Haiku 4.5 and older models. With a newer model there is no list, unless `CLAUDE_CODE_ENABLE_TODO_TOOLS=1` is set.
- Claude doesn't start when `CLAUDE.md`, `.claude`, its rules, or a file they import leads out of the copy through a link. The problem names that path in `detail`.
- Programs that a turn started end before `turn.done`. Helpers in the background go on, and each of their steps asks.

**Agents through ACP (Agent Client Protocol).** OpenCode, and any other that the user adds in Settings, Agents and models. Version 1 of the protocol, read from `agent-client-protocol-schema` 1.25.0 and `@agentclientprotocol/sdk` 2.15.0, tried with OpenCode 1.19.6. Claude Code and Codex keep their own connections.
- [Experimental presets](guide/agents.md) fill editable fields. Only confirming **Add it** saves and starts the chosen command. The demo test `ui/test/agent-presets.mjs` checks the commands without launching those programs.
- Known agents: `crates/agents/src/acp/known.rs` lists 35 with program, words, `AsksFirst` (yes, unconfirmed or no), install line, sign-in hint, link, `Speaks` and, for Muse Code, VT Code and Aider, environment values for that program only. `agents.known` (reply `Known`) looks for each program on PATH like `own::find` and starts nothing; with `--fake` it finds nothing. The window asks again whenever the list of agents changes and offers what is found with **Turn on**, which is `agent.add` with that command. `known::of(command)` gives `AcpInfo.preset` (for the logo in `ui/src/agent-brands.ts`, loaded lazily by `BrandLogo` in the kit). All 35 have their maker's logo, sources in `THIRD_PARTY.md`; a drawing with a gradient writes `$` in its names, and `BrandLogo` makes them unique per logo. Codex shows the OpenAI mark in the text colour.
- A custom agent's first check needs a valid chat ID. A failed check clears its ready status. Removing an agent reserves its identity so another command under the same name cannot inherit the old chats. During the same engine run, Undo restores the original ID and enabled state for the same name and command.
- `AgentKind` is `opencode` or `acp:<id>`, `AgentInfo.acp` has the name, the command, on or off and what is wrong. Calls: `agent.switch`, `agent.add`, `agent.remove`. Kept in `agents.json` (`crates/engine/src/own_agents.rs`). Nothing of an agent that is off is started; OpenCode begins off.
- Code: `crates/agents/src/acp.rs` (start and look), `acp/talk.rs` (the conversation), `acp/serve.rs` (what the agent asks of us), `acp/steps.rs` (its tool calls as steps), `acp/term.rs` (its commands, run by us), `acp/tools.rs`, `acp/harmless.rs` (which commands only look), `acp/own.rs` (the command, without a shell), `acp/opencode.rs` (its rules and models).
- Files and commands that the agent asks of us happen after the yes, by Jetto itself. A step that the agent does itself goes when its `session/request_permission` has a yes. Only `allow_once` is ever answered, never "always".
- OpenCode gets our rules through `OPENCODE_PERMISSION`: everything asks, also when the user's own settings allow it. Its rules for the project and its helpers (`task`) are off. The project's AGENTS.md or CLAUDE.md is sent as a note instead.
- Some added agents do not ask before every step. In that case `asks_first` is false and the model menu warns the user. `asks_first` is true for OpenCode and for a known agent whose makers say it asks, until it completes an edit, or a command that isn't clearly only a look, without any question while Ask me or Automatic is on (`Talk::unasked`): then a note goes in the chat once, and `agents.json` keeps `unasked` for it at once: `agents::saw_unasked` calls the hook that `Engine::open` sets (`agents::on_unasked`), which saves it and sets `asks_first` to false in the hub. With Ask me and Automatic, `Talk::choose` leaves a mode whose id or name says it skips questions (yolo, auto, bypass, full, accept, allow, skip, trust, never, brave, danger) for the first of default, ask, approve, manual, normal, smart_approve. This fails closed (`Talk::fails_open`, checked in `next` before any message goes): when the agent stays in such a mode because it has no mode that asks, or it refused the switch of its mode, nothing is sent. The turn ends with a problem that suggests Full access or another agent, and the agent counts as `unasked`. Many agents run `ls` and the like by a list of their own. Such a command is shown and doesn't count (`acp/harmless.rs`): only `ls`, `dir`, `cat`, `type`, `head`, `tail`, `wc`, `grep`, `echo`, `pwd` and `whoami`, with known letters behind `-` and plain names inside the project. Nothing is parsed: any other sign, option, input or program counts as a step without asking, also `git status` and `find`, because settings or options of those can start a program. codex-acp's mode `read-only` isn't chosen for Ask me: it asks before edits, but runs commands in its sandbox without asking. Agents without modes, OpenCode (asked to ask in its environment) and agents in a mode that asks go on as before. The words are a heuristic: a mode that skips questions under another name isn't recognised. Models told the older way (`models.availableModels`, `session/set_model`) become one more choice with the id `\0model`. `crates/engine/src/task/cover.rs` prepares backups of eligible files and treats the turn as a command. Undo coverage depends on the files and where changes occur.
- The protocol has no message for a busy agent: later messages wait for the end of the turn, and "now" stops the turn first.
- Aider (`Speaks::Aider`, `acp/aider.rs`) has no ACP. `acp::begin` gives it a `Ran` without a process of its own (`Proc::Inside`): a task that answers ACP over an in-memory pipe, so `Talk` treats it like any agent. `initialize` runs `aider --version`; each `session/prompt` runs `aider --message-file <temp> --chat-history-file %TEMP%\jetto-aider\<chat>.chat.md` with `aider::FLAGS` (no commits, no terminal input, nothing online unasked) in its own `Job`; `session/cancel` ends that job. `session/load` works while the history file is there. Output is read per line: the banner and the token counts are dropped, `Applied edit to X` becomes a finished edit, and a question (a partial line ending in `]: `) is answered on stdin: edits of files outside its chat and new files go through `session/request_permission`, `Add file to the chat?` and lint fixes are yes, all else no. `AsksFirst::No`.
- With `--fake` the recording plays OpenCode, but an agent that was added really runs. Tests: `crates/agents/examples/pretend-acp.rs` and `pretend-aider.rs` (`cargo build -p agents --example pretend-acp --example pretend-aider` first; `acp/aider_tests.rs`; `--yolo`, `--old-models`, the word `env`), `acp/tests.rs`, `acp/known.rs`, `crates/engine/tests/whole/own_agents.rs`, `ui/test/agents.mjs`, `ui/test/agent-found.mjs`, `ui/test/approval-copy.mjs`. The real OpenCode: `acp/opencode_tests.rs`, ignored. Demo: `?full&opencode`, `&ownagent`, `&ownbad`, `&noopencode`, `&manymodels`, `&knownagent`, `&nofound`.
- In the window `world.agents` leaves out what is off; `world.all` has them all, for Settings.

**An errand beside the chat** (not the question on the side, which is a copy of the chat: see below). `crates/engine/src/errand.rs`: a click of the user asks an agent one thing in a session of its own, which ends with the answer. It starts in Ask me, and the engine answers for the user: files of the task's place may be read (not those that can hold keys), everything else is refused. So only agents that ask before each step can do it. One at a time for a task, `task.aside.stop` ends it, and the engine doesn't stop for an update while it runs. It counts for the user's own limits on use. The chat gets a quiet line, and the use as well when it was the agent and the account of the task.
- **AI review**, for people "Get a second opinion": `task.review` sends the diffs (values of `.env` files taken out, files that can hold keys left out) and what the user asked, and wants JSON back. `findings` reads it, also with words around it; one broken entry makes it no list, and then the window shows the answer itself (`AiReview::text`). The last one per task is in memory (`task.review.read`), the window keeps it with what you did with each (`ui/src/ai-review.ts`, `ai-review-list.tsx`). Fix this and Fix all are ordinary messages to the agent of the task. The test agent knows the question by `agents::REVIEW`. Tests: `tests/whole/errand.rs`, `ui/test/ai-review.mjs`, `ui/test/ai-review-click.mjs` (demo: `?nolist`, `?fine`, `?slowlook`).

- **The text of a commit:** `task.commit.draft` makes one from the chat, without an agent. `task.commit.write` (Write it for me in the Commit window) asks the agent of the task, with the changes that commit would have and with its lowest effort. It may not even read files. Your own text comes back with one click, and closing the window stops it. The test agent knows it by `agents::COMMIT`.

**Searching the web (Codex).** `crates/agents/src/codex_search.rs`. OpenAI's own computers search, so no hook comes before it and nobody can be asked. So the setting decides, when Codex starts: Full access `web_search="live"`, Automatic `"cached"` (only what OpenAI saved of the web, because opening a live address asks in Automatic), Ask me and Plan first `"disabled"`. A stricter setting stops a running turn for a moment and goes on in a new process; a freer one gives the next message to a new process. A search comes in the chat as a `web` step once it's over, with what it looked for. A search while it is off ends Codex, as with every step that wasn't asked.

**One edit of several files (Codex).** One patch is one `Out::Step` with the other files in `also`. `crates/engine/src/many.rs` makes one question of it: `question.step` is the first file and `question.steps` has all of them (empty for anything else, and missing in old chats; the window uses `stepsOf` in `ui/src/plain.ts`). Each file is judged by itself: one refused file refuses the edit, and one that asks makes the whole edit ask, with that file named. A check of the risk must look at every file too. After Allow each file has a `step.started` and a `step.done` of its own. A notification never offers Allow for such an edit.

**Why Codex waits for an answer.** Newer models write a small script for their steps, and Codex tells the model after 10 seconds that the script still runs. The model then looked for another way. No setting changes that time. So for a step from a script (its id starts with `exec-`) codex.rs sends `thread/increment_elicitation` before we ask and `thread/decrement_elicitation` after the answer: in between, Codex tells the model nothing. Both are experimental calls of the app server. The advice at the start of a chat says the same in words. If the model ends its script anyway, Codex ends the hook without a word to us. The hook therefore sends its process number, and alive.rs looks twice a second whether it still runs. Claude Code has no such time limit, and says itself when it gives a question up.

**A question of a tool's own server (MCP).** `crates/agents/src/form.rs` makes a normal choice of it, for both agents: one part for each value, or one part with the address of a page to open. Each part says which tool asks. The answers `decline` (no to all of it, the window then skips the other parts), `skip` and `open-page` only exist there; an agent can't make them. A value that doesn't fit is asked again, only that one. Only `https://` pages, and the window opens them, after the whole address was shown. What can't be shown is declined, and the chat says so. Such an answer can't be taken back.

**Servers that don't answer.** Both agents try again by themselves, for minutes. From the second try on that gives `connection.waiting`. Only Claude says when it tries again. Signed out ends the turn early. Without a network Codex never ends it: older versions give up by themselves after about a minute, newer ones wait for the network and go on where they were. Claude ends at its 8th try.

**What the agents say besides their answer.** In `chat_told.rs` (Claude) and `codex_told.rs` (Codex), each with its tests in `chat_tests_told.rs` and `codex_tests_told.rs`: warnings as a quiet line (`Body::Note`), once per chat and only while a turn is open, and for every known reason to stop or not to start one plain sentence with what to do. What nobody can act on is left out.
- **A chat counts as lost only when the agent says that it's gone.** Then all of it is sent again, which costs a lot. Open in another program, archived, or a Codex that can't read it now is something else, and says so.
- **Summing up:** `context.compacting` when it begins, `context.compacted` after it. For Codex the message `/compact` becomes `thread/compact/start`. Claude's own summary of a chat that nobody uses is off (`idleCompaction` in `settings()` of `claude.rs`).
- **Claude hears our own name:** `NAME` in `claude.rs`, for `CLAUDE_CODE_ENTRYPOINT`. It isn't documented, so it may do nothing from any version on. Never another program's name.
- **An API key beside a plan:** `crates/agents/src/key.rs` leaves `ANTHROPIC_API_KEY` out for Claude while there is a plan and the user didn't choose the key. The choice is `agent.key`, kept in `agent-key.json` (`crates/engine/src/key.rs`), and `AgentInfo.key` tells the window. With `ANTHROPIC_BASE_URL` set the key is left as it is. Its value is never looked at.
- **An old version:** `OLDEST` in `crates/agents/src/lib.rs` is what the tests with the real programs ran against. `AgentInfo.old` has the program's own command to update. Jetto only runs it after a click on Update and a window that shows the command (`agent.update`, `ui/src/agent-update.tsx`). `crates/engine/src/updates.rs` refuses another text than it knows, and refuses while a task, a review or a commit text uses that agent. First it closes the programs of quiet chats of that agent (`TaskRest`), because Windows can't replace one that runs. A message that comes meanwhile waits in `start_agent`. `crates/agents/src/update.rs` runs it hidden through the shell, because the small `.cmd` of npm knows how the agent was installed and the real program doesn't. Then the version is read again: the same version counts as not updated, whatever the command says. Tests: `tests/whole/updates.rs` with `JETTO_FAKE_OLD`, which makes the pretend Claude old until that line wrote `updated` in the data folder. Demo `?oldagent&updates`, `&badupdate`. Window: `ui/src/pays.tsx` (the line above the box and the row in Settings), `paysay.ts` (whether there is something to say), `ui/test/pays.mjs`; demo `?full&key`, `&keyonly`, `&oldagent`.
- **What each turn used, Claude:** the growth of `modelUsage`, because `usage` leaves out what helpers used.
- Codex 0.175 and later restrict command-line settings. Check the supported configuration interface when changing the adapter.

**Claude status updates.** `noteOf` in `rows.ts` selects a short note before a step. `Busy` in `chat.tsx` displays it above the message box until the next note, answer or end of turn. The transcript keeps it folded. Agent versions vary in how they label these notes.

**An answer taken back (Undo within 6 s).** Neither Claude nor Codex can answer a question again once the answer went out. So the engine does this:
- It sends `In::Stop`. The agent ends its own turn, and the program that the answer started ends with it.
- The engine records file contents before permitted edits and checks the resulting files before undoing them. If a later change is detected, it leaves that file alone. External effects of commands may persist.
- It opens the same question again. Our turn stays open, so no `turn.stopped` and no new `turn.started` appear in the chat.
- It sends the new answer as one message of the user. That message says that it replaces the earlier one and what was put back. It holds only numbers and our own words, nothing the agent wrote.
- The tests `an_answer_given_again_comes_as_one_message`, against the real programs and the pretend API, show what each one gets:
  - **Claude**, in the same chat: the step gets a `tool_result` that it was rejected, then "[Request interrupted by user for tool use]", then our message. All three are in one user message.
  - **Codex**, in the same thread: the step gets a `function_call_output` with "aborted by user", then a `<turn_aborted>` note, then our message, as a new turn.

The fake agent: `JETTO_FAKE=fix|question|plan|fail|crash|subagents|fifty` picks a recording, otherwise a word in the first message does, otherwise `fix`. `JETTO_FAKE_SPEED=20` plays it 20 times faster. Both also work in `Start::env`. `fixtures/shop` is a small project that fits the recordings. Other folders work too, then the files are made. With `--fake` the test agent offers two models, `fake` (no efforts) and `fake-effort` (Low to Max), and a pretend plan. `JETTO_FAKE_LIMITS="5 hours=100@2m;Week=30"` steers that plan: a name, how much is used and, after `@`, when it starts again (`90s`, `2m`, `3h`; a bare number is minutes). While a limit is at 100, every turn of the test agent ends as a used-up plan (`plan_limit`) until that time.

### store

On startup the store applies each line of `list.jsonl` as it reads it. A temporary map points each task ID to its position. Updating a task preserves its position. Removing it shifts later positions, and recreating it adds it to the end. The map is dropped before compaction. Unknown rows survive compaction.

A task that began at another branch (`Task::from`) or runs on another computer (`Task::spot`) is saved as a row of its own kind: `placed`, and `drop_placed` when it goes. Jetto 0.1.1 has neither field and would merge such a task into the wrong branch. It keeps rows that it doesn't know and doesn't show the task. `store::placed` decides, and all other tasks are saved as before. 0.1.1 also removes attachments of tasks that it doesn't know, unless their list of owners has an empty line, so `files::hold` adds one at the start and at the end of the engine. A new field that an older version may not lose belongs in `placed` too.

The engine starts without opening any chat file. `Store::tasks_now` takes the number of each task's last event from the index, or from `list.jsonl` for a chat the index doesn't know, and remembers those chats as unchecked. On Windows opening a file can take a few milliseconds, so reading 5,000 chats took longer than everything else at the start together. Tasks that go on by themselves after a restart (busy, queued, moving, scheduled, half-done handoffs and returns) are checked before the engine is ready. `Engine::check_chats` checks the rest on up to four threads of low priority, newest first, starting two seconds after the start, and publishes a corrected number only when it differs. For a chat the index knew, a check whose file stayed closed only compares the file's length with the length the index had at the start, without waiting for the index; opening or writing a chat file drops that length. Opening a chat or starting its worker checks that chat first. A check holds the chat's lock while it publishes, so a newer number from a worker can't be overwritten. `Store::listed` gives the tasks without their numbers, for cleaning up and the resources panel. `Store::tasks` still reads every chat and is left for tests.

When the chat index is empty, `Store::tasks` reads fewer than 128 chats directly. Larger collections use four readers, rising to eight on Windows for at least 1,024 chats. A four-file queue feeds one database writer. Missing files and incomplete lines still go through the per-chat recovery path. Search (`words.db`) looks at the size of a chat file before it opens it.

At most `OPEN_CHATS` (64) chat files stay open. When another one opens, the file used longest ago is closed, unless that chat is in use at that moment; the next read or write opens it again and goes on in order. `Store::close` closes one at once: the worker of a deleted or archived task does that when it ends. A soak test before this found one more open file per chat ever opened, also for deleted tasks.

The worker of a task that is deleted or archived ends once nothing of it runs or waits (no job, agent, program, queued call or timer), and only when the task and its extra in the hub are what it has. The next call starts a new one from that, as after a restart. `task.delete` replies once the task is saved as deleted; the snapshot for Undo follows in the background. If the engine ends first there is no snapshot line, as when the snapshot fails: the copy stays for 30 days.

`engine.stop` ends the process within about a second. Before the end the engine waits for jobs counted by `engine::job` (`blocking`, and every job of a task worker from the moment it's queued): those write. Looks that only read, or save a whole file at once, run with `blocking_light` and are left: clashes, stands, awake, Git found, folder trees, CI, and the snapshot of a deleted task. Then the runtime gets 500 ms. When the wait for counted jobs takes over 2 s, `engine.log` says where they began.

`Result` is `anyhow::Result`. One engine can open a data folder at a time. Store functions can be called from any thread.

```rust
pub struct Store;
impl Store {
    pub fn open(dir: &Path) -> Result<Store>;
    /// Adds `seq` and `at`, writes the line, and only then returns. Never rewrites a line.
    /// Send the event that comes back to the window, not your own: values of `.env` are hidden in it.
    pub fn append(&self, task: &Id, chat: &Id, turn: u32, helper: Option<Id>, body: Body) -> Result<Event>;
    pub fn read(&self, chat: &Id, before: Option<u64>, limit: u32) -> Result<(Vec<Event>, bool)>;
    /// Long output. Gives back the name for `StepDone::full`.
    pub fn put_output(&self, chat: &Id, text: &str) -> Result<String>;
    pub fn output(&self, chat: &Id, name: &str) -> Result<String>;
    /// Register recognised project environment values before saving the first message or shortening its title.
    /// Load them again after restart. Masking is best effort. Keep secrets out of messages and diagnostics.
    pub fn hide(&self, chat: &Id, env: &str) -> Result<()>;
    pub fn projects(&self) -> Result<Vec<Project>>;
    pub fn put_project(&self, p: &Project) -> Result<()>;
    pub fn drop_project(&self, id: &Id) -> Result<()>;
    /// What the engine knows of a task, with private things the window doesn't see (`Extra`).
    /// `Task::seq` is always right, also after a crash.
    pub fn tasks(&self) -> Result<Vec<(Task, Extra)>>;
    /// Writes nothing when only `seq` changed. Hides in the queue too, so after a restart a message that still waits has
    /// `[hidden: NAME]` in it. When a message leaves the queue, the list is written again without its old lines.
    pub fn put_task(&self, t: &Task, x: &Extra) -> Result<()>;
    /// Takes it out of the list. The chat stays on disk.
    pub fn drop_task(&self, id: &Id) -> Result<()>;
}
pub struct Extra { pub session: Option<String>, pub copy: PathBuf, pub start: String /* commit the task began with */, pub turn: u32 }
/// This moment, as the protocol wants it.
pub fn now() -> Time;
```

### git

All functions block. The engine calls them on a worker thread. Calls about the same task or project wait for each other by themselves.

**Two kinds of projects.** `Project::base` tells them apart: copy it from `Found::base`.

- `Some(branch)`: a Git repository. A merge makes one commit on that branch.
- `None`: a folder without Git, or a repository without a commit. Also documents such as Word files. The history lives in the engine's own data, and nothing is added to the user's folder: no `.git` either. A merge writes the changed files into the folder, byte for byte.

```rust
/// `data` is the engine's own folder. Mirrors, copies and snapshots live there, never in the user's project.
pub struct Git { /* data */ }
pub struct Found { /** Top of the repository, or the folder itself. Use it as `Project::folder`. */ pub folder: PathBuf, pub base: Option<String>, /** There is a repository, maybe without a commit. */ pub git: bool }
pub struct Copy { pub folder: PathBuf, pub start: String, /** What a task of this project can't do, in plain words: links, submodules, LFS. Show it when the task begins. */ pub notes: Vec<String> }
pub struct Merged { pub commit: String, /** The branch, or the name of the folder. */ pub into: String, pub lines: Lines }
/// What `repair` found of a merge that was going on in a crash.
pub enum Repaired { Finished(Merged), PutBack }
impl Git {
    pub fn new(data: PathBuf) -> Result<Git, Problem>;
    pub fn look(&self, folder: &Path) -> Result<Found, Problem>;
    /// Called again for the same task it gives back the same copy.
    pub fn copy(&self, project: &Project, task: &Id) -> Result<Copy, Problem>;
    /// The `.env` files of the user's folder, from its top. They are never in a copy, a snapshot or a merge unless Git
    /// already tracks them. The engine decides if it puts them in the copy, and gives their text to `Store::hide`.
    pub fn env_files(&self, project: &Project) -> Result<Vec<String>, Problem>;
    /// The agent must stand still during `snapshot`, `restore`, `files`, `diff`, `can_merge` and `merge`.
    /// Nothing changed since the last one: the same commit again.
    pub fn snapshot(&self, task: &Id) -> Result<String, Problem>;
    /// Saves a snapshot first, so a restore can be restored.
    pub fn restore(&self, task: &Id, commit: &str) -> Result<(), Problem>;
    /// `from`: `Copy::start` or a snapshot. Also gives `seen`: the state that the user is looking at. Keep it for the merge.
    pub fn files(&self, task: &Id, from: &str) -> Result<(Vec<FileChange>, String), Problem>;
    pub fn diff(&self, task: &Id, from: &str, file: &str) -> Result<String, Problem>;
    /// Checks first, then one commit on the base branch of the user's folder. All or nothing. Only exactly what the user
    /// saw is merged: when the files changed since `files`, a Problem says how many. Call `can_merge` before each merge.
    pub fn can_merge(&self, project: &Project, task: &Id, from: &str, seen: &str) -> Result<(), Problem>;
    pub fn merge(&self, project: &Project, task: &Id, from: &str, seen: &str, message: &str) -> Result<Merged, Problem>;
    /// Before a merged task goes on: the copy becomes the newest code of the base branch, plus what changed in the copy after the
    /// merge. `Renewed::copy.start` is the new beginning, so `files` and the next merge only have what comes now. A copy that was
    /// cleaned up is made again. Doing it twice is fine.
    pub fn renew(&self, project: &Project, task: &Id) -> Result<Renewed, Problem>;
    /// Attempt recovery after an interrupted merge. Preserve the journal if recovery cannot safely finish.
    pub fn repair(&self, project: &Project, task: &Id) -> Result<Repaired, Problem>;
    /// The copy and all its snapshots, for good. Returns at once; the files go away in the background. Call it for
    /// tasks deleted more than 30 days ago, and again later after a Problem.
    pub fn remove(&self, task: &Id) -> Result<(), Problem>;
    /// Clone into a new temporary directory beside the requested destination, then rename it.
    /// Recognised credentials are removed from remote addresses. An unrelated directory is left alone.
    /// A recently completed clone can be reused after a failed rename when its receipt matches.
    pub fn clone_into(&self, url: &str, into: &Path, stop: &AtomicBool, heard: impl FnMut(String, Option<u8>)) -> Result<PathBuf, Problem>;
    /// A new empty folder with `git init`. `commit`: a first empty commit, only when the user agreed.
    pub fn new_folder(&self, into: &Path, name: &str, commit: bool) -> Result<PathBuf, Problem>;
}
```

### Window and engine messages

All in `crates/protocol/src/lib.rs`, and so in `ui/src/protocol.ts`. Window and engine both require protocol 2. First-beta windows lack the review step for scheduled drafts. The storage format is also 2 so older engines refuse to rewrite those drafts.

- Start screen. `project.clone { id, url, into }` accepts a web address, `git@host:path`, `account/repository` (GitHub) or a
  local folder. The reply is `Project`. While it runs, the engine emits `Change::Cloning { id, phase, percent }` (`is:
  "cloning"`). `project.clone.stop { id }`. `project.new { into, name, commit }`: `commit` only after the user agreed to
  a first empty commit. Both refuse a folder that is already there.
- What the computer lacks (`crates/protocol/src/computer.rs`, `ui/src/computer.tsx`). Problems with a way out: `git_missing`,
  `git_untrusted`, `folder_gone`; `tell` in the window opens a dialog for them.
  - `World::git` and `Change::Git { problem }`: why there is no Git. The engine starts without it and looks again every 10 seconds;
    `git.check {}` looks now. A chat without a project works then, without Undo and without its list of files (`engine/src/gitless.rs`).
  - `World::waits` and `Change::Waits { waits }`: work with Git that takes longer than 20 seconds, with `wait.stop { id }`
    (`git/src/wait.rs`, `engine/src/waits.rs`). Everything in `engine::blocking` is seen. Nothing is ended by itself. Stop is first a Ctrl+C
    for Git (`jetto-engine --end-git <pid>`, because that takes over a console), and a hard end after 3 seconds. After that only lock files
    that weren't there before the command go away, and only while no other Git works in that repository (`git/src/locks.rs`, `others.rs`).
  - `project.move { project, folder }`: the folder of a project is another one now; the tasks go along (`engine/src/moved.rs`, and
    `moved.json` for the projects whose number isn't that of their folder).
  - `project.extras { project }` (reply `Extras`) and `project.extras.get { project, id }`: large files (Git LFS) and submodules that
    a clone didn't bring, after a yes (`git/src/extras.rs`). Progress and Stop as for a clone.
  - `git.name { project, name, email, all }`: after the problem `git_name`, who commits are from, as the user typed it, in Git's own settings of
    this project or (`all`) of all of them (`git/src/called.rs`). The window of Commit asks for it (`folder.tsx`); nothing is ever guessed.
  - `git.trust { folder }`: after a yes, one `safe.directory` in the user's own Git settings.
  - `AgentInfo::found`: installed. Without `version` it didn't answer yet; `engine/src/known.rs` asks again and forgets nothing.
- A project is the folder that was chosen. Inside a larger repository (`Project::base` is null then) the agent sees only that folder, a
  copy has only that folder, and what the repository leaves out stays out (`git/src/above.rs`). `task.commit` still works there.
- Plan. `Question::plan: PlanParts | null` with `done_when: string | null` and `will_change: string[]`. Only from the
  plan's own headings ("Done when", "Verification", "Files to modify" and the like); null when it has none.
- Queued messages. `queue.back` takes back `task.unqueue` by ID: place, time and whether it goes by itself. `queue.promote` changes the saved message by ID so an earlier edit cannot replace its latest text. An invalid saved time keeps a message on hold. Bulk release follows the selected project, account and usage limit.
- Without internet. `Queued::offline`: true waits until there is internet and then goes by itself, also after a restart; `queue.hold` with both null
  sends it anyway (false). `net.rs` says which tasks need the internet and whether there is any, `task/offline.rs` holds the messages and looks
  every 3 seconds. Only a message that would start an agent waits; one for an agent at work goes to it as always. The mark is gone, and that is
  saved, before the agent gets the message. After a crash in between, the message is there once: with the agent, or for the user to send again.
  In tests, the file `pretend-offline` in the data folder of an engine with `--fake` takes the internet away.
- Removing a message already handed to an agent saves its ID in `Extra.removing` before requesting cancellation. A read or timeout reports uncertainty. Pending messages stay out of automatic delivery across restarts. A failed removal save restores the message in its original position.
- Overview usage. `Queued::until` and `Queued::limit`: a message held back until a time, or until that limit of the
  task's agent starts again, also when the agent has nothing to do. Set them with `task.send` (same two fields) or
  `queue.hold { task, queued, until, limit }`; both null lets it go. A held message still goes after a restart, not
  after Stop. `AgentInfo::estimates: Estimate[]` with `effort` (null: the model's default), `ms` and `turns`: the middle
  of this user's last turns that ended by themselves, without time spent waiting on questions. Only efforts with 5 or
  more turns are there.
- Overview, Move. `task.move { task, agent, model }` (reply `Task`): goes on with another agent in the same copy and
  chat. A working task is stopped first (an open question closes as `question.expired`) and then goes on by itself.
  The chat gets `Body::Moved` (`type: "agent.moved"`, `from`, `to`, `model`, `handover`, `notes`): show it as a quiet
  line that opens to the handover and the notes. The handover goes to the new agent with the next message; it holds
  only Jetto's words, the user's own words and numbers, and the notes (partly by the old agent) go along as a file.
  Snapshots and Restore work as before. In `--fake` mode, simulated agents play recorded responses. Use the pretend ACP example for custom agents.
- Move later. `task.move` also takes `until` (a time) or `limit` (a `Limit::name` of the task's current agent): then the
  reply is `Task` at once with `Task::moving` (`agent`, `model`, `at`, `limit`), and the move happens at that time, or
  as soon as the agent reports that limit used up (at 100%; the engine can't tell earlier). With both: whichever
  comes first. After a used-up plan the
  new agent goes on by itself. It still happens after a restart of the engine. `task.move.cancel { task }` takes it
  back. Held messages (`queue.hold`) also go after a restart now.
- Getting a new copy ready (`crates/protocol/src/setup.rs`). Only for tasks that work in a copy. `project.setup
  { project }` replies `Setup { setup: { saved, found, files, changed } }`: `saved` is the `SetupList` (`files`, then
  `steps`) the user said yes to (null: never), `found` the commands read from the project (lock files, its own setup
  scripts with their whole text), `files` the ignored files Git leaves out of a copy, with `keys` and how many `values`.
  Nothing runs for that. `project.setup.set { project, setup }` is the yes: show every command, file name and script
  first. It's kept in Jetto's data. An empty list is an answer too. Without a yes the first task asks: an ordinary
  question, with `Task::setup.ask` saying what it's about (`run`, `once`, `skip`, `never`; for a pull request of someone
  else only `once` and `skip`). With no window open, or for an automation, nothing is asked and nothing runs. A script
  that changed since the yes asks again. Order: files, commands one by one, then the agent. The chat gets
  `setup.started { step, what }`, output as `Change::Delta` with the step's id, and `setup.done { step, what, end, ms,
  note, output, full, code }`. They come before the first `message.user`, because the agent only reads that when the
  copy is ready. A step that fails stops nothing: the agent is told with its next message. `task.setup.run { task }` does
  again what isn't in `Task::setup.done` (after the agent, if it works), `task.setup.stop { task, step }` stops one step,
  or all of it with `step: null`. Values of copied files are hidden like those of `.env`, and `Git::keep_out` keeps the
  files out of commits, snapshots and merges, also when the project forgets to ignore them.
- Review checks run changed code locally without a sandbox. Start them only on the
  user's click and only from their own list. `project.checks { project }` replies `Checks { saved, suggested }`:
  `saved` is the `CheckList` the user confirmed (null: never), `suggested` is read from the project's folder
  (package.json scripts, Cargo.toml, go.mod, deno.json, pyproject, Makefile; nothing runs for it). A `CheckList` is
  `checks: OwnCheck[]` (`kind`, `command`) and `seconds`, the time limit of one check (the suggestion says 600). Show the
  whole list and let the user change it; `project.checks.set { project, checks }` keeps it in Jetto's data, never in
  the project or the copy, and replies `Checks`. A command is one line. `task.checks.run { task }` (reply `Task` at
  once) runs them in the copy one after the other: before the click, show each exact command and say plainly that it
  runs changed project code locally. It refuses when no list is saved, the list is empty, the agent works or the
  task is merging. While they run, `Task::running_checks` is `{ commands, at, began }`, messages wait in the queue,
  Merge and Restore refuse, and the engine counts as working. The chat gets `check.started { step, kind }`, output as
  `Change::Delta` (kind `output`) with the step's id, and `check.done { step, kind, ok, ms, output, full, code, ended }`
  (`ended`: our words when it didn't end by itself: "You stopped it.", the time limit, or "It couldn't start."). The
  result also goes into `Task::checks`, with `by: "user"` (the agent's own have `by: "agent"`), and `edited_after` as
  before. `task.checks.stop { task }` ends the one that runs, with everything it started; the rest doesn't run. Stop
  of the task stops them too. They run with `cmd /d /s /c`, hidden, without Git's programs, ending what they leave
  running, and keep the last 1 MB of output.
- Message box. `files.find { project, task, text, first, limit }` replies `Found { hits, fresh }`: names only, never the text of a
  file. Without `task` it's what a new task will have. `first` are names to put higher (changed, opened last). `limit: 0` only reads
  the names beforehand. `fresh: false`: ask once more in a moment. A path goes in the message as `@src/a.ts`, or as `@"a b.md"` in the
  way of JSON when it has a space or an odd sign. What an agent knows in a project comes as `Change::Skills` and in `World.skills`.
  A name that starts with `/` is a command of the agent itself: Claude's from the answer to `initialize` and from `commands_changed`
  (or only the names in `slash_commands` of `init`), without those that are also skills; every command of an ACP agent. The `/` list
  puts `/name ` at the start of the message, where the agent looks for it, and after its words Enter sends. A command that Jetto
  does itself (`OWN` in `prompt.tsx`: compact, model, effort, clear, context, permissions, plan, diff…) is left out for Jetto's own
  item. Others that it does itself (`does`: rename, archive, delete, fork, copy, usage, schedule, mcp, theme…) come only once you type
  the name at the start of the message, without words behind it (`/rename` takes the new name). One that can't work here (`noteOf`)
  shows a single line instead of being sent: `/goal`, and what only Codex's own apps have.
  Claude answers a terminal-only command by itself ("isn't available in this environment"), and that comes as its answer.
- Files tab. `task.tree { task, folder }` replies `Tree { folder, entries }`: one folder of where the task works, `folder` from
  the top with `/` and without one at the end, `""` for the top. Ask for a folder only when the user opens it, so
  `node_modules` costs nothing until then. `entries` are sorted: folders first, then files, without regard to capitals.
  `link: true` is a link or junction: show it, it can't be opened and leads nowhere here. `ignored: true` is what
  `.gitignore` leaves out: a quiet mark. `.git` is never in it. Draw only the rows that are in view: one folder can hold
  100,000 names.
  In a folder with more than 2,000 names the names come at once, and the `ignored` marks a moment later as a new list.
  From then on this window gets `Change::Tree { task, folder, entries }` (`is: "tree"`) when that folder changes: the whole
  new list, put it in place of the old one. Empty when the folder went away. Say `task.tree.close { task, folder }` when
  the user folds it; that also closes every folder inside it. When the window goes away, its folders close by
  themselves. After a new connection, ask again for what is open. An error means that the folder isn't there anymore, or
  that it isn't a real folder of the copy. Open a file with `task.read`.
- The file that is shown. `task.file.watch { task, path }` replies `FileAt { at }`, and then this window gets `Change::FileAt` when
  something wrote it again, also at the same size and with its folder closed, or took it away (`at` null), until
  `task.file.close`. The engine looks at its time and size after each step and every two seconds, in the same round as the folders
  (`tree.rs`). It reads nothing of it. A file that is put in the place of another counts as gone only when it's missing twice.
- Text in all files. `task.search { task, id, text, exact, word }` replies `Done` at once, and then this window gets `Change::Search
  { id, files, end }`: what was found, sorted by path, while the rest is still read. The last one has `end`. `id` comes from the
  window. A new search ends the last one of the same window, and so does `task.search.stop`. The names come from `Git::names`, as for
  `@`, so what `.gitignore` leaves out, `node_modules`, `.env` files and links are never opened. Half of the processor's threads
  read, 8 at most. It ends after 5,000 lines (`more`). Files above 10 MB can't be opened here and aren't read either; `large` counts
  them. Code: `crates/engine/src/search.rs`, with the crate `memchr` to find the rarest letter of the word quickly.
- Changing files by hand. `crates/engine/src/by_hand.rs`, `text.rs` and `bin.rs`.
  - `task.text { task, path }` replies `TextFile { text, state, form }`. `state` is a fingerprint (SHA-256) of the bytes, `form` how
    they lie in the file: UTF-8, UTF-16 or Windows-1252, a mark or not, and the usual line end. A file whose bytes wouldn't come back
    exactly after a save isn't given.
  - `task.write { task, path, text, form, state }` replies `Written { state }`, or `Differs { now }` when the file isn't what `state`
    says. Then nothing changed. To save over it, ask again with the state of `now`. In a file with mixed line ends each line keeps its own.
  - A save writes a whole new file next to the old one (`.jetto-….part`), puts it on the disk and then gives it the name in one step.
    Right before that step it looks once more whether the file is still what `state` says, and if not the answer is `Differs`. On
    Windows the old file is also open meanwhile in a way that lets nobody write in it, but another program can still put a new file in
    its place. No system can look and swap in one go, so the moment between the last look and the swap stays, on each of them.
  - When the whole folder of the file is gone, `task.text` says that the file isn't there anymore and `task.write` replies `Differs` without
    `now`. A save with `state: null` makes the missing folders again, inside the project and with the same checks as `task.make`.
  - `task.make`, `task.rename` (never in the place of something else), `task.remove { paths, forever }` and `task.remove.undo { back }`.
    `Removed::no_bin` are the ones the Recycle Bin can't take: nothing happened to those, and only after a question comes `forever`.
  - Each path goes through `spot`: only plain names from the top, none that Windows treats in a special way, not `.git`, never through a
    link. The folder around it stays open during the work, and on Windows nobody can rename or replace it then. `there` checks that
    the name is exactly the one on the disk. New ways out go in the list of `no_path_leads_out` in `by_hand_tests.rs`.
  - The window: `ui/src/searchtext.tsx`, `editor.tsx` (CodeMirror 6, read when you first change a file), `fileedit.tsx` (its buttons),
    `fileacts.tsx` (names, moving, deleting and their questions) and `drafts.ts`. Unsaved text is kept in the browser's own database
    (`unsaved`) 0.3 seconds after you type, so it survives closing the file and the app. `linediff.ts` compares two versions.
    `command.ts` keeps the app's shortcuts out of every editor; the ones that work there are in `ofApp` in `editor.tsx`.
- The page is built for WebView2 and for Safari 16.4, the WebKit of macOS 13.3 (`ui/vite.config.ts`). The page fills in what WebKit lacks: `idle.ts` gives it `requestIdleCallback`, and `growing.ts` gives text boxes the height of their text where `field-sizing` is unknown. In a text box WebKit shows its own menu; everywhere else `menus.tsx` does. Names of the system and its keys come from `startup-label.ts` and `command.ts`.
- On a macOS before 13.3, `older_mac.rs` asks first, in `main` before anything reads or writes data: Quit, or Open anyway, which is kept for this version of Jetto in `older-mac.txt`. The system itself shows it (`CFUserNotificationDisplayAlert`), because there is no app yet. For this the window and the engine are made for macOS 11, and nothing they always need may be newer (`packaging/mac/oldest.mjs`): put a newer call behind a look whether it's there. The program for speech is made for 13.3 and isn't started before that.
- On macOS, the main window and detached chats share a WebKit profile. An explicit `JETTO_DATA` folder on macOS 14 or later gets a separate profile based on the folder path and creation time. The ordinary profile stays unchanged. The Dock can restore a hidden or minimized main window even if a detached chat is visible. This also works without a tray icon. The application menu and Command-Q use the same busy-agent prompt as Quit in the tray. A second quit request waits for the current decision. Dock Quit goes through the runtime’s final exit notification, where Jetto saves open chat positions before cleanup. Command activates app shortcuts while Control stays available to the terminal. Links open in the system browser.
- On macOS and Linux, the engine and window check the same private folder (`~/.jetto` or `JETTO_DATA`) before using the local socket. Linux can start in the tray at sign-in through a user-selected XDG autostart entry. Tests redirect startup to the temporary profile.
- **The window on a Mac** (`mac_window.rs`): AppKit draws the red, yellow and green button over the page. Every bar in the top left corner has a `.lights` of 78 points (`frame.tsx`, `mac.css`), a start script says how high that bar is, and `arrange` puts the buttons in its middle. AppKit puts them back after a resize, another title or other colours, so `arrange` runs after each of these. Don't use `traffic_light_position` of Tauri beside it: that is one fixed place, and the two would pull at the same buttons.
- **Quitting** has one gate for all systems (`quitting.rs`). A Mac also asks through `applicationShouldTerminate:` (`mac_quit.rs`), which Tauri doesn't have: Quit in the Dock gets a no and then our own way out, the end of the session gets an answer within 25 seconds. On Linux the window asks at the moment it closes whether something shows its icon (`linux_tray.rs`); without that it quits instead of hiding.
- **A page that crashes** goes the same way on all systems (`crash.rs`). WebView2 says it by `ProcessFailed`, WebKitGTK by `web-process-terminated`, and a Mac through Tauri's `on_web_content_process_terminate`. Without that last one Tauri loads the page again at once and without end.
- Each terminal starts in the task’s working folder when the user requests it. It runs with the user’s permissions. Jetto keeps the terminal output separate from the chat. The terminal does not provide an isolated environment. On macOS and Linux, `pty_unix.rs` opens a pseudo-terminal. It checks system copies of bash, zsh or sh under /bin and /usr/bin. The task’s PATH cannot select the shell.
  - `term.open { task, cols, rows, runs }` replies `Term { term: TermInfo }`. More than one per task is fine. All terminals are
    in `World::terms` and come as `Change::Term`, so a new window finds them again: show them, and attach when one is on
    the screen. On Windows the shell is PowerShell 7, else Windows PowerShell, else cmd. With `runs`, for a command of the
    project that the window types first, it's cmd, where checks run too.
  - `term.attach { term }` replies `TermText { at, data }`: the last output, up to about 1 MB. **Clear the view and write it.** Your place is
    then `at` plus the length of `data`, counted in bytes of UTF-8 (`new TextEncoder().encode(data).length`). Then
    `Change::TermOutput { term, at, data }` comes to this window. If its `at` is your place, write it. If `at` is later,
    the part in between is gone because the window was far behind: clear, write it and go on from there.
  - `term.ack { term, at }` says how far you have drawn: send it after writing each piece (the callback of `write` in
    xterm.js). This keeps heavy output from filling the memory: at most 256 KB is on its way to a window, and the
    program in the terminal waits for a window that draws. After 2 seconds without an ack it goes on without that
    window, which gets the rest with its next ack. `term.ack` may go out without waiting for its reply.
  - `term.input { term, data }`: exactly what the terminal view gives (`onData`), `\r` for Enter, `\x03` for Ctrl+C. The
    reply comes when the shell has it. Several in a row keep their order. An error after the shell ended.
  - `term.resize { term, cols, rows }` when the view has another size. All windows share one size: the last one counts,
    and `Change::Term` says it.
  - The shell ends (`exit`, or it crashed): `Change::Term` with `alive: false` and `code`, also when the last output is
    still coming. All that it started ends too. Its text stays until `term.close`.
  - `term.close { term }` ends the shell and everything it started, and then `Change::TermGone { id }`. Deleting the task or
    taking out its project does the same, and so does the end of the engine. Closing the window doesn't: while a shell
    lives, the engine stays. `engine.stop` refuses while a program runs in a terminal, not for a shell that only waits.
  - Recognised project environment values appear as `[hidden: NAME]` where possible. Terminal output may still contain secrets.
  - A command in a terminal can change files, and nobody counts those by itself. Ask `task.files` again when the user goes
    from the terminal to Changes or Review: the engine then looks again.
  - A chat in the agent's own terminal: `task.terminal { task, cols, rows }` replies `Term` with `agent: true`, and `term.close` goes
    back. Only Claude Code and Codex: their documents say how to open a chat by its number, and Jetto can read the file they
    keep of it. Jetto's agent of that chat is gone first, and while the terminal is open messages wait and everything that touches
    the chat or its files is refused, because two programs in one chat lose messages. The program gets the permission mode of the chat
    (`crates/agents/src/in_terminal.rs`) and asks by itself. What was said there is read from the agent's file: each turn once it's over
    and the terminal is still, and the rest at the end (`old::later`). Nothing about it is saved. `TermInfo::same`: whether it's still this
    chat that is open there. Claude Code 2.1.139 and later say it with a `SessionStart` hook that starts the engine as
    `--chat-in-terminal <file>`, at the start and after `/clear`, `/resume` and `/branch`. No word of it, or Codex: null, and then the line in
    the window promises less. What was said in another chat gets a note at the end. On Windows and elsewhere a program that is still there
    3 seconds after its terminal closed ends by force, and our agent only begins after that. Claude Code also gets rules against changing
    Jetto's own settings and chats. Code: `crates/engine/src/task/in_terminal.rs`, `ui/src/interm-open.ts` (in the first script, so
    small), `interm-go.ts` and `interm.tsx`. Tests: `crates/engine/tests/whole/in_terminal.rs` with `pretend-terminal` as the program
    (`JETTO_FAKE_TERMINAL`, only with `--fake`), and `ui/test/interm.mjs`.
  - Code: `crates/engine/src/terms.rs`, `tree.rs` and `dir.rs` (the Files tab), `crates/agents/src/pty.rs`. Tests:
    `crates/engine/tests/whole/tabs.rs`. `JETTO_SHELL` (`cmd`, `powershell-plain`) picks the shell in tests.
    Every whole-engine test starts with `Place::new()`: Windows then ends all engines together with the test program, also
    when that is killed. `JETTO_TEST_ENGINE` is another engine to test with, such as a copy while others build.
- Title bar. `Link.window.onFullScreen(f)` says whether the window is really full screen, at once and after each change,
  and gives back what ends the listening. The clock uses it in place of comparing sizes.
- With `--fake` the test agent has the models `fake` and `fake-effort` (Low to Max), and `JETTO_FAKE_LIMITS` steers
  its pretend plan (see above).

### What keeps working when something breaks

- `apps/desktop/src/crash.rs`: the page is loaded again when its process stops, after 0, 1 and 4 seconds. After that `ui/public/stopped.html`, a page without scripts, with links to try again, quit or close. All of WebView2 gone: another `jetto.exe` takes the place (`JETTO_AGAIN` counts). `came_back` says it once to the page.
- `ui/src/safe.tsx` `Safe`: around every screen, the sidebar, the title bar, Settings and each small part apart. A mistake in one leaves the rest. Put a new part in `Extras` or in a `Safe` of its own in `main.tsx`.
- `ui/src/latin.ts`: on a keyboard without Latin letters `e.key` is the Latin letter of that key, with Ctrl or Alt. Read `e.key` as always, never `e.code`.
- When a message waits, `ui/src/queue.tsx` gives its bubble's React key to the matching queue entry. The reply can arrive before the queue appears on screen. Removing the first bubble on a timer let it fade beside a second copy. The `slowqueue` demo in `ui/test/waiting.mjs` checks every frame. A message that the agent reads while its chat is still loading gets its ID at once, and its bubble goes when the history has it.
- `ui/src/undo.ts`: earlier versions of a message box, for after a look at another chat.
- `apps/desktop/src/editors.rs`: which editors are here. The page only knows their ids, and keeps the choice as `editor`.
- `crates/agents/src/signin.rs`, `agent.signin`, `agent.signin.code`, `agent.signin.stop` and the change `agent_signin`: the agent's own sign-in, without a window. Only the address of the page goes to the window; the rest of what it says is thrown away, and a code is passed on and never kept. `ui/src/signin.tsx` has the button `SignB`, the line `SignHow` and the link and code `SignMore`. Take them from `signs.tsx` in the first script.
- `system::own_menu`: the right click of a text box comes from WebView2, which knows whether the word is wrong. `spelling.rs` asks Windows for better ones, in the languages of Windows.
- The message box loads separately from the scrollable history in `chat-history.tsx`. An open chat loads its history as soon as the task is ready. A new task waits until the composer or import choice has drawn before preloading it. `ui/test/startup-chat.mjs` checks the first send and reopening a task. `ui/test/startup-stall.mjs` holds the history file back and checks that typing survives both transitions.
- The chat itself (`chat.tsx`), `panel.tsx` and `md.tsx` are not in the first script. `chat-parts.ts` is, and says where they are: the first script takes a chat's pieces from there, because a plain import of one of those three from a file of the first screen brings all of it back. They are read right after the first drawing (`warmChat` in `main.tsx`). `kit/more.tsx`, `rows-read.ts`, `pictures.tsx` and `answers.ts` came out of `kit/kit.tsx`, `rows.ts`, `files.tsx` and `nav.tsx`, which still give them on under the old path.
- `?backup` in the demo plays the start of an upgrade that first copies the chats (`demo-backup.ts`, `window.fromBackup`). Test: `node test/backup-screen.mjs`.
- Files of their own, so that the first script stays small: `halt.tsx`, `notready.tsx`, `modelmenu.tsx`, `mdmore.tsx`. Also `ask-more.tsx` (plans, who asks, undoing files) and `goopen-chat.tsx`, `question.tsx` (the card of a question, with `wants.tsx`), `plan.tsx`, `merge.tsx`, `panelview.tsx`, `diffbox.tsx`, `hl.tsx` (colours of code), `quotecards.tsx` (what you ask about, above the box and in your message; `quotes.ts` reads them), `queue.tsx` (the messages that wait in a chat), `kit/menu.tsx` (every menu; the first can open a moment later), `toasts.tsx` (the small words at the bottom and a merge that counts down; their place stays in `frame.tsx`), `kit/empty.tsx` (empty states) and `themeset.ts`. They are read right after the first drawing; a chat that opens before that waits for them (`pieces` in `main.tsx`). Import them with `part` or `piece` (`part.ts`), or they are back in the first script.

### Text of an agent

`ui/src/md.tsx` draws it, `reader.ts` reads it with marked. `mathin.ts` finds formulas, `math.tsx` draws them with temml as MathML and is only loaded for the first one. `path.ts` says what is a file of the project, for an answer and for the terminal. `table.ts` copies a table. `rich.ts` puts a copied answer on the clipboard as formatted text too: made from the parsed answer with all words escaped, and the plain text stays the Markdown. While an answer arrives, `readOn` leaves out a last line of only `-` or `=`, which would make the line above it a heading. Tests: `test/words.mjs`, `test/safe.mjs` and `test/copy.mjs`. In the last paragraph it also leaves out a sign such as `**` that is the very last thing, and draws code that is still open as code.

**Web addresses.** `--lnk` in `tokens.css` is the blue of every web address (`a[href]` in `style.css`), and nothing else gets it. It doesn't follow the colour someone chose. Text that isn't Markdown goes through `Linked` in `linked.tsx`: your own message, also one that waits, what a command said, errors, a question on the side and the steps of a plan. It uses the same `Link` as an answer, so an unknown site asks first and a page of this computer opens in the browser tab. Every other sign stays as it was. Not inside a button, because a link can't stand there. Tests: `test/links.mjs` and `test/links-click.mjs`.

### Charts and small visuals in an answer

`drawnkind.ts` says which fenced blocks are drawn (` ```chart `, ` ```visual `, ` ```visual 420 ` for its height in pixels, and ` ```svg ` without a file name) and how high they will be, from their first words. `md.tsx` keeps that place while the block is being written, and reads `drawn.tsx` with the first one. What can't be drawn is shown as code with one sentence that says why.

- A chart is JSON, in one form: `{ "type": "line" | "bar" | "area" | "share", "title", "unit", "labels": [...], "series": [{ "name", "values": [...] }] }`. `title` and `unit` can stay out, one series can give `values` next to `labels`, and `null` is a value that isn't there. `chartdata.ts` reads it and makes the axis, the table, the words for a screen reader and what Copy gives; `chart.tsx` draws it. More than 8 series become a table, more than 8 parts of a whole become 7 and Other. A table shows at most 20 series, 500 rows and 4,000 numbers (`fits`) and says what it leaves out; Copy has everything.
- A visual is HTML or SVG in a frame that may do nothing (`FRAME` in `visual.ts`: an empty `sandbox`). **Never add `allow-scripts`:** on Windows the start script of the window is given to every frame that can run scripts, and that script holds the key to the engine. Nor `allow-same-origin`. Behind it stand a policy that fetches nothing (`RULES`) and a list of elements and attributes that may go in; links, forms, scripts and addresses aren't on it. A visual with a script in it is shown as code. Without scripts a page can't say how high it is, so an agent says it, or it is 320 pixels and scrolls.
- A visual that picks its own colours stands on white in every theme. One that uses `currentColor` or `var(--text)`, `--muted`, `--line`, `--surface`, `--accent` goes with the theme.
- Agents hear of it in `DRAWS` (`crates/agents/src/lib.rs`): Claude Code and Codex always, the others in Full access, where they already get a note. Claude Code on another computer hears it too; Codex there and in the cloud doesn't.
- Tests: `test/chartdata.mjs` (no browser), `test/visuals.mjs`, and `test/visual-safe.mjs`, which plays every attack without protection first and then against each layer. In the demo: `?visuals`.

### Automations

Types in `crates/protocol/src/auto.rs`, the engine in `crates/engine/src/auto/`: `when.rs` (only calculates times), `clock.rs`
(the computer's clock, or a pretend one from the file in `JETTO_FAKE_CLOCK`: `2026-12-14T06:59:00Z 60`), `watch.rs` (changed
files), `words.rs`, `mod.rs` (the calls) and `tick.rs` (the one loop that starts, follows and ends runs).

- `World::autos`, and changes `auto` and `auto_gone`. Calls: `auto.set { id, plan, on }` (`id` null: a new one),
  `auto.on`, `auto.run`, `auto.stop`, `auto.copy` (off until you switch it on), `auto.delete`, `auto.bring_back` (30 days),
  `auto.runs { id, before, limit }`, `auto.week { project, starts }` (the next time, and what last week would have started it),
  `auto.look { project, command }` (tries the command that looks first) and `auto.look.stop`.
- A new automation starts with what the project has for new tasks, else the user's last choice, else Full access. There is no question of
  its own about that: the one warning is at the first start.
- A choice in Full access answers itself (`task/away.rs`), so the run stays `working` and calls nobody. It's `waiting` when the user keeps
  the question open, or switched that off. `AutoRun::left` is what the agent named under "Left for you", plus what couldn't be deleted
  safely. `AutoRun::decided` counts the choices it made itself.
- Everything is on the disk before it happens: `auto/list.json`, and the runs in `auto/runs/<id>.jsonl`. When that can't be
  written, nothing starts. A run that a restart cut off goes on by itself, in the same task.
- One run at a time. A time that comes meanwhile is counted (`AutoRun::skipped`), a finished task waits its turn, and changed files
  are kept together. Automations never start each other: their own tasks, their merges and what changes while one works in
  the project's own folder don't count.
- What comes from outside (the output of the command, the end of another task) goes to the agent through `agents::fenced`.
- **A new thing that starts one**: a kind in `Starts` and in `AutoWhy`, a call to `happened` in `tick.rs` when it came in (or a `Cause`
  in the queue), a line in `starts()` in `ui/src/autowords.ts`, and a choice in `When` in `ui/src/autoedit.tsx`.
- **GitHub as the start** (`Starts::GitHub`: a new issue, a new pull request, a comment or review on the user's own pull request, a
  failed check on a branch). `auto/asks.rs` is the one loop that asks, through `crates/github/src/news.rs` and the user's own `gh`. Per
  project with such an automation that is on: every 2 minutes, 10 on the battery, doubling after errors up to 30 minutes, and never
  before the moment that GitHub's limit names. One question with an ETag for a whole repository; a check needs two or three. Without such an
  automation it asks nothing. `Mark` says up to where an automation knows its repository. It's saved in one go with the queue, so an event
  starts one run at most, also after a crash. The first answer only sets the mark. Run now tries the last real event of the week.
- Who may start it: people with write rights, looked up at GitHub for each person at each event, or everybody (`anyone`). Accounts of programs (bots) never.
  What was made in the user's own name while a step of an automation's task could reach GitHub doesn't count (`speaks::reached`), and ten runs after
  each other that came from such things switch it off. Such a run always works in its own copy.
- What an agent wants to say on GitHub stands at the end of its last message under "Comment for GitHub", and becomes
  `AutoRun::comments` (`auto/posts.rs`): a draft, until `auto.post` or `auto.post.drop`. With `AutoPlan::posts` Jetto posts it
  itself. Without this permission the engine rejects recognised posting actions (`speaks::writes`, `task/allowed.rs`). This check cannot isolate a running program.
  The engine records `Posting` before sending. After a crash it marks an uncertain result as `Unsure` and waits for review.
- **Staying awake** (`crates/engine/src/awake.rs`, `awake.read` and `awake.set`, kept in `awake.json`, off by default): a power request of
  the engine's process while a task starts or works, or an automation starts within 10 minutes. Not while a task waits for an answer, and not to ask GitHub.
  A Mac has a power assertion (`pmset -g assertions`), Linux a `systemd-inhibit` that ends with a pipe of the engine (`systemd-inhibit --list`).
  Tests give the power with a file in `JETTO_FAKE_POWER` (`power` or `battery`).
- Window: `autos.tsx` (list, latest runs), `autoedit.tsx` (new, and one automation), `autogithub.tsx` (the start by GitHub, and the comments), `autowords.ts` (words, and reading "every Friday
  at four"), `stayawake.tsx`. Tests: `crates/engine/tests/whole/autos.rs`, `autohub.rs` and `awake.rs`, `ui/test/autowords.mjs`, `ui/test/autos.mjs`; `?full&autos` has examples, `&hub` adds one that starts by GitHub.

### GitHub: pull requests, issues and CI

`crates/github` talks to GitHub and decides nothing. `trait Way { ask }` is the one door; `Gh` goes through the user's own `gh`
program (`gh api`), so no token ever passes through Jetto. A second way, such as an own sign-in, is a second `Way`. Files:
`gh.rs` (finding and starting it, the sign-in with a code), `read.rs`, `post.rs`, `log.rs` (the one useful line of a log),
`checks.rs` (if CI really passed), `risk.rs` (which files matter), `points.rs` (the list in an issue). Everything read is cached with its ETag, and a limit of GitHub
is remembered until it's over.

- Types in `crates/protocol/src/github.rs`. `github.read { project, what, age, pages }`: `kept` never goes to the internet, `looked`
  asks what changed, `again` reads all of it. A problem comes inside `GitHub`, next to the last known lists. `Change::GitHub`
  follows each time something changes. One pull request, issue, check: `github.pull`, `github.issue`, `github.why`, `github.log`.
- The interface sends `github.post`, `github.merge`, `task.pull` and `task.push` with the destination and the content the user reviewed. The engine rejects a changed target (`GithubMoved`). Automations with `AutoPlan::posts` can also publish comments. Review credentials and permissions before enabling automation.
- In the engine: `crates/engine/src/pulls/` (`mod.rs` reads and keeps `data/github/<project>.json`, `wait.rs` the 10 seconds with
  Undo and "when CI passes", always for one commit, `quote.rs` what an agent gets, `draft.rs` the first text) and `task/pull.rs`
  (commit, push, pull request). `crates/git/src/push.rs` pushes without force: commits that we don't have come back as `Theirs`.
- **No merge starts without a window.** The last window that goes ends a countdown. What waits for CI stays kept, also over a
  restart, and is looked at again when there is a window. It doesn't keep the engine on.
- **An answer that got lost isn't a failure.** After a broken push `send_off` looks at the branch itself. When that can't be reached
  either, the user reads that it isn't sure, and `arrived` settles it at the next press, also when someone pushed after it. The same
  for a pull request (`open_of`). So nothing is there twice.
- **A repository with a new name on GitHub**: `Place::repo` has the name of now and `Place::from` the one in the user's remote, which
  Git goes on with. Reading follows GitHub, a post at the old name is refused with the new name in it (`same_name` in `post.rs`).
- `reach` and `clone_into` use `Address` in `address.rs` to keep recognised credentials out of command lines and stored remote addresses. Provide a clean URL and use Git's sign-in tools. A silent transfer times out after three minutes by default. Tests can set `JETTO_SILENT` in milliseconds.
- The page of a pull request reads itself again. Approve, Ask for changes and Merge first want a look at commits that came in by that
  (`looked` in `pull.tsx`); the engine then holds them to that one commit.
- **"When CI passes" only merges when it's sure** (`checks.rs`, `wait::look`): all checks read in all their parts, what they belong
  to is done (a job that waits for another one isn't a check yet), each check that the branch demands is there, GitHub itself says
  SUCCESS and that it can merge, and the same at two looks after each other. Otherwise it waits, and `PullMerge::says` says why.
  Both kinds of merge are for one commit into one branch. Another one ends it.
- **Text from GitHub is from strangers.** For an agent it's a file in `files/<id>/` with a marker next to it, and `Worker::give` adds it
  through `agents::fenced`, apart from the user's words. On the screen it goes through `readable` in `ui/src/github.ts` and then
  `Markdown`, which makes no HTML and loads no pictures.
- `JETTO_GH` gives another program, and only counts together with `--fake`. `--fake` without it has no `gh` at all. The pretend one
  is `crates/github/examples/pretend-gh.rs` (the engine's tests build it as `engine-gh`); it writes down each
  call. `cargo test --test talks` alone doesn't build it again, and then the tests say so: `cargo build -p github --example pretend-gh`, or
  `-p engine --example engine-gh`.
- Window: `github.ts` (data, words, what a pull request waits for), `ghkit.tsx` (small parts, the three views, what stands in the
  way), `pulls.tsx`, `issues.tsx`, `pull.tsx` (one pull request), `topull.tsx` (from a task to a pull request), `ghstart.tsx` (a task from
  GitHub, with all that the agent gets), `ghconnect.tsx`, `numbers.tsx` (`#` in the message box), `github.css`, `demo-github.ts` (its flags stand at the top). Tests:
  `crates/github/tests/talks.rs`, `crates/git/tests/pushing.rs`, `crates/git/tests/reach.rs` (silence, lost answers, keys in an address), `crates/engine/tests/whole/pulls.rs`, `ui/test/github.mjs`, `ui/test/pulls.mjs`.

**Starting with Windows** (`apps/desktop/src/startup.rs`, `ui/src/startup.tsx`, the switch in Settings, General). Off until the user
chooses it: the first automation that starts by itself asks once. One value, `Jetto`, in the Run key of the user, with `--tray`:
Jetto then starts without a window. When the user switched it off in Windows, the switch shows off. **The uninstaller runs
`jetto.exe --uninstall` before it removes the files**: that takes the value out. With `JETTO_DATA` or `JETTO_POS` it's kept in
`startup.txt` in that folder instead, so a test never touches the real setting. `Link.startup()` and `Link.setStartup(on)`.

### Work that doesn't fit anymore
A task with a copy can clash with the newest code of the project, with its pull request's branch on GitHub, or with another task. `crates/git/src/solve.rs`, `marks.rs` (conflict marks) and `bring.rs` (the user's own folder), `crates/engine/src/task/solve.rs` and `clashes.rs`, `ui/src/clash.tsx`.
- `Task::solve` says it all: `found` (nothing done), `fitting` (both come into the copy), `working`, `left` (the agent says it's done, a file isn't), `solved`. `task.solve { task, text }` begins or goes on, `task.solve.back` puts the copy back as it was. Both only after a click, except for the answer about two tasks below.
- **Everything happens in the copy.** Never in the user's folder and never on their branch. Before anything comes in, the copy is kept (`tasks/<task>.solve`). A crash while both come in puts it back at the next start; a crash later leaves the copy as it was, and Continue tells the agent where it was.
- The agent gets the files with marks, every version whole in `.git/jetto/{project,task,before}`, and the commits of the other side with their message, as the words of others. A file that isn't text, a list of a package manager, a deleted or renamed file and a submodule each have their own line.
- **Jetto decides if it's solved, not the agent** (`Git::judge`): marks left, a file with `~` and a number behind its name, or one that isn't decided makes it `left`. `merge`, `task.pull` and `task.push` look once more themselves, so marks never get into a commit, also when the user puts them back.
- Then the user's own checks of the project run. Nothing merges or pushes by itself. When the project changed again meanwhile at the same place it's `found` again, with what was solved still in the copy.
- A pull request: the result is pushed as a commit with two parents, so that GitHub sees that it fits. `github.task { solve: true }` starts a task with it.
- **Two tasks** (`clashes.rs`): after each turn and every 30 seconds it looks if two tasks change the same lines, and puts one question in `World::clashes`. `clash.answer { id, first, text }`: after the user merged the first, the other is put on top of it by itself, in its copy. It never merges.
- `project.pull`: what is new on GitHub comes into the branch that is open in the user's folder, all of it or nothing.
- The pretend agent solves by keeping both. `leave the marks` and `slowly` in the words of the user change that (`fake_solve.rs`). Screens: `?full&clash`, `&solved`, `&left`, `&onpull`, `&manyfiles`, `?full&pair`, `?full&newclash` (`demo-clash.ts`), and `node test/clash.mjs`.

### Where a task works

Moving work out of a project copy checks destination conflicts before writing. If a file cannot move, keep the original copy. A chat with no project can still leave files in its original folder.

In `crates/protocol/src/folder.rs`. A task has `Task::works`:

- `folder`: in the project's own folder, the usual way. What the agent does is there at once. There is nothing to merge and
  nothing to check, so it ends as `state: "done"` (changed files) or `"answered"` (none), never as `"ready"`. `task.merge` refuses.
- `copy`: in its own copy, with Review and Merge as before. Automations always start so, unless `AutoPlan::works` says `folder`.
- `alone`: a chat without a project. `Task::project` is `""`, so `projects.get(task.project)` finds nothing: expect that
  everywhere a task's project is shown.

`Task::folder` is the whole path where a `folder` or `alone` task works, for "Show in Explorer". It's null for a copy, and for
a chat without a project as long as it made no file.

Calls and what the screen shows:

- `task.start { ..., works }`: null means what the project had last (`Project::works`, null there means `folder`). When it's
  given, the project remembers it. With `project: ""` it starts a chat without a project at once; the rest of the fields is the same.
- `task.place { task, project, works, bring }` (reply `Task`): goes on somewhere else in the same chat. Give a chat a folder:
  `project.add { folder }` first when it isn't a project yet, then `task.place` with that id. Take it away: `project: ""`,
  `works: "alone"`. Between folder and copy: the same project, the other `works`. `bring`: its files or changes come along. Nothing
  that is already there is overwritten. The chat gets `task.placed { from, to, project, folder, brought, stayed }`: one quiet line, and
  `stayed` (`path`, `why`) opens under it. It refuses while the agent works, a question is open or a merge waits.
- `task.undo { task, from, files, look }` (reply `Undo { undo }`): takes out what *this task* changed. `from` null: everything.
  `from` a `snapshot`'s `commit`: back to before that message. `files`: only these, as `FileChange::path` names them. First ask with
  `look: true` (changes nothing) and show the result, then the same with `look: false`. `undo.back`: are as they were. `undo.part`: only the
  task's part is out, later work of the user or another task in the same file stays. `undo.left` (`path`, `why`): not touched, and why.
  `undo.maybe`: files of those two that changed while a command ran that didn't name them, so it can also be what the user saved then.
  The chat gets `files.undone { undo, commit }`, and `task.undo { from: commit }` takes the Undo back. It works for a copy as well.
- **Undo in a copy** (`task/undone.rs`, `git/src/swap.rs`): the button under an older answer, "Put the files back". The plan and `commit`,
  a snapshot of its own (`Git::mark`), are saved in `Extra::going` before the first file changes, as for going back in a chat. So after a
  crash the next start finishes it, also a file that was cut off, and writes the line once. Right after the line comes a `snapshot` of how the
  files are then. Taking it back goes from that snapshot to `commit`, and only for files that are still as in the snapshot. What changed
  since, also in a file that Git leaves out, stays and is in `undo.left`. An error halfway puts everything back to how it was. `task.restore`
  still works for older windows, and the window doesn't use it anymore.
- Changes panel: `task.files` and `task.diff` as before, and they show only what this task changed, not what was already there and not
  what the user or another task did. `FileChange::maybe`: it changed while a command ran that didn't name it, or while another task
  worked there, so it can also be theirs. Say so in a few words; don't hide it. A `path` can be a whole path (a file outside the folder that
  the agent edited), or end with a `/`: over 100 changed files in a folder that `.gitignore` leaves out, as one line without a diff.
- `Task::keeping { done, of }`: a command that can write waits until every file has a copy, for longer than a second. One quiet line. Both
  0: the count isn't known yet. The event `step.unkept { step, files, count, why, ran }` comes just before a step when files have no copy
  (each is told once in a task), or with `why` when no copy could be made at all. `ran: false`: the agent got that as the answer.
- `Task::no_undo` (`path`, `why`): files it changed that Undo can't put back: larger than 100 MB, only online in OneDrive, locked by
  another program, or not kept yet. Show it with the changes, before someone counts on Undo. Small files that `.gitignore` leaves out,
  and `.env`, do come back; they never go into a commit or a pull request.
- `task.lost { task, paths }` (reply `lost`: `files`, `count`, `bytes`): the same *before* something happens. Which of these files,
  folders or patterns (`*.mov`) nobody could bring back if they went away now. Without `paths`: of the whole folder.
- `Task::keeping` is the line above the box while a command waits for copies (`chat.tsx`, Busy), and `step.unkept` a line above the work (`rows.ts`). `Undo::maybe` makes the Undo window ask which of those files were yours (`folder.tsx`, Left); for one file from the list of changes the words under its name are enough. A path with a / at the end is a folder: no diff and no Undo of its own
- `Task::beside`: tasks that were already working in this folder when this one began. Only for one quiet line that offers an own copy
  (`task.place` with `works: "copy"`); nothing is blocked.
- **Kept files.** When Jetto recognises a deletion that Undo would otherwise miss, it tries to move the files to a holding folder on the same drive. These files stay available in Put Back after the project or task is removed. See [Undo limits](GAPS.md#working-in-your-own-folder-and-chats-without-one).
  For Settings:
  - `held.read {}` (reply `held { held }`): what is there now, the newest first. `title` of the task, `path` where it was, `at`, `bytes`
    (at least that much, for a very large folder), `folder`.
  - `held.back { id, name? }`: puts it back, or with another `name` in the same folder. Never over something that is there now: then
    nothing moves and the problem is `taken`. A folder goes into the one that is there now when no name in it is taken.
  - `held.delete { id }`: for good. Ask first, with the name and the size.
  - `Storage::held` in `storage.read`: all of it together, for "Storage and memory", and for one quiet line when `Storage::free` is under 5% of
    `Storage::size`. The list is `ui/src/set-held.tsx`, its demo `demo-held.ts` (`?helds` 500, `?taken`, `?gone`, `?stuck`).
  - The uninstaller asks `jetto-engine --held` for how much there is (`crates/engine/src/leave.rs`) and leaves the folder `aside`, with its
    list, so a new install shows it again. The second box, or `/DELETEHELD` with `/DELETECHATS`, calls `--held-delete`, also for other drives.
- `task.pull` and `task.push` work for a task in the folder as well: only its own lines, on a branch of its own. The branch that is open,
  the staged files and the other changes of the user stay as they are. `PullDraft::never` says what can't go along.
- `Task::also` (`path`, `task`): files that another task in the same folder changed too. Both tasks have it. A quiet line with the other
  task's title. Nothing is locked and nobody has to wait.
- `task.commit.draft { task }` (reply `CommitDraft { draft }`) and `task.commit { task, seen: draft.state, message, leave }` (reply
  `Task`): optional, one commit of exactly this task's changes on the branch that is open. `draft.left` never goes along (keys, or a part
  that can't be told from someone else's). Jetto prepares a commit from one recorded HEAD and updates a copy of the active index. It checks the original under Git’s lock before replacing it. Conflicted entries outside the commit stay intact. If the branch moves or staging changes, review the result before retrying. The chat gets `commit.done` on success.
- `task.save { task, path, to, over }`: puts a file of the task somewhere else, for Save as. Jetto checks the open source file and stages a complete, synced copy in the chosen folder. Without `over` it refuses to replace an existing file.

How it's built:

- `crates/git/src/desk/` knows who changed what in a folder of the user (a *desk*, with a key: the project, or the task for a chat
  without one). Everything of it is in `desks/<key>/` of Jetto's data: `log` (one line per look and Undo), `steps` (when an agent's
  step began and ended), the table of the last look (time, size and the number that the disk gives each file, so files that swap names show even when they
  look the same; `names.rs` reads that with the names, without opening a file), and `store.git` with the bytes. Nothing is ever written in the user's `.git`,
  except by `task.commit`. The first look takes what it can from the user's Git index, so it doesn't read every file.
- **What is kept** (`worth.rs`): the disk is the user's. Of files that nobody touched, at most 300 MB for a folder and never more than a
  twentieth of the free space, the smallest first, and only for a second per look; the rest has `Why::Later`, and
  `desk_ready` (`ready.rs`) makes those in rounds until there are none. A file that a step names is kept just before it, up to 100 MB. Each version is there once. `Git::desks_tidy` (once a day) throws out what nothing refers to
  and packs what looks alike.
- **Things that are about to be deleted** (`aside.rs`): `Ground::rescue` moves away only what `desk_lost` names, with one rename. It's in
  `aside/<task>/`, or in `.jetto-aside` next to the folder when that is on another drive; `aside/list/` has a file for each, apart from the
  task. It also works for a task in a copy, for what lies outside that copy.
- **Undo of a new name** (`homes.rs`) is one step: the old name comes back and the new one goes, or neither, also when the file had new text as well or came over another one. When something else has the old
  name by now, the file keeps its new name and stands under what stayed, with the reason.
- **A pull request from the folder** (`send.rs`): the change of the task is put into the newest `into` branch, file by file, in our own Git
  folder of the project (`blend.rs`, which the commit uses too). `tasks/<task>.sent` has how the task had each file at the last push.
- **Before a step** (`crates/engine/src/task/keeping.rs`): a command that can write waits for `desk_ready`, without a limit in time. It
  already goes on next to the agent from the first message, so mostly nothing is left to wait for. What only reads never waits
  (`commands/plain.rs`; anything it doesn't know can write). Without a copy of a file the agent hears which and why, once, and in Full
  access nobody is asked. Stop, or the end of the turn, ends the wait, and what waited never runs.
- **Who did it**: an edit names its files (`desk_before` first keeps what the user had in them). What changes while a command runs is of
  that task, by the time of the file, with `maybe` unless the command names it. Nothing ran: the user did it. Files outside the folder that
  an edit names are in the same table under their whole path.
- **When a time can't be trusted**: what an edit did is known by how the step left the file (`names::stamp`), without a clock. For a
  command only times say it. `clock.rs` knows if the disk has a clock of its own (a network drive, the folders of Linux inside Windows) and
  learns from each edit if that is the same as ours; the word stays in `clock` in the folder of the desk. When our own clock goes back,
  `steps` gets a line that says so, and which steps ran since a look follows from the order of the lines. In all those cases a change that
  can be of a command is `maybe`, so an Undo of everything leaves it and says so. An older Jetto skips the new lines and that file.
- `undo.rs` there is the only file that writes in the folder, and only where the bytes are still what the task left, or where a merge of
  three versions fits. The log records the plan before any write so the engine can attempt recovery after a crash.
- In the engine `Ground` (`ground.rs`) is either the copy or the desk. New code asks `self.ground()` and never `e.git.files` itself.
  `task/direct.rs` has the steps, Undo, commit and Save as, `task/shift.rs` is `task.place`, `loose.rs` the folders of chats
  (`Documents\Jetto\<title>`, hidden until there is a file in it; under `JETTO_DATA` in tests).
- `task.place` first puts everything in the new place, then saves the task there, and only then takes it from the old one. After a crash
  something can be in both places, never in none.
- A chat goes on in another folder with its whole memory: Codex takes the new folder with `thread/resume`, and Claude finds a chat from
  another folder by the path of its own file (`chat_elsewhere` in `claude.rs`). If an agent lost it, `chat_lost` tells it the chat again:
  a long one as its start and its newest part, with all of it in a file that the agent may read (`lost.rs`).
- Agents use the user's Git settings in the project folder when its programs are allowed. Copies and restricted folders use the strict Git guard. Jetto’s Git commands have separate hook and filter protections.

New words to handle in lists: `TaskState` `done`; `Body` `task.placed`, `files.undone`, `commit.done`; `Reply` `undo`, `commit_draft`,
`lost`, `held`.

### Work that runs somewhere else

A task can run on another computer of the user over SSH, in a Linux of WSL 2, or in the cloud of its agent: `Task::spot` (`crates/protocol/src/spot.rs`), with `works: "alone"` and no project. `task.start_at` is a call of its own, so an engine that doesn't know it can't start the task here instead.

- **Getting there** (`crates/computer/src/reach.rs`). The `ssh` of this computer does it, with the user's own settings and keys. Jetto reads neither. `BatchMode` and `StrictHostKeyChecking=yes` always win: a computer that ssh doesn't know, or one with another key, is refused, and nothing asks for a password. Only plain names go to `ssh`, after `--`. The shell of the sign-in there reads one fixed line (`OPEN`), and everything else goes in through the pipe as one line in which each word is quoted, for a plain `sh`. What that shell prints before our own `JETTO go` is skipped. WSL is the same without ssh.
- **The agents** (`crates/agents/src/there.rs`). Claude Code talks as it does here (`claude_there.rs`), so its questions and Stop work. Codex uses `codex exec --json` (`codex_exec.rs`), one process for each message. That can't ask before a step, so Ask me is refused for it. It keeps its access until the turn ends, so less access stops the turn and goes on with less (`goes_too_far`). Its other drivers ask through a door on this computer, which nothing there can reach. Skills, tool servers and accounts of here don't go along.
- **Files there never mean files here.** A step has no `file`, a path is judged by its name (`there::place`), and nothing is rescued, kept or undone. What needs the files (Undo, Commit, merge, checks, a terminal, moving, going back, a question on the side, a review by an agent) is refused in words: `spot::refuses` in `crates/engine/src/spot.rs`. A new call that touches files belongs in that list.
- **The cloud** is `codex exec --cloud`, from Codex 0.175. It works from the repository on GitHub that the folder here comes from. Stop only ends our watching. Claude Code has a cloud too, but no program can start work there or follow it, so it isn't offered.
- **The list** is `computers.json`: `computers.read`, `computer.add`, `.change`, `.remove`, `.check` and `.folders`. Only `computer.check`, `computer.folders` and a task connect.
- **The window**: `spots.ts` (what is chosen, small), `spot-menu.tsx` (the menus and folders there), `set-computers.tsx` (the page in Settings, Agents and models, Other computers), `demo-spots.ts`.

Tests: `cargo build -p agents --example pretend-ssh`, then `crates/agents/tests/there.rs`. That made-up `ssh` has a made-up computer behind it. A test never gives the name of a real agent to a real `sh`: the PATH of the computer that runs the tests counts too, and then the real one starts.

### Where a task stands: the branch in the folder, and how far a copy is behind
For the title and the panel of a chat. `crates/git/src/stand.rs` (only reads, never waits for a hold), `crates/engine/src/stands.rs`.
- `Task::head: Head | null`, only for `works: "folder"`: what is open in the user's folder. `Head { branch, commit }`: `branch` is
  the name, or null when no branch is open (detached HEAD), and then `commit` is the short id. A new repository without commits
  has a branch and no commit. null: not known yet, or no Git of its own (also a project inside a larger repository).
- `Task::behind: number | null`, only for `works: "copy"`: how many commits `Project::base` (or `Task::from`) has that the copy doesn't. `0` is up to
  date. null: not known yet, merged, in the archive, a folder without Git, or a copy that didn't begin on that branch (a pull
  request). Counted from the newest commit of the project whose files are those the copy began with, or was brought up to by a
  solve or after a merge (the `clean` tree of `Extra.start`), within the last 5,000 commits.
- Only for tasks that did something since the engine started (they have a worker) and tasks a window named in
  `git.look { task }`: with 5,000 old tasks a switch of branch would otherwise be 5,000 changes. A task without a worker
  doesn't get one for this; its task in the hub changes (`Engine::stands`).
- Looked at in the round of `clashes.rs`: after each turn, when a window connects, on `git.look { task }` (reply `Done` at
  once, the answer comes later as a `task` change; send it with the open task when a chat opens or the window comes to the
  front), and otherwise every 30 seconds, only while a window is open. Per project one `symbolic-ref` when a task works in the folder, and for copies one
  `rev-list` of the history only when the newest commit or a `start` changed, plus one count per copy that is behind. A
  folder that can't be read keeps what was known. Only a change goes to the windows (`TaskStands`, internal).
- Never saved (`store` leaves both out), so after a start both are null until the first look.
- The window: `ui/src/stands.ts` turns both, with `Task::solve`, into the branch in the title and the lines at the top of Changes
  ("3 behind main", "Merges cleanly" only at 0 behind, "Would clash"); missing says "not known yet", behind without a clash found
  says nothing about merging. `task-title.tsx` sends `git.look { task }`
  when a chat opens and when the window gets the focus; a no (an older engine) is ignored. Demo (`demo-stands.ts`) with `?full`:
  `&uptodate`, `&behindwork`, `&detached`, `&unknown`, `&looking`; `node test/gitfacts.mjs`.

### Branches: where a task begins, and another one in the folder
`crates/git/src/branches.rs`, `crates/engine/src/branches.rs`, `ui/src/branches.tsx` (the menu, read with the other pieces right after the start).
- `project.branches` lists them, the newest commit first, and only reads. A branch of a remote is there with `remote`, unless it's on this computer too. It doesn't ask the internet: it's what the last fetch of the user knew.
- **Where a task begins.** `from` in `task.start` and `task.schedule`, only for a task in its own copy. `Task::from` keeps it, only when it isn't `Project::base`. That task merges into, is compared with and makes its pull request for that branch. So for a task ask `Engine::project_of(task)` and never `hub.project(&task.project).base`; what it gives is never saved. In the window that is `baseOf(task)`. A branch that is only on a remote becomes one here first, because the work has to go back to something.
- **Another branch in the folder** (`project.branch.open`, `project.branch.new`): `git switch`, never with force, no stash, and no branch is ever removed. All checks come first, and each refusal says what to do. `--no-overwrite-ignore` has to stay: without it Git writes over a file that `.gitignore` leaves out, such as `.env`, and says nothing.
- **A task that works there.** The switch holds the desks of all projects in that folder, also of one that is a part of it, and only then asks if a task is busy. A message of a task goes to its agent after a look at its desk, so none can begin meanwhile. The order is first the desks, then the project, as in `desk/send.rs`.
- **Halfway.** Git stops with part of the files written when a filter such as LFS fails (`put_back`), and goes on past a file that another program holds (`catch_up`). Only a file that is exactly what Git wrote, or exactly what was committed, is touched then. A folder of one branch can be a link in the other, so nothing is read, written or deleted behind a link (`link_before`), and an old file only goes when `git ls-files -o` says that the open branch doesn't have it (`left_over`). Not after a power cut: then it's as after any `git switch` that was cut off.
- **Names** are of other people. One is only used when `for-each-ref` said it, behind `--` or as a whole `refs/...`. Never `symbolic-ref --short`: with a tag of the same name it gives `heads/<name>`; use `open_ref`. A new name goes through `branch_name`, and on Windows two that differ in capitals are one.
- The window keeps a chosen branch for the next task only (`setBegins`, `atBranch` in `works.ts`). Demo with `?full&folder`: `&manybranches`, `&oddnames`, `&unsaved`, `&halfway`, `&taskthere`, `&detached`, `&slowbranch`, `&heldfile`; `node test/branches.mjs`.

### proxy

```rust
/// Proxy interface for clients using network rules. This does not isolate programs running with the user's permissions.
pub async fn Proxy::start(rules: Vec<Rule>, unknown: Unknown /* Ask | Refuse */, company: ...) -> Result<(Proxy, events)>;
pub fn env(&self) -> Vec<(String, String)>;   // for the agent's process
pub fn allow(&self, rule: Rule);
pub fn refuse(&self, host: &str, port: u16);
pub fn set(&self, rules: Vec<Rule>, unknown: Unknown);
```

Read the events all the time: unread events hold up the task's internet. A yes for an unusual port names the port (`a.nl:8443`).

### documents

`kind(names)` classifies a folder from file names. `read(file)` gives a document as blocks and `compare(old, new)` describes changes. See `crates/documents/src/types.rs`.

- Run these operations outside the main thread and support cancellation. Malformed files can be expensive to parse.
- `compare` needs two files on disk. Put the old version in a temporary file with the same extension.
- Split large comparisons into smaller messages for the pipe.
- `compare` knows no PDF. Changed pictures, headers, comments, charts and layout are only named.

**A file that goes with a message** (`hand.rs`, with `pdf.rs`, `photo.rs`, `pages.rs`). `hand(&Order)` gives what an agent can use: Word, Excel, PowerPoint and PDF become `<name>.md` that begins with where the original is and what is left out, with the optional decoder HEIC becomes a JPEG of at most 2000 pixels, upright and without the place and other data, and an old CSV becomes UTF-8. A PDF page without text becomes a picture, through Windows (20 at most). `cannot(name)` has the line for kinds we know and can't read. Limits: 20 seconds, 4 MB of text, 5,000 rows a sheet, 200,000 cells; the agent is told what is missing.

- **The engine's side** (`engine/src/look.rs`, call `file.look`): it starts itself once more for each file (`--read-file`), the order over stdin, so a password is in no command line, log or file. Windows ends that program at 1 GB of memory or 40 seconds, and it can start nothing. Two at a time. Nothing of a document is ever read in the engine itself.
- What is made stands in `files/<id>/` and goes with the task, like a pasted picture. `files/<id>.look` says what the window knew of it, so a draft shows the same after a restart. A message gets `give`, not the original. Converted photos omit the original path. Sending an unread file after the warning can still give its original path to the agent.
- **What reaches the agent** of a file Jetto makes nothing of (`reaches` in `look.rs`): text goes along with Claude and ACP agents, or can be read. Of sound, video, archives and other files that aren't text, every agent gets the name and the place, and the line under the box says so. An SVG is read as text.
- **In the window:** `chips.tsx` draws the chips and asks `file.look`. Enter waits for a file that is being read, and doesn't send when it turns out to be locked or unreadable: you see that first.
- **HEIC** decoding is off for the beta. The reader suggests JPEG before loading the photo. The optional Windows `heic` feature retains the decoder and tests. On a Mac ImageIO of the system does it.
- Dependencies include `pdf-extract` (MIT) and optional `zune-heic` (MIT, Apache-2.0 or Zlib).
- Test files: `crates/documents/tests/files/make_pdf.py` says how they were made.

### Send feedback

The repository setting in `ui/src/feedback-open.tsx` controls whether the feedback action appears. If enabled, `feedback.tsx` opens a prefilled GitHub issue in the browser. The URL can share its title and text with GitHub before submission. Remove private details first. Images and longer text use the clipboard. The demo flag is `?repo`.

### Chats from other programs, and what was said

`crates/old`: `list(&Places)` finds the chats and reads only a small part of each file. `read(agent, file, cwd, keep)` makes one chat into our events. `Places` holds the folders, so a test never looks at the real ones. What it reads is data: it only becomes text, steps and diffs, never an answer, a permission or something to run. Sign-ins and settings are never read.

`crates/engine/src/bring.rs`: `old.look` lists per project, `old.bring` makes the tasks at once and copies the messages after it, one at a time and as a quiet job. Opening a chat that isn't copied yet copies that one first (`need`). A chat is known by its session id, so twice makes no doubles. One that got longer over there is read again, as long as you didn't go on with it here. `OldFrom.on` says that you did.

The first message goes to the same agent in a **copy** of the session (`--fork-session`, `thread/fork`), so the file over there stays as it is. When the agent doesn't have the session anymore, or its folder is gone, a new session begins with the old chat as history, and the chat says so.

`crates/store/src/words.rs`: `Words` is a file of its own (SQLite FTS5) beside the chats, and can be made again from them at any moment. The engine learns new messages when it has time and again right before a search. Every word has to begin with what you typed. `said.find` gives the message (`seq`) and its sentence. A window opens a chat at that place with `spot.go(task, seq)` (ui/src/said.ts).

### The browser tab of a task

Local previews check the resolved path before opening a file. The same rules for hidden files and recognized sign-in filenames apply to full and partial reads.

Detached windows resolve the browser’s working folder from the task updates on their own connection. This keeps the first file usable even if the main window has yet to receive the same update.

When a chat creates its first file and asks to open it in the same turn, the engine tells the window where the file lives before sending the browser request. An empty chat still shows no folder. On Windows the main view uses `webview` and the page browser uses `browser/pages`. A launcher repeating the main profile in `WEBVIEW2_USER_DATA_FOLDER` would override both paths. At startup Jetto removes that redundant override from its process.
- Each page request belongs to one engine connection. The desktop sends its reply back on that connection. A reconnect drops any old reply and ends that wait, even when other windows remain open. The browser tracks active request IDs so a late cleanup cannot hide a page in use.
- **The page** is a WebView2 of its own (`apps/desktop/src/browser.rs`, `browser/`), never made through Tauri. So it has no command, no event and no address of ours, and its own folder (`browser/pages`) and processes. One profile for each project. One command steers it: `browser(task, project, what)` with `Do`. It tells what happens with the event `browser`.
- **It lies above the interface.** Nothing of ours can be drawn over it. `usePlace` in `ui/src/web.tsx` says where it stands, sees when a menu, window or message lies over it, puts a picture there and moves the page aside. A new kind of layer needs nothing, as long as `elementsFromPoint` finds it.
- **Navigation.** The task browser accepts local destinations (`site::is_local`). A user click can open another site in the system browser. Pages can load external resources. Preview only trusted content.
- **Html files** stand at `http://<task>.files.localhost/`, which only this tab answers. `site::answer` gives what a web page needs from the folder of the opened file and below. Never a name with a dot in front, never a list.
- **Links**: `openHere(url)`, `openHere({ path })` and `openLink(url)` in `ui/src/browse.ts`. The tab is there for every task in a folder, and for a chat without one when `hasSite(task)`. With nothing found it says how to begin and opens no page.
- **Pointing** (`webpoint.tsx`) happens on a picture, so nothing of ours is in the page. A note is `page-note-N.png` with `page-note-N.txt`, shown as one chip. In the text, all that comes from the page is JSON under a line that says it is data, not instructions.
- **Hidden pages** stay active while an agent uses them, even if a screenshot finishes after you switch tabs. When the agent finishes, the usual five-minute timeout for hidden pages applies. Jetto keeps the last picture and scroll position when it closes the page.
- **The agent uses the same page** with one tool, `page`: open, read, click, type, press, picture, errors, terminal (`crates/agents/src/page.rs`, at most 105 words). It's only told as a tool, never in a message.
  - **How each agent gets it**, without its settings and without a program or port of its own: Claude Code over its own pipe (`sdkMcpServers`, called `mcp__jetto__page`), Codex as a `dynamicTools` entry of `thread/start`. ACP agents get an http server on 127.0.0.1 with a random port and a secret for that agent, only when they say that they take http.
  - **The way**: `Out::Page` → `engine/src/page.rs` → `Push::Page` to the newest window → `browser/agent.rs` (`browser/agent.js` in a world of its own in the page) → `PageDone` → `In::Page`. The engine adds the task, the agent never names one. The window's program keeps this message to itself: the interface never sees it.
  - **The step** is `StepKind::Page`, its title in the past ("Clicked Start"). `pageLine` in `ui/src/plain.ts` turns it for one that runs, is asked or failed. Number and name both have to fit, so what the user reads is what happens. Its picture is `<data>/files/P<step>/page.jpg`, at most 1568 wide or high. The model only gets a picture when it asks for one.
  - **Asking**: Full access and Automatic go on at once. Ask me asks, also for a whole task or project (`AllowKind::Page`). Plan first asks before looking and refuses the rest.
  - **Your terminals:** `terminal` gives what the terminals that you opened in that task show. It's the same step with `Place::Outside`, and `isTerm` in `ui/src/plain.ts` knows it by its title. The engine answers it itself (`Terms::read`), so no window hears of it: the last 256 KB of the output, drawn as letters (`crates/engine/src/terms/text.rs`, so what you wiped or a program wrote over is gone), at most 18,000 signs, with the values of the `.env` files taken out before and after. It asks each time, also in Plan first and Automatic, and no rule covers it. Full access goes on at once. The step in the chat holds the text that the agent got. The agent can't type in a terminal. Screens: `?full&agentterm`.
  - Jetto labels page text as untrusted data and excludes recognised password and card fields from text extraction. Visible information may still appear in text and screenshots. Camera access and downloads require user interaction.
  - Out of sight the page draws for 20 seconds after a use and is then put away as always. The tab appears by itself (`hearPages`, `agentAt` in `browse.ts`).
  - Tests: `agents/src/real_page.rs` and `codex_more/page.rs` (installed programs, pretend servers), `acp/page_tests.rs`, `engine/tests/whole/page.rs`, `node test/window/agent.mjs` (real window, off screen). The test agent: `page: {"do":"read"}` in a message. Screens: `?full&agentpage`.
- Tests: `ui/test/web.mjs` with a pretend page (`demo-web.ts`, `?site`), and `node test/window/browser.mjs` with the real window, off screen. Its own small kit is `test/window/kit.mjs`.

### Chats in a window of their own, and side by side
- Moving a chat waits for its pending page notes. The destination uses the note numbers already in the draft to keep each picture paired with its text. A cancelled drag ignores the click from that same release.
- **One place.** A chat is open in one place: the main window, next to the main chat, or its own window. `elsewhere(id)` in `store.ts` says if it has its own window, and `go()` then brings that one to the front instead of opening the chat twice.
- **The window** is the same program, the same WebView2 (one data folder) and the same page with `?chat=<task>`: `mine` in `store.ts`. It loads no sidebar, start screen, settings or overview. What would open those goes to the main window (`away`, `windows.tsx`).
- **Desktop**: `apps/desktop/src/chats.rs`, one command `windows` with `Do`. Labels are `chat-<n>`, and `<data>/windows.json` keeps chat, place, on top and width. A place on a screen that is gone moves to one that is there. They come back after the main window was drawn.
- **Rights**: `capabilities/chats.json` is a part of what the main window may do. A new permission for the main window isn't there by itself.
- **The pipe**: every window has its own connection (`link.rs`, by label). It ends with its window. The engine answers a message and a question once, whoever asks. Events for one window go with `emit_to`, and the page listens on its own window only.
- **Closing** hides the detached chat while its page saves the message, attachments and page notes. It also waits for the text of files that isn't saved yet, and for a new name on its way, because that takes the text along (`settled` in `drafts.ts`). A chat that moves out of the main window waits for them too. The chat still owns the draft until its matching `done` reply. A failed save brings it back. A second failure or 15 seconds without a reply asks before discarding anything. Reopening cancels the pending close. If the main window cannot copy the draft into storage, it keeps the returned text and files in memory and warns the user. The main window reads the unsaved text of the chat's files once more (`newer`): what it knew from before was older, and its next letter would have replaced the newer text. An editor that opens meanwhile waits for that, also when the store is slow.
- **Side by side**: `row` in `ui.ts` (ids, and which is active), `split.tsx` draws it, `beside.ts` puts a chat in or takes it out, `dragchat.ts` is the dragging. Every chat needs 480 px. Too narrow, then as many as fit are drawn, always with the active one, and the others come back with the room.
- **For every part inside a chat**: `const { on } = useCol()`. Only the active chat may listen to keys, fill `act` or be found by Ctrl F. Forget it, and a key works in two chats.
- **Notifications** come once, from the program, not from a window (`shell.rs`). A click opens the window that has the chat. `news.rs` makes the words and buttons once: `toast` as XML for Windows (`toast.rs`), `card` for Linux (`linux_notify.rs`, the freedesktop service over D-Bus with `zbus`) and Mac (`mac_notify.rs`, the notification centre). A click gives the same text everywhere (`open|task`, `allow|task|question`, `deny|task|question`) to `shell::act`. A button's name is the whole answer, never just `allow`, and it counts only on the card that is shown now (`news::Cards`), once: so a click never answers the next question. Linux only takes a click signal from the bus name of the service that showed the card, forgets all cards when that service starts again, and talks to it on a thread of its own. On Mac each question has its own request, and Allow needs an unlocked Mac. Without a service, or on Mac before or without permission and outside an app bundle, `notify-send` or `osascript` shows the words without buttons.
- Tests: `ui/test/windows.mjs` (demo, `window.fromWindow` plays the desktop), `node test/window/windows.mjs` (real windows, off screen), and `chats.rs`.

### Speaking a message

- **The way of the sound.** The page records (`ui/src/dictation.ts`, with `ui/public/listen.js` in the sound part of the browser), `apps/desktop/src/dictation.rs` passes it on, and `jetto-dictation` (`crates/dictation`) writes it down. It goes through memory and pipes only: no file, no network, no log. The engine isn't part of it.
- **A program of its own**, started when you press the microphone and ended when the words are there. So its memory comes back, nothing of it runs at the start, and an error in the C++ can't end the window or the engine. It runs below normal priority on half of the threads.
- **The program needs `--features speech`** and CMake: `cargo build --release -p dictation --features speech`. Without that feature only its library is built, with the tests and a pretend recogniser. `.cargo/config.toml` keeps it from being made for the processor of whoever builds it.
- **In every installer** it stands beside the engine. `packaging/speech.mjs` has the one way to build it, with flags that keep local paths out of the C++, and `node packaging/speech.mjs check <program>` starts a built one without a model or microphone. Every packaging script stops when it's missing. It's part of the installer and not a download of its own, because it adds only 1.4 MB there and then has the same version, sum and signature as the rest. The models are the large part, and those are fetched after a click. Uninstalling on Windows removes them too. The updater doesn't ask for it, so a later version can still bring it in another way.
- **The button** (`mic.can`) is there when the program stands next to the window, the processor has AVX2, FMA, F16C and BMI2 (Intel and AMD), and there is a microphone. Windows counts them, elsewhere the page does. Neither opens one.
- **Models.** Parakeet Ultra for 25 European languages, Whisper small for the others and as a smaller download. `MODELS` in `dictation.rs` has fixed versions with size and SHA-256. They come from Hugging Face after a click that shows the size, into `dictation` in the data folder. Settings shows one line with one button: the model for your language. The other one, the sizes and the makers' names (a licence asks for those) are under "Smaller model, and who made them". What is on this computer or on its way always has a line.
- **The microphone** opens only for a page where it was pressed less than 20 seconds ago (`Do::Mic`, then `allow`). WebView2 would keep that answer in its folder and never ask again, so `only_now` tells it not to. With `JETTO_POS`, so in tests, it's always refused.
- **One run at a time.** Pressing it in another window, or removing the model, ends the run that goes on. Its page hears why (`Why::Elsewhere`, `Why::Removed`) before the program is stopped, and closes its microphone. When it hears nothing, its next piece of sound is refused, and it closes it then.
- **It goes with its page.** A window that closes, a page that is read again and a page that crashes end the program (`leave`), also when it was just starting. So does quitting (`quit`). When Jetto itself crashes, its input closes and the program ends by itself.
- **No word gets lost.** What takes the sound is ready before the microphone opens. At Stop the microphone closes at once, but the page waits for what was heard until then (`last` in `listen.js`, at most 3 seconds): on a busy page that can be a whole second of speech.
- **The words** come where the cursor is when they are done, through the same edit as typing, so Ctrl Z takes them back. When you type somewhere else by then, the cursor stays there. After you left the chat they go to its draft. Nothing is sent.
- **It stops by itself** after an hour, when the window is put away and when the microphone is unplugged. What was said until then is written down.
- Tests: `ui/test/dictation.mjs` (a made-up microphone and program), `ui/test/speak.mjs` (clicks; `src/demo-dictation.ts` makes the sound), `cargo test -p dictation`, `cargo test -p jetto dictation`.

### Windows notification sounds

- **Settings → General → Notifications.** The master switch and all five choices start off. Turning the master on while no alert is chosen also chooses questions, completed tasks and failures (`set-general.tsx`, on that click only). Choose questions, completed tasks, failures, automation alerts or the first tray reminder. Muting keeps those choices, the text and the buttons. Windows decides whether eligible alerts make a sound.
- `apps/desktop/src/sounds.rs` saves one versioned record in `notification-sounds` per profile. Missing, damaged, unreadable and old one-byte records stay quiet. A stale edit reloads the saved choices. After a failed write, sound stays off for this session until the user retries that change or mutes the master.
- `news.rs` and `news/history.rs` remember alerts before focus and mute checks. An engine reconnect can restore a visible alert silently. The desktop matches question IDs, task results by chat, state, time and sequence, and automation run IDs. The main window also reads standalone turn completions. It holds a sequence number for a known chat until the next task update, removal or reconnect. Detached chats do not produce another alert. History resets on app restart. Pauses lack a unique ID and can sound again.
- Silent tests in `ui/test/sounds-events.mjs` and `ui/test/settings-click.mjs` cover individual choices, failed saves, restart and two simulated windows. Rust fixtures cover toast buttons, reconnects and 5,000 old tasks. Actual playback and Windows mute still need a manual check.
- **While Jetto is in front** there is no notification of the system. `in_window` in `shell.rs` sends the news to the main page (`jetto-news`), and `ui/src/news.ts` shows one small message with Open. A question or a failure is said when another chat is open, a finished chat only when its row isn't in view. `news_sound` plays the sound for the same choices. In tests nothing plays. A screen reader hears the change of each task from `speak.tsx`, so that message is mute for it. Test: `ui/test/news.mjs`.

### What an agent started goes on

On Windows, `crates/agents/src/kept.rs` identifies local services and visible applications that can continue after a turn. Programs started by timed-out commands normally stop. The engine allows time for a reported local service to start.
- **Stop** ends everything of its own turn. What went on from an earlier turn stays.

It then goes on until the user stops it, the task is merged, put away, archived, deleted or moved to another folder, its project goes off the list, or Jetto ends. Undo, sleep, another agent or setting don't end it. After a restart nothing starts by itself.

- **Process tracking.** Windows job objects track programs across turns. `Out::Kept` hands a continuing program to the engine. Programs managed outside the tracked group may need to be stopped separately.
- **Agent shutdown.** Claude Code and Codex handle background commands differently. The adapters coordinate stop requests and turn completion with the engine.
- **Engine.** `crates/engine/src/task/programs.rs` exposes `Task::programs` and keeps restart details in `Extra::programs`. `task.program.start`, `.stop`, `.forget` and `.look` manage the list. Restart runs the saved command with the user’s permissions after a click. Keep credentials out of commands.
- **A dead link.** After each turn the last answer is read for local addresses. One where nobody listens gets a line "isn't running".
- **Files.** In the user's own folder, what it writes after the turn belongs to no task: it isn't counted, and Undo leaves it alone. In a copy everything counts. During an Undo it stands still (`Kept::pause`). When it keeps a file to itself the turn is still done, and a note says that the changes couldn't be counted.
- **Connections.** The engine checks process membership when handling incoming connections.
- **Screen:** `ui/src/runs.tsx` (one line each above the message box and in Review, more than two fold), a globe in the sidebar, and its memory in Settings, Storage and memory (`Load::goes_on`). Demo: `?full&runs`, see `demo-runs.ts`.
- Tests: `kept_tests.rs`, `real_goes_on.rs` (the installed Claude), `tests/codex_more/goes_on.rs` (the installed Codex), `acp/tests.rs`, `crates/engine/tests/whole/programs.rs`, `ui/test/runs.mjs`. Always a free port. The fake agent: `serve: <command> || <answer>`.

### Going back in a chat, branches, and another agent
`crates/engine/src/back.rs` (where a chat can be cut, only reads), `task/back.rs` (does it), `branch.rs`, `task/goes.rs` (limits and the summary), `Store::branch`, `Git::twin`, `ui/src/goopen.tsx` (menus), `goopen-chat.tsx` (the lines in the chat, read with the chat) and `goback.tsx` (the windows).

- **Going back** (`task.back.look`, `task.back`): the chat that goes on is a new file with the first part. The old file stays whole, as a `KeptPart` in `Task::kept`, so nothing is ever taken out of a chat. The swap is one line in the list of tasks. Then the files follow with the same code as Undo. `Extra::going` says so until that is done, so after a crash it goes on by itself. `seen` are the files the user saw: when it would be others, nothing happens. `leave`: files that the user leaves out. A task that works is stopped first. What waited goes along with the newer part, and comes back in the box.
- **Bringing it back** (`task.back.undo`): the two swap. What was said in between is kept in its place, or goes when nothing was said. Going back twice without a word in between is one newer part.
- **What the agent forgets**: `Body::Point` stands before each message with the agent's own place. Claude Code starts with `--resume --fork-session --resume-session-at`, Codex with `thread/fork` and `lastTurnId`. Others, old chats, and Claude when it summed up the chat after that message, get a new chat of the agent with what was said until there as text (`Forgets::Told`), and the window says so first.
- The files stay after a merge, after a move to another place, and when the newest code came in after that message. Commits stay in Git. The window names these before you choose.
- **A branch** (`task.branch`): a new task from a message, or from now. In a folder it works in that same folder, with the files as they are. With an own copy it gets a copy that begins at the same commit, with the files of that moment. Its first line says where it works.
- **Another agent**: `task.handover` gives the summary, `task.move { handover }` takes what the user made of it. The model menu of a chat also lists the other agents on this computer. Choosing one opens the same window, with that agent and model.
- **After a limit** (`task.goes_on`): per task, off by default. It goes on 20 seconds after the limit starts again, also after a restart. When the moment isn't known, it says so.
- The test agent answers "what do you know?" with every message it was told (`fake_memory.rs`). Tests: `crates/engine/tests/whole/back.rs`, `real_back.rs` and `codex_more/back.rs` (installed programs), `crates/git/tests/twin.rs`, `ui/test/back.mjs`. Screens: `?full`, `&backodd` (`demo-back.ts`).

### A suggested next message, a question on the side, and going on after a restart
- **A suggested next message** (`Out::Suggests`, `Change::Suggested`): only what an agent sent by itself after its turn. `hub.rs` keeps it in memory for new windows and drops it with the next message or turn. It never goes in the chat file. The message box shows it (`offer` in `composer.tsx`): Tab or a click puts it in the box. Claude Code sends `prompt_suggestion` only when it is started with `--prompt-suggestions`, and each one is an extra request on the plan of the user. Jetto doesn't add that, so with Claude Code nothing shows now. The test agent: a message with `suggest: ` and some words.
- **A question on the side** (`crates/engine/src/aside.rs`, `aside.ask`, `ui/src/aside.tsx`): a temporary copy of the agent's chat answers one question and ends. Claude Code: `--resume --fork-session --resume-session-at` with `--no-session-persistence`. Codex: `thread/fork` with `ephemeral` and `excludeTurns`. The copy ends at the last `Body::Point`, so never in a turn that goes on: what was said and done since goes along as text. When that place is gone, the whole chat goes along as text, once. Every step comes to `allows`: reading in the project, and nothing else, also with Full access. Only a web search of Codex doesn't come by there: it is on in a copy when the chat itself may search without a question (Automatic, Full access), because other tools would mean that nothing of the chat is reused. Subagents, which the adapters otherwise let through, are refused there. Model, effort and tools stay those of the chat, because the agent's company can then reuse what it still has of it. The window keeps the questions until it closes. In the chat file comes only a `Body::Usage`, so it counts for the limits and in Settings, Usage. Other agents have no documented copy like this, so `can` and `canAside` leave them out.
- **Going on after a restart** (`crates/engine/src/again.rs`, `again.set`): off by default, in `again.json`. `recover.rs` asks it for each turn that was cut off. It only goes on when the agent has the newest message of the user in its own file of the chat (`agents::told`: Claude Code's `.jsonl` and Codex's rollout, as often as it's in ours), and then with "continue where you stopped", never with the message again. That it said it read the message isn't enough: it can end before it saved it. Other agents have no file we can read, so their work waits. A first message that wasn't confirmed waits, as before. Each time is on the disk before the agent starts. Work that is cut off again within ten minutes waits for the user, and so does work after three times since the last message of the user: turns that begin by themselves don't count as new work. A Stop is kept there too, for when Jetto ends before the agent did: with the number of the turn, or of the next one when the agent hasn't begun yet. It's forgotten when the next message goes to the agent. Automations have their own way and are left out.
- Tests: `suggested.rs`, `aside.rs` and `goes_again.rs` in `crates/engine/tests/whole`, `ui/test/aside.mjs`. Screens: `?full&guess`, `&asidefails` (`demo-aside.ts`).

### More than one account, limits of the user, and what a project brings

New drafts remember their project, account, agent and model. If a choice disappears, the user can choose another before sending. Overview routes an existing draft back to New task. The reset shortcut uses the task’s account and is hidden for a mixed selection. See `ui/test/agent-disappears.mjs`, `ui/test/accounts.mjs` and `ui/test/chats.mjs`.

Live usage updates change only the reporting account. A partial report can update one meter while leaving another current reading in place. Sign-out clears the readings. Missing or invalid usage percentages cannot supply a budget check.

Codex discovery requests `includeHidden` on each page and stops at a repeated cursor. If the first request fails, it retries the ordinary list. Hidden models with a version number (`gpt-5…`) come last without a remark, the others are left out. They keep their original IDs and effort choices, and cannot replace the default. A regular entry wins if the same ID occurs in both groups.

Claude plan readings can arrive as named limits or as rows with percentages. A missing reading is shown as unavailable. When an account check finishes, a changed reading received during the check takes priority for that account unless it signed out or became unavailable.

Folder trust is separate from Git’s warning about folders belonging to another account. On add, move or import, `git/src/folder_programs.rs` reads local and worktree program settings and the shared hooks directory. Only descriptions and a fingerprint reach the dialog. `project.trust` checks the fingerprint again before atomically saving the choice under the app's data folder. Changing the folder, matching settings or regular hook contents invalidates it. A normal clone with sample hooks needs no choice. A changed or undecided project starts restricted. The engine selects the strict agent guard for terminals, agents and restarted programs. Internal Git calls keep their existing hook and filter protections and suppress named drivers. Restricted folders cannot start Git LFS or submodule downloads through Extras.

- **Accounts** (`crates/engine/src/accounts.rs`, `protocol/src/accounts.rs`, Settings, Agents and models: `ui/src/set-accounts.tsx`). An account is a name and a settings folder. Jetto starts the agent with `CLAUDE_CONFIG_DIR` or `CODEX_HOME` set to it, and the user signs in with the agent's own program. Jetto reads no sign-in. `""` is the usual account. `account.use` sets which one new tasks of a project use, `task.start` takes `account`, and `Task.account` says it. The window asks `asAccount`, `eachAccount` and `accountOf` (`ui/src/accounts.ts`).
- **Another account in a chat** is `task.move` with the same agent: a new session with the handover, and the window says so. Nothing moves by itself. `account.remove` only takes it off the list. `account.wipe` deletes the folder, and only one that Jetto made.
- **The same skills for another account** (`plugins/same.rs`): links to what the usual account has. A server with a key in its settings isn't taken along, and the window names it. Plugins of Codex can't be shared.
- **Limits of the user** (`caps.rs`, `task/capped.rs`, `ui/src/caps.tsx`). None by default. Tokens or money per task, day or week, or a percentage of a limit of the plan. `AgentInfo.counts` says what an agent really tells, and the window offers nothing else. At the limit the running step ends, the agent stops and one question comes (`Task.capped`): `more`, `free`, `other`, `stop`. `other` is never sent: the window opens the handover. Automations stop the same way.
- **What a project brings** (`plugins/brought.rs`, `ui/src/brought.tsx`). Skills in the project and servers in `.mcp.json`. Until a yes Claude Code and Codex start without them. The yes is for the exact content, so one that changed asks again. `brought.read` gives what each runs, `brought.answer` sends the `stamp` of what was shown. CLAUDE.md and AGENTS.md work as before.
- Tests: `tests/whole/accounts.rs`, `tests/whole/caps.rs`, `plugins/brought_tests.rs`, `plugins/same_tests.rs`, `agents` `real_tests::accounts` and `codex brought` (the installed programs on pretend servers), `ui/test/accounts.mjs`. The demo has `?accounts`, `?caps`, `?capped`, `?brings` and `?brought`. `JETTO_FAKE_USE=<tokens>` lets the fake agent use tokens per step.

### How full a plan is, in every place

`ui/src/usage.ts` is the one source for what a limit says. `limitNow(key, limit)` gives a state (`full`, `soon`, `fresh`, `lasts`, `used`), the colour of its meter and the words: `line` (Agents, accounts, model menu, and the sidebar on hover) and `short` (the sidebar, empty while there is room). The sentence of the Usage page comes from the same state in `usage-head.ts`, which only loads with that page. `pace()` keeps the first reading since the last reset per account (`rateKey`): after 10 minutes it either knows when the plan runs out, or that the speed so far reaches the reset ("should last"). Before that nobody promises anything: "91% used, starts again at 19:03". `planNow(agent)` is the same for the fullest limit. Tests: `ui/test/unit.mjs` ("say the same about a plan") and `ui/test/usage-meter.mjs`.

**Saved resets.** `crates/agents/src/codex_resets.rs` asks Codex's own app server: `account/rateLimits/read` has `rateLimitResetCredits` (`availableCount` from 0.141, `credits` with `id` and `expiresAt` from 0.143) and `account/rateLimitResetCredit/consume` takes `{ idempotencyKey, creditId? }` and ends with `reset`, `nothingToReset`, `noCredit` or `alreadyRedeemed` (this key had already used one). An older Codex leaves the first out and refuses the second with -32600. Any other error can come after OpenAI took it, so it counts as not known.
`crates/engine/src/resets.rs` makes one yes use one reset. `reset.look` gives an offer with a key, the same one to every window; `reset.use` takes only that key. Key and credit are in `resets.json` before Codex gets them, and leave it only with an answer that says how it ended, or when a look shows that this credit is gone. So a double click, a second window, a lost answer and a restart all end at the same key, and nothing is sent again by itself. When `resets.json` can't be read, no key is made at all. Before a use the engine looks once more: another account (its unsettled key stays for when it's back), a limit that started again meanwhile or a credit that is gone stops it. After it, the new numbers replace the old ones, and `TaskLifted` (inside the engine only) lets tasks go on that may do that by themselves, with messages held for that limit.
For Claude there is no such way, so nothing asks for it and Jetto never calls Anthropic for this: `ui/src/resets.tsx` only opens claude.ai. When you come back to the window, `reset.back` asks Claude Code once for its limits, with the same check as always, and what waited goes on when none is full anymore.
Tests: `cargo build -p agents --example pretend-codex`, then `cargo test -p engine --test whole resets`. `JETTO_FAKE_CODEX=<that program>` gives an engine with `--fake` a pretend plan for Codex; its accounts are folders with a `pretend.json`. In the window: `node ui/test/resets.mjs` with the demo.

The graph at the top of Settings, Usage (`ui/src/usage-graph.tsx`, numbers in `burn.ts`) shows each plan's current window: the time from its start (reset minus 5 hours) to its reset, and how full it got. The line goes only through numbers that were seen: the start of the window at 0%, the highest number of each hour from `usage.read` (placed at the end of that hour; an hour that began before the window is left out), the first reading that `pace()` counts from, and the number of now. The dashed part is the pace of `pace()`, so it runs out at the same minute as the sidebar says. When the account in use runs out, the account of the same agent with the most room takes over at that pace, until the one in use reaches its reset, an account that ran out starts again, or all are used up. Before the pace is known, nothing is drawn ahead and the panel says it is too early. A plan without a reset time has no window to draw and is named under the graph. Each agent has its own panel on one shared time axis; each account has its own colour in the order of the plan rows. Hover or the arrow keys give the numbers of a moment, and the Table view lists them all. Demo: `?use=58,30@3.9,off&burn`; pictures: `ui/test/usagegraph-shots.mjs`; tests: `ui/test/unit.mjs` ("the usage graph").

`Meter` in `ui/src/kit/kit.tsx` draws how full a plan or a chat's memory is: a conic arc from a light to a deep step of one colour over a soft disc of that colour, from 85% or when it runs out a stronger step of the same accent (brighter in dark, deeper in light, never amber or orange) with the words next to it in bold, red when used up. The Codex logo is the Codex mark in its own gradient (#B1A7FF, #7A9DFF, #3941FF, from Lobe Icons). It never turns; a new number glides through the registered `--mp` property. `Ring` stays for progress that counts down or up (checklists, merges, CI).

### Plugins: everything agents can use

A screen of its own (`ui/src/plugins.tsx`, view `{ at: 'plugins', item? }`), next to the usual sidebar. What the search of Settings finds in it opens as a page of Settings (`{ at: 'settings', page: 'plugins', item? }`), so the list of Settings stays. Tabs for All, Apps, Plugins and Skills (an app is an MCP server, or one with a key of the user, below; the word MCP stays on the page of one and in the search), a search (`/`), a page for each, and a right-click menu. One row for the same thing in both agents, with a switch for everywhere and one for each project. **No file of an agent changes for a switch**: Jetto starts the agent without it.

- **Reading** (`crates/engine/src/plugins/read.rs`). Only files, so opening the page starts nothing. The homes are a setting (`Homes`): an engine with `--fake` or with `JETTO_DATA` reads none, unless `JETTO_PLUGS_CLAUDE` and `JETTO_PLUGS_CODEX` name one. A broken or far too big file costs only itself. Values of environment variables, headers and arguments that could be a secret never leave this file; names do. Links inside a project aren't followed.
- **Choices** are in `plugins.json` of Jetto, what was heard about servers in `plugins-seen.json`. `Plugins::for_start` reads the files again right before each start and gives `agents::Plugs`. An agent that runs already is started again, in the same chat, with the next message after a switch (`Worker::other_plugs`), and not while its subagents work.
- **Claude Code:** `--settings` with `skillOverrides` (by the folder name, only its own skills), `enabledPlugins` and `deniedMcpServers`; added servers through `--mcp-config`, with `${NAME}` instead of a value. **Codex:** `-c skills.config=[...]` (by the name in the text) and `-c mcp_servers={...}`. Codex refuses to start when a server is switched off that it doesn't know, so only what was just read is named.
- **No switch, and the row says why:** a skill inside a plugin (only the whole plugin), connectors of the Claude account, and what a project brings until the user says yes to it. Plugins of Codex have a switch that is off until the user turns it on, so Codex starts without them by default.
- **Does it work:** `mcp_status` of Claude and `mcpServer/startupStatus/updated` of Codex, in a chat or with Check (`agents::try_servers`). Check sends no message to a model and starts only the servers that were asked for. (`allowedMcpServers` of Claude never lets a server of a plugin through, so then all others are denied by name.)
- **Signing in** (`agents/src/plugsign.rs`, `plugins/sign.rs`, `ui/src/plugsign.ts`). The agent does it and keeps what comes of it, so Jetto has no token to keep or lose. Claude Code: `mcp_authenticate` over its pipe gives the page, `mcp_status` says when it works, `mcp_clear_auth` signs out. Codex: `mcpServer/oauth/login` of `codex app-server` and `mcpServer/oauthLogin/completed`, and `codex mcp logout`. Both also do it for a server that only Jetto gives them, which `claude mcp login` can't. Both use PKCE and come back to 127.0.0.1 or localhost. The engine sends the page to the windows (`plug_signin`), and only the one that asked opens it, after a check that it is https. Nothing that a program or a service said about a sign-in is shown or kept: only our own words. `PlugSeen.sign` remembers in, expired or refused. After a sign-in an agent that runs starts again with the next message (`Plugins::signs` in its stamp). Taking out a server signs out first.
- **The services** (`catalogue/services.json`, drawn by `ui/src/findmore.tsx`). Only servers of the service itself, with the page where the address was read (`docs`) and when (`checked`), and a few of the community with their licence. Names and our own icon, no logos: those need permission. Before a release: open each `docs`, look whether the address in `add.text` is still on it, and change `checked`.
- **Adding** (`link.rs`). `plugins.look` only reads the text. `plugins.add` sends back what was shown (`runs`), and the engine refuses when the text would run something else. A text with a key in it is refused. With "The agents themselves" the shown `claude mcp add` or `codex mcp add` runs. Only what was added here can be taken out.
- **Adding a skill or a plugin** (`crates/engine/src/plugins/skills/`, `ui/src/addskill.tsx`, `skillfacts.ts`). `skills.look` gets one and keeps it in memory with a stamp; `skills.add` only takes that stamp, so what an agent gets is what was shown. Nothing of it runs on the way.
  - *From where* (`get.rs`): one of ours, the catalogue, a public GitHub project, a `SKILL.md` at an https address, or a folder. GitHub is asked for the commit and the list of files, and then for each file at that commit, with the `curl` of the system: https only, no other address followed, sizes looked at first. At a link with a version, `doubt` asks for `compare/HEAD...<commit>`: GitHub gives a commit of anybody's pull request under the name of the project, so one that isn't `behind` or `identical`, and no tag, gets a warning and no maker. At most 400 files, 15 MB together and 5 MB each, the same as in `refresh.mjs`. Links, programs, unsafe names and files that differ only in capitals are refused.
  - *What is told* (`look.rs`): commands that run by themselves, tools it allows without asking, files that can run, the licence. A top that can be read in two ways is refused, because hooks could hide in it: `top` takes only plain `key: value`, and anything else (quotes, escapes or a name around a key, everything one step deeper, a map between braces, tabs, a second top) is `ODD`. `skills/tests.rs` has the list.
  - *Where it goes*: `skills/<name>` of Claude Code, and `~/.agents/skills/<name>` for Codex. `skills-added.json` has a print of what was put there. Remove only moves a folder that still has that print, and Undo puts it back. One that was changed is the user's.
  - *Changed later*: one of somebody else that isn't what the user said yes to is off at the start of an agent until it was looked at again (`Plugins::kept_now`). Ours that the user changed just works.
  - *Plugins of a collection*: `claude plugin marketplace add` and `claude plugin install`, or `codex plugin add`. The name of the collection of Codex is read from `codex plugin list`, because it differs with the way you signed in.
- **Our own skills** (`skills/ready.rs` and `skills/ready/*.md`): eleven, each with the reason in `ready.rs` why it does more than a normal message. The list in `ui/src/demo-skills.ts` has to be the same; a test looks at that.
- **The catalogue** (`catalogue/skills.json`, `ui/src/catalogue.ts`, `findmore.tsx`): an index of skills and plugins with maker, our own line, source, licence and a fixed commit. No copies. `node catalogue/refresh.mjs` brings the numbers up to date (Anthropic's own install counts, the public page of skills.sh, stars of GitHub), and with `--versions` also the commits, after checks of size, links, hooks and permissions. Read what changed before you commit that. The app itself asks for nothing in the background. The order is by place among the same kind of number, because installs and stars can't be compared.
- **One row in the window** (`ui/src/plugs.ts`). The engine gives skills and servers one id for both agents. A plugin of Codex has an id of its own, `codex-plugin:<name>`, because Codex switches its plugins differently (all or none, off until switched on). The window puts `plugin:<name>` and `codex-plugin:<name>` together as one item with a part for each, and the page of a plugin has a switch for each agent. Skills and servers keep one switch for both.
- **The page of one** (`Detail` in `ui/src/plugins.tsx`): one column like Settings. A header with the mark, name, maker, state, description and one button (Turn on, Turn off, or Look at it for what a project brings), then What it can do, Works in (each agent, its switch when it has its own, and what a check said), What it can reach (runs here or online, the names it reads, the honest line on what goes where), Version and source, and a quiet Remove at the bottom, or how to remove it in the agent when Jetto didn't add it. Version, maker, what a plugin brings by name and the tools of a server come from `More` (`plugs.ts`), which the engine fills for what was added here (`PlugPage.skills`) and the demo for the rest (`demo-plugmore.ts`); without it those rows are left out. Pictures: `ui/test/plugpage-shots.mjs`.
- **Marks** (`ui/src/plugicon.tsx`, `brands.ts`, `marks.ts`, read with the screen): a known service by its name or address gets its logo, in all its colours when it has more than one (`marks.ts`, from the makers themselves; THIRD_PARTY.md says where). Everything else gets the quiet icon of what it is: a skill, an app or a plugin. Nothing is downloaded for a mark.
- **`/` menu:** the engine keeps the whole lists and gives the window them without what is off (`show_skills`). A skill that was just added is there at once.
- Integration tests use isolated settings folders and simulated services. See `crates/agents/src/real_plugs.rs` and `crates/agents/tests/codex_more/plugs.rs`.

### Connections: apps with a key of the user

The user adds OpenAI, OpenRouter or ElevenLabs once on the Plugins screen, and most agents here can use it (`ui/src/plugservice.tsx`: the row, the window for the key and the page with the choices, the costs and the limit). It was the page Connections of Settings; `go()` in `ui.ts` still takes that name. Aider can't: it takes no tools. The key isn't given to an agent, but any program with the rights of the user can ask the system for it.

- **The key** (`crates/connect/src/keys.rs`): in Windows Credential Manager, the macOS Keychain or the Linux Secret Service, and nowhere else. `connections.json` has the rest: what was chosen, the user's limit and what was spent each day. A key leaves the engine in one place, `web.rs`, to the fixed HTTPS address of its service. It goes to the `curl` of the system over its input, never as an argument, in a file or through a redirect.
- **What an agent gets** (`crates/agents/src/makes.rs`): the tools `make_image` and `speak`, the same way as the page in the browser tab. Claude Code gets them over its own pipe, Codex as a tool of the chat, and an agent of the ACP from an address on this computer that is only for that chat. One that takes programs and no addresses gets `jetto-engine --tools`, which passes on to that address (`acp/bridge.rs`). No setting or file of an agent changes. Without a connection none of it is told to an agent.
- **What it does** (`crates/engine/src/connect.rs`): `Out::Make` comes after the yes for the step. The engine asks the service, looks at the first bytes and the size of what comes back, saves it in `files/` of our own data and answers with `In::Made`. The words of a service are data for an agent, in a fence. Stop ends the request itself.
- **In the chat** (`ui/src/connect-made.tsx`): the event `made` comes when a request begins, with the size of the picture, and once more with the same id when it's there or didn't come. So its place is there from the beginning and nothing jumps. `connect.making` says whether it still goes on, which a chat that is opened later can't know, and gives the draft that some services send. `connect.stop` ends only this one and `connect.again` asks once more without the agent.
- **The tiles while it's made** (`tiles.ts`, `tiles-draw.ts`, `tiles-worker.ts`): waves of light run through small grey tiles, eight kinds that take turns, each with another direction and pace. When the picture is there each tile turns to its piece of it, and they close. A worker draws, about 30 times a second while waiting and every frame at the end, so the page has almost no work of it. Where a system can't do that, the same code draws in the page. Nothing is drawn off screen, in a hidden window or with less motion (then one wave stands still). It says nothing about how far it is, because no service does.
- **A yes each time** (`StepKind::Make`): Plan first refuses it, Ask me and Automatic ask, Full access lets it go. There is no "always allow", because each time costs.
- **Models of OpenRouter** (`crates/agents/src/through.rs`, `crates/connect/src/gate.rs`): OpenCode, Codex and Goose can use them by their own documented settings, given only to the program that Jetto starts. They get the address of a gate on this computer and a word for that one chat. The gate puts the key in on the way out, passes only what a model needs, and counts what it cost when the request goes away (`Bill`), because an agent can hang up right after the last event. No price is told as one too, and stands under the limit. Another program or a website gets nothing without that word. A question on the side, an AI review and a commit text go the same way (`way_of`). A task on another computer or in the cloud can't: the gate is only here.
- **To add a service**: a `Service` with its address and calls in `crates/connect`, a `ConnectService` in the protocol, and a line in `ui/src/connect-facts.tsx`.
- **Tests** use pretend services on this computer (`crates/connect/src/pretend.rs`) and a made-up key under the name "Jetto test". With `--fake`, `JETTO_FAKE_SERVICES` says at which port they are.

### Words for users that wait for the owner's yes

What a feature without a yes needs in the guide stands in a comment, so nobody sees it on the page: at the end of `docs/guide/what-changed.md` (charts and visuals) and in `README.md` under Build on Windows (speaking). `docs/GAPS.md` has one heading for each feature, so it goes with that heading.

### Small everyday things of a chat
- **A whole chat as a file** (`chatfile.ts` makes the words, `savechat.ts` reads the chat and saves or copies it): it reads all parts from the engine itself, and says so when one can't be read, so a file never misses a piece quietly. `safe` in `chatfile.ts` takes out keys, tokens and passwords by how they look or what they're called (the engine already hides the values of `.env` files), writes the home folder as `~`, and leaves only the place in the project of a path in the task's folder or copy. The thinking of an agent and what commands printed don't go along. `save_text` in `apps/desktop/src/main.rs` opens the window of the system and writes only where the user picked. The recording has `savedTexts` for it, and `?nosave` for a user who cancels.
- **Edit and send again** (`editme.tsx`): `task.back` and then `task.send`. The files go back too unless you take the check mark away. When the second one is refused, the words are in the box. When it gets no answer because the engine restarted, they stand in the chat as "Not confirmed as sent", so they can't go twice. What you type stands in `editing` (`editkept.ts`), one for each message, because a row that scrolls out of view isn't drawn. What you changed is kept under `draft:<chat>:edit` until you send or cancel it. That name makes it go along to a window of its own, and makes a quiet update wait while its field stands in the chat (`inView`).
- **Ctrl Shift T** (`reopenKey` in `windows.tsx`) goes through `shut` in local storage: chats that were archived, put away, or closed beside another or in their own window. Deleting has Undo, so it isn't in it.
- **Ctrl 1 to 9**: `chosen.order` gives the chats as the sidebar has them, also when it's hidden. In `theme.ts` it's one shortcut with a range (`holds`), so all nine change together.
- **Enter while an agent works**: `enter` in the settings, read by `lined` in `composer.tsx`. Alt Enter does the other one. An answer to a question doesn't look at it.
- **Web addresses**: `--lnk` in `tokens.css` is the blue of every `a[href]`, and nothing else gets it. Your own message goes through `Linked` in `linked.tsx`, which uses the same `Link` as an answer. Tests: `test/links.mjs` and `test/links-click.mjs`.
- **Favourite models**: `agentPrefs.fav`, as `agent:model`. The star in the model menu, or `*` on a model.
### Menus, small words and empty states
`ui/src/kit/kit.tsx` (`Menu`, `groups`, `Empty`), `task-menu.tsx`, `side-project.tsx`, `menus.tsx` (right click), `frame.tsx` (`Toast`, `ToastSlot`), `ui.ts` (`say`, `unsay`, `unsayAs`), `ask.tsx` (`tell`).

- **Menus** are built with `groups(...)`: a quiet line between groups, no empty group, and every red item last in a group of its own. An item that can't be done now is left out, not greyed. Keys: arrows, Home, End, Enter, Esc, and a letter goes to the next item that starts with it. What few people need every day stands behind one line with a list of its own (`into` of a `MenuItem`: "Open in" and "Copy or save" in the menu of a chat). Enter or the right arrow goes in; Esc, the left arrow and the line on top go back. With one choice left, that one stands there itself (`few` in `task-menu.tsx`). The menus of the sidebar are read when the pointer or focus first comes to the sidebar, so the first right click opens at once.
- **One name per effect.** On your message: "Edit and send again" (the message becomes a field in its own place, `editme.tsx`; sending goes back to it and sends the new words), "Go back to this message…" (the chat goes back, `goBack`), "New chat from here" (`branch` from that message). "Send as a new message" is a button in that field: its words and files go to the end and the chat stays. Where the field can't open, the menu has "Edit as a new message", which puts them in the box. The whole chat: "Continue in a new chat" (`branch` from now), "Ask on the side" and "Hand over to another agent…" stand in the menu of the chat and in the right click next to its messages, not on a message.
- **Small words** stand in one `.toast-a`. In a chat it sits in the `.toast-in` slot at the top of the dock, in line, so the chat gets shorter instead of being covered; elsewhere at the bottom of the main area. It is placed again when the words change or the window resizes, not on a timer. `say(text, { undo })` adds Undo (Ctrl Z), `say(text, { act })` another button. `say(text, { bad: true })` is an error: it has a warning mark, stays 10 seconds, and an ordinary message doesn't push it out. `tell()` offers "Try again" only for commands in its `again` list, which set something or stop something; a message or a new task isn't in it, because the box keeps that text. One offer per task, automation or project: anything new sent for it takes the old offer away.
- **Empty states** use `Empty`: a title, at most one line of help, one button. Shaded inside a page with other things on it, plain (`k="page"`) for a page with nothing else, `k="low"` for a search without a result. Screens: `?full&still` (no automations), `?noplugs`, `?empty` (no projects).

### Pin, archive and Later

`Task.put` (crates/protocol/src/chats.rs) says where a task stands. `task.pin`, `task.archive`, `task.later`. `crates/engine/src/later.rs` brings tasks back: at a time, when a limit starts again, or when CI is done. A task that fails or asks something comes back by itself (`task/put.rs`). Archive stops the agent, and a message brings the task back. The window asks `shelved(task)` (ui/src/store.ts) before it shows a task in a list. The actions with their Undo are in ui/src/putaway.ts.

## Agent and Git integration

### Claude Code

- Permission requests use the agent’s callbacks and the engine’s responses. Agent behaviour varies by version.
- On Windows, job objects let the engine stop programs started during a turn. On Linux and macOS every program starts as the leader of its own process group (`crates/agents/src/job_unix.rs`). The job is that group plus what below it made a group or session of its own while a parent still linked it, found through `/proc` or `ps`. Ending sends SIGTERM, waits 400 ms, then SIGKILL. The engine ends all jobs when it stops or gets SIGTERM, SIGINT or SIGHUP. A program that left our groups and lost its parent isn't reached while the engine runs.
- **After an engine crash** (`crates/agents/src/leftovers.rs`). Windows: every agent, check and terminal has a `Job` that Windows closes with the engine, so nothing more is needed. The engine isn't in a job itself: a sign-in and Git can open the user's browser, and that must not end with Jetto. Linux: `main.rs` calls `leftovers::start` right after `engine.lock`, and it ends the agents of runs that didn't end cleanly. Only programs that Jetto started itself as an agent (`leftovers::agent`, right after each spawn), not what they started: a browser, editor or tmux that an agent opened has the same mark and the same group, and can hold unsaved work. A program ends only when all of it fits: its number and start moment stand in `started.json` with the same boot id, its own environment has `JETTO_RUN=<random id of that run>.<disk>.<number of the data folder>`, it leads its own group, and it's a program of this user. The look and the signal go through one pidfd; without pidfd (before Linux 5.3) nothing ends. So a reused number, and a list that was changed or copied from another data folder, point at nothing. If the engine itself has an old mark, Jetto was opened by something an agent started, and nothing ends. SIGTERM, 400 ms, SIGKILL. A clean exit removes its run from the list; `started.json` isn't in backups. macOS: with the first agent the engine starts itself as `--guard-agents`. That hears the number and start moment of each agent through a pipe, and when the pipe closes without `end`, it ends those agents the same way. `PR_SET_PDEATHSIG` isn't used: it fires when the starting thread ends.
- The adapter supports delivery now, after the current step or at the end of the turn.

### Git

- Jetto maintains a project mirror. Each task copy is a shared clone of that mirror with the origin removed.
- The engine keeps snapshots outside the task copy and checks for links leading outside it.
- Merges check for overlapping edits and occupied paths, including ignored files. Before changing the branch, Jetto writes a journal, reserves HEAD and the branch with `update-ref --stdin`, refreshes the index and runs `read-tree -m -u`. A refused reservation leaves the files alone.
- Recovery stops on an unreadable journal or linked parent. Independently staged changes stay in place with their backup. A possible partial write is saved in Put Back before restoring the original. Undo saves ambiguous versions in the desk log. If recovery stops after writing the original contents, the next attempt restores the saved modification time through the same file handle. This can reset a later timestamp-only edit to those same bytes.

## Every screen size

The layout tests cover windows from 480 × 400 to 3840 × 2160, including portrait and ultrawide layouts. They check light and dark themes, scaling, enlarged text, longer translations, high contrast, clipping, overlap and target sizes. Include new screens in the size tests.

## Never a visible terminal

On Windows the shared process launcher in each crate uses `CREATE_NO_WINDOW`. Tests check direct uses of `Command::new`. Run browsers headlessly and desktop tests off screen with a temporary data folder and the pretend agent. Stop only processes started by the test and identify them by process ID.

## Component index

| Extra part | Files |
| --- | --- |
| Codex | `crates/agents/src/codex.rs`, `codex_told.rs`, `codex_waits.rs` and `alive.rs` next to it, `crates/agents/tests/codex.rs`, `fixtures/codex` |
| What an agent did, in plain words: a command that only writes files is "Writes index.html" | `ui/src/plain.ts` |
| Proxy for agents | `crates/proxy` |
| Documents: text and changes of Word, Excel, PowerPoint, CSV | `crates/documents` |
| Files tab | `ui/src/filetab.tsx` (folders, finding, menu, dragging), `searchtext.tsx` (text in all files), `fileacts.tsx` (make, rename, move, delete), `editor.tsx` and `fileedit.tsx` (change a file), `preview.tsx` (one file: text and Markdown, and the choice of viewer), `see.tsx` (what the viewers share), `tree.ts` (what is open and read, rows, finding; one `Tree` per task), `filetab.css` |
| Terminal tab | `ui/src/term.tsx` (the terminals of a task, the agent's commands), `shellview.ts` (one screen of xterm.js: colours, keys, links, acks), `term.css`. Read when the first terminal opens |
| Subagents | `crates/protocol/src/subagents.rs`, `crates/agents/src/chat_helpers.rs` (Claude), `codex_helpers.rs`, `fake_crowd.rs`, `crates/engine/src/subagents.rs` (the list, from the chat's lines) and `task/subagents.rs`; `ui/src/subagents-open.ts` (what is open, always read), `subagents.ts` (the list and its words), `subagents-line.tsx` (above the message box, and in the chat), `subagents-panel.tsx` (the list, and the chat of one), `subagents.css`, `demo-subagents.ts` |
| Changes panel | `ui/src/changes.tsx` displays the selected file and diff on demand. |
| Details of a question ("What Claude wants to do") | `ui/src/details.tsx`, read when you ask for it |
| First start: the one line on the box for the agent of the box, "Other agents", what each needs, a first message that waits | `ui/src/firstrun.tsx` and `firstrun.css` (read after the first screen: `AgentsAtStart`, `OtherAgents`, `Compare`, `Examples`), `early.tsx` (a message sent before its agent is ready: a chat with an id that begins with `~`, kept in `localStorage` under `early` until the engine takes it, which then puts its task in the same place; `early.f` in `store.ts` answers for it, because the engine doesn't know it), `firstrun-facts.ts` (install pages, commands, the texts per agent), `signin.tsx` (sign-in in the line), `start.tsx` (where the line goes), `ui/test/firstrun.mjs`, `firstrun-shots.mjs` |
| Message box: `@`, `/`, the plus, send later, own prompts, memory of the chat | `ui/src/composer.tsx` (the box itself), `prompt.tsx` and `prompt.css` (all lists, read after the first screen; class names begin with `pmt`), `mention.ts` (where `@` and `/` begin, and how a path is written), `mode.tsx` (how much it may decide), `demo-prompt.ts`, tests `ui/test/box.mjs` and `prompt.mjs`. `/` opens the whole list. The plus opens what you add to a message (`ADDS` in `prompt.tsx`) and one line for your prompts and the skills; a letter behind it searches the whole list. Engine: `crates/engine/src/find.rs` (finding), `skills.rs`, `crates/git/src/names.rs` (the names), types in `crates/protocol/src/prompt.rs` |
| How much an agent may decide, and "Always allow" | `crates/engine/src/rules.rs` (the table of the four settings), `commands.rs` and `commands/` (reads a command: what it does, what it runs, what nobody can tell), `allow.rs` (what exactly a rule covers, and the list on disk), `task/allowed.rs` (a step goes, asks or stops), types in `crates/protocol/src/allow.rs`. Window: `ui/src/first.tsx` (what new tasks begin with, the choice at the first start, the line above the box), `mode.tsx` and `modemenu.tsx` (the menu, read after the first screen), `set-allowed.tsx` (Settings, Permissions), `FromNowOn` in `wants.tsx` (the arrow next to Allow once), `demo-allowed.ts`. Tests: `commands/tests.rs` (the table of tricky commands; add a row for every new trick), `allow/tests.rs`, `crates/engine/tests/whole/allowed.rs` |
| Overview and search | `ui/src/overview.tsx`, `ui/src/palette.tsx` and their own css |
| Settings: pages, sidebar, search | `ui/src/settings.tsx` (Appearance, Shortcuts, Agents, search), `setkit.tsx` (what every page is made of), `theme.ts` (what can be chosen), `settings.css` |
| Settings, pages in their own files | `ui/src/set-general.tsx` (with `set-general.css`), `set-support.tsx` (help tiles, versions to paste via `about.ts`), `set-models.tsx`, `set-rules.tsx`, `set-usage.tsx`, `set-resources.tsx`, `set-held.tsx`, `set-privacy.tsx`, `set-project.tsx`, with `setdata.ts` (calls, numbers in words) and `setpages.css`. What new tasks of one project start with: `starts.ts`. For the demo: `setdemo.ts` |
| Where a task works, and chats without a folder (screens) | `ui/src/works.ts` (which tasks work directly, the group "Chats", names), `where.tsx` and `where.css` (folder and "In its own copy" at the box), `inplace.tsx` (read right after the start: the line under an answer, the place next to the title, the line above the box when another task works in the same folder), `folder.tsx` and `folder.css` (read when needed: the windows of Undo and Commit, files that were made, giving a chat a folder), `addproject.tsx` (clone or start from nothing), `demo-folder.ts` (`?full&folder`; `?copies` lets new demo tasks start in a copy of tidepool); test: `ui/test/folder.mjs` |
| Getting a new copy ready | `crates/engine/src/setup/` (`found.rs` reads the project, `own.rs` the ignored files, `runs.rs` what a command runs of the project, `spare.rs` keeps an installed `node_modules` ready), `crates/engine/src/task/ready.rs` (one task), `crates/git/src/ready.rs`; `ui/src/setup-list.tsx` (`SetupEditor`, the list itself), `setup.tsx` (window and question), `ready.tsx` (the row in the chat), `setup-open.tsx`, `setup.css`, `demo-setup.ts` |
| Settings, where each page is | `ui/src/settings.tsx`. The list on the left has nine pages. Four more open from a line on one of those (`in` in `nav`, settings.tsx, and `Into` in setkit.tsx): Bring chats over and Help and support on General, How each model did and Other computers on Agents and models. The search finds each page by its older names too. |
| Own pictures and glass (10% by default, saved choices take precedence) | `ui/src/look.tsx` (the choices), `picture.ts` (makes them small), `logo.tsx`, `glass.ts` (one still picture behind the app, tamed so that text keeps 4.5 : 1), `glass.css`, `battery.ts` |
| The icon in Windows | `ui/src/appicon.ts` (draws it in your colour, every size, for a dark and a light taskbar), `apps/desktop/src/icon.rs` (checks and keeps the pixels in `appicon.bin`, gives them to the window and the tray). The usual background is `icon` in `standard` (theme.ts) |
| Numbers and rules for Settings, in the engine | `crates/engine/src/house.rs` (the user's rules: `rules.read`, `rules.set`), `used.rs` (`usage.read`, from the chats), `load.rs` (`resources.read`, `storage.read`), types in `crates/protocol/src/settings.rs` |
| Installer, checks on GitHub, licences | `packaging/`, `.github/` |
| New versions of Jetto itself | `apps/desktop/src/update.rs` and `update/` (`source.rs`: where and which key, the only place; `release.rs`: the signed list; `here.rs`: fetching, sums and signatures with Windows' own parts; `unix.rs` and `portable.rs`: the same on macOS and Linux with curl and Rust; `swap.rs`: replacing the bundle, AppImage or folder there; `mend.rs`: a setup that was cut off), `crates/engine/src/calm.rs` (`engine.calm`), `crates/engine/src/format.rs` (data of a newer version), `packaging/release.mjs` (key and signature, `sign-all` for every platform), `packaging/owner.mjs` (the double-click files of the key holder: `NEW-KEY.cmd` and the `SIGN.cmd` it makes), `packaging/check-release.mjs` (whether a whole release is right, before and after signing and once it is out). Window: `ui/src/updates.ts` (state), `update.tsx` (the line and what is new), `set-updates.tsx`, `update.css`, `demo-updates.ts`. Tests: `packaging/test-update.mjs` (the real programs, the whole way), `packaging/test-owner.mjs`, `packaging/test-check-release.mjs`, `packaging/test-release-day.mjs` (the commands of RELEASE.md, from start to end), `packaging/test.mjs`, `ui/test/updates.mjs`, `ui/test/update-looks.mjs`. See [Release guide](RELEASE.md). |

## Installing and updating

An update without explicit consent to stop websites makes a final check at engine shutdown. If a website started since the earlier check, the window shows the warning again. Setup can reopen a verified installation after staging fails before a swap. Recovery preserves uncertain backups.

When free space is known, the updater checks both the download and installation drives. On Quit, setup starts only after the engine confirms shutdown. If GitHub returns 404 for the update list, Jetto treats it as no available update. If the listed installer is missing, automatic checks wait an hour before retrying. A manual check explains the missing download. Signature and integrity checks still apply.

Updates and feedback are off: Jetto has no public repository or release yet, so `RELEASES` and `KEYS` in `source.rs` and `REPO` in `ui/src/repo.ts` are empty, and the page hides what needs them. [Before the first release](RELEASE.md#before-the-first-release) says how to turn them on. With a key, only the public P-256 verification point ships with the app. A temporary local server and separate test key exercise delivery in isolated tests. Demo tests use an example repository.

Windows setup checks the destination even on a first install when both the program and data folders are missing. It checks for conflicting names, linked staging folders and an existing Jetto uninstaller. A setup marker identifies temporary files. After an interrupted first install, setup checks the bytes of files already in place against the ones it carries. Electron keeps temporary copies of the uninstaller and inventory for that check because they change when a later package drops a file. Conflicting or changed program files stop the retry.

An inaccessible lock stops setup. Failed restores keep the backup for another attempt. The Tauri window checks both recovery folders before cleanup and refuses to start the engine if restoring failed. Uninstall leaves recovery folders alone.

- **`node packaging/build.mjs`** makes `target/packaging/Jetto-<version>-setup.exe` (NSIS, for one user, no administrator). `--try <data folder>` makes one for tests without registry and start menu, `--version` gives that another number, `--sign` signs the three programs, the uninstaller and setup.
- **The default is Tauri** (40 MB). With `--electron` (160 MB), `apps/window/windows.ts` puts Jetto's name, icon and version in the Windows resources before the Electron fuses are set. Setup compares the numeric version. It also checks the uninstaller's product name, six UTF-16 characters including the terminator. Testing for eight, the length of the previous name, made setup refuse its own installations.
- **The list** (`windows-x64.txt`, next to the setup programs; `windows-x64.2.txt` for copies with the second key, see [Change the update key](RELEASE.md#change-the-update-key)): line 1 is the signature, the rest is JSON, signed as a whole. Nothing of it is read before the signature fits. `what` keeps a list for another system out.
- **Its own version** comes from the file version of `jetto.exe` (`here::version_of`), the same number that setup compares.
- **Installed copies.** The updater checks for the uninstaller beside the application. Standalone development builds do not update themselves.
- **Automatic checks** start a minute or two after launch, while agents are idle, then run daily. A failed check retries after an hour. The switch takes effect immediately. If saving it in `update/state.json` fails, Jetto offers Retry. The old setting may return on the next launch.
- **Restarting** for an update asks the main and detached chat windows about drafts. A missing reply, a change in open windows or a pending save blocks even an immediate restart. A delayed restart also waits for a minute without typing. A quiet tray restart also requires no unsent drafts or active work. Choosing Quit follows a separate path.
- **Cancel** clears a waiting restart and invalidates late replies. Before a postponed restart, Jetto checks again for running sites and asks before stopping them. Setup waits for the window lock. If `engine.stop` refuses shutdown, Jetto stops setup.
- **An engine of an older version** (`apps/desktop/src/old_engine.rs`) can still work when a newer window opens: after an update, or when the new version was put in its place by hand. The window reads its version from `by` in `format.json`, which an engine writes before it lets a window in. Only when that is older, and nothing works, waits or starts soon, it asks `engine.stopForUpdate` and starts its own once `engine.lock` is free. A refusal counts: it uses that engine and asks again every minute. It never ends one by force. During the restart itself the window holds `QUITTING` on every system, so that it can’t start the old engine again; every way back out of `install()` lets go of it.
- **What the window shows** comes from `phaseOf` and `whyOf` in `ui/src/updates.ts`. `whyOf` goes by the `kind` that `update.rs` sends next to `problem`, and reads the words only when an older window sends no `kind` (the unit test lists both). A copy that wasn't installed gets `kind: uninstalled` without a problem, and Settings then offers Get the installer; a build with nowhere to look sends no `kind` and gets no link. Being offline, a missing installer and a broken download are calm notes that stay in Settings. Only a failed install or a restart that didn't happen comes to the sidebar, once. Each failure offers one step: look again, or try the install again when the download is still there. A download shows in the sidebar only after somebody clicked Check now. Pictures of every state: `ui/test/update-looks.mjs` with `SHOTS=<folder>`; demo `?upd=<state>`.
- **Setup** gets `/S /UPDATE [/R] [/TRAY] /D=<folder>` and restarts Jetto on request, including after a refusal, except for unsafe folders and failed recovery. It leaves the reason as one word in `update/refused.txt` (`Tell` in `setup.nsi`, `refused` in `update-state.ts`, `because` in `update.rs`), and the next start says it once. A refusal waits for the window that started setup to be gone, because a second Jetto ends at once while the first is there. If setup already ended before Jetto quits, Jetto stays open and says why. A version that failed isn't tried by itself for a day.
- **Windows setup** unpacks into `.jetto-new`, backs up originals in `.jetto-old` and replaces `jetto.exe` last. Tauri's `mend.rs` checks for the staged `jetto.exe` to restore its six files. Electron leaves that signal for Tauri and stages the actual window as `.window`. `packaging/windows-files.mjs` supplies the names to NSIS and Electron's `jetto-files.txt`. A heading other than `Jetto files 1` stops setup with code 6. The uninstaller uses its own list and skips linked folders.
- **Recovery** uses `.jetto-new/.record`, written before unpacking. It marks each file as present, new or obsolete. After `.backed`, a retry restores backups and removes additions while `.window` remains. Once the window moves it removes obsolete files instead. After `.undone` it only cleans. Both folders are cleared by the record, which goes just before `installing`.
- **`JETTO_DATA` in setup** is only set while setup asks the engine something. A Jetto that inherits it thinks it's in a test.
- **`format.json`** in the data folder has a number and the version that wrote it. Raise `FORMAT` when an older Jetto would lose something that the new one writes. The older one then refuses, says so and changes nothing. Data without the file is number 1. `keep` also writes `format-copy.json` with the same text, first.
- **A damaged `format.json`** (`format::repair`, in `main.rs` after `engine.lock` and before the backup). Empty, zeros, cut off or not JSON: when the data says which format it has, the engine writes the marker again and says so in `engine.log`. `format-copy.json` says the number, if it's there; without it, only versions from before the copy kept the data, so at most 2. The list of tasks decides between 1 and 2: format 2 alone writes `scheduled`, `Task::send`, `Extra::removing` and a `schedule` in a queue; a list without any of them is something format 1 holds whole. Format 1 data then gets the usual backup. A copy with a newer number than this version's always stops it, whatever `format.json` says and also when that is gone; `keep` never writes over it. A lost `format.json` is what the copy says. Nothing is guessed when the copy is damaged too or can't be read, when the copy says 1 and the list holds format-2 rows, or when the list can't be read; neither when the marker is JSON with another shape (`{}`, `"1"`, `1.0`). Then the window says what to do, with Open data folder (`format::DAMAGED`, `connect` in `link.rs`).
- **Backup before a format change** (`crates/engine/src/backup.rs`). When `format::older` says the data has a lower number, the engine copies it, after taking `engine.lock` and before `Engine::open`, to `<data>-backup-<UTC date>` next to the data folder. It copies into `….partial`, syncs the files and renames the folder at the end. Leftover `.partial` folders are removed at the next start. `backup.json` inside says from which format, by which version and of which state (the `format.json` text, size and time of `list.jsonl`), plus the random id of the data folder (`<data>/backup-id`) and the user (uid, or SID on Windows). Only a real folder right in the data folder's parent, not a link or junction, owned by this user and with a plain `backup.json` that names this id and user counts as a backup or a leftover: only those are compared, rotated or removed. A `.partial` folder gets that mark before the copy starts. No new copy when the newest backup has the same state. The first backup of the change and the newest stay: a start that stopped after its backup and before the change can have written to the data, so only the first one has the bytes from before this version first ran. Left out: `accounts` (the agents' sign-in files: a restore needs a new sign-in), `ready`, `copies`, `snaps`, `mirrors`, `aside`, `trash`, `webview`, `browser`, `update`, locks, address and `engine.log`. A file or folder that disappears during the walk (such as `windows.json.new` after its rename) is skipped. Files are synced once, after the whole copy, before the rename. While it copies, the engine rewrites `backing-up.txt` every 5 s; while that is fresh, the window doesn't say the engine doesn't answer (`format::backing_up`, `say` in `link.rs`). With less free room than the copy plus 100 MB, or when the copy fails, the format stays and the engine stops. It writes why in `backup-needed.txt`, which the window shows (`connect` in `link.rs`), also after an earlier message, and in `engine.log`. Then the window starts no engine anymore, and closes with that message: opening Jetto again tries once more, so a failing copy isn't repeated every few seconds. Restore: [Go back to 0.1.0](guide/what-changed.md#go-back-to-010).
- **Tests.** `packaging/test-update.mjs` uses temporary data, an off-screen window, a pretend agent, a local update server and synthetic signing material. See [Installer and update limits](GAPS.md#installer-and-updates).

## Subagents

The code says helper, the screen says subagent. Orbit assigns planets from helper IDs in task creation order and resolves duplicate colours within groups of ten. Search and grouping preserve those assignments. The list puts questions first. Mixed tasks show only known launchers. Replay follows handoffs and checkpoints, without guessing from model names. The sidebar retains its regular status icons. Motion stops for hidden or offscreen icons and reduced motion.

- **The engine makes the list**, only from saved lines (`Subagents::add`), so it's the same in every window and after a restart. `subagents.read` gives it, and each change comes as `Change::Subagent`. The one with the higher `seq` counts. What an agent doesn't tell is None, and then the window shows nothing. There is no total and no percentage, because no agent says how much is left.
- `Task.subagents` is how many work now, `Task.asked_by` which one asks `Task.question`.
- **The chat isn't flooded**: the window reads it with `main` (without what subagents did, except their questions), and one subagent with `helper`. `Chat` in `store.ts` does both.
- **Background ones**: the turn ends at the agent's answer, but the task stays working while one works. When the last is done the engine waits 1.5 seconds, because the agent often goes on by itself then, and only after that counts the files and gives the task its last state.
- **Stop one**: `subagent.stop`, also ends those it started. Claude gets `stop_task`, Codex `turn/interrupt` on the thread of that one. `can_stop` is false when the agent can't, and then there is no button.
- **Not possible from outside**: a message to a running subagent. Claude Code has no call for it and Codex refuses it for its workers, so the window says that the agent passes it on.
- For trying it: with the fake agent a message with the word `subagents` (seven, one asks, one fails, two go on after the answer) or `fifty`. In the demo `?full&subagents`, `&fifty`, `&background`, `&subask`, `&nostop`, `&flood`. `node ui/test/subagents.mjs speed` measures fifty that all report.

## How much an agent may decide

- **Full access is the default**, also in an installation where nobody chose yet. The last choice counts for new tasks, and a project can have its own. `OnItsOwn` in the protocol is "Full access" on the screen.
- For adapters that report permission requests, the engine can respond automatically (`full_access`, `automatic` or `rule`) or wait for the user. Changes to the permission setting also apply to pending questions.
- Automatic evaluates recognised commands and asks when it cannot classify a step. This does not isolate a program or guarantee what that program will do.
- A saved rule matches the requested action, shell, inputs and selected file fingerprints. Changing those can trigger a new question. Only an explicit approval creates a rule.
- In the project folder, Automatic also asks about Git changes and changes to ignored files. Rules for a copy do not apply there.
- Merging and publishing have separate controls. Check the permissions of any automations you enable.

## Full access while nobody is there

- The first Full access warning appears before choosing a first task or continuing imported chats. A missing agent leaves the draft in place. Get Codex CLI opens the official installation guide. The ChatGPT desktop app alone is not treated as an installed standalone CLI.
- Full access can act without approval. Plan first waits for review. Check the task’s permission setting before approving a plan.
- An approved plan goes on with what the task was on before Plan first (`Extra.before_plan`, kept over a restart). A task that begins with Plan first gets it from the window (`after_plan` of `task.start` and `github.task`, `afterPlan` in first.tsx): the project's own, else the last choice, else Full access. An automation keeps it in `AutoPlan::after_plan`.
- A stricter setting cuts a step that runs and that it would have asked about. The turn ends, and the agent goes on in a new one, where it has to ask.
- **Deletion protection.** The readers in `commands/` classify recognised file operations without running them. `task/rescue.rs` asks `Ground::rescue` to preserve eligible files before a recognised deletion. If preservation fails, the engine can refuse the action and explain why. The chat offers Put Back through `step.rescued` and `held.back`. See [Known limitations](GAPS.md#how-much-an-agent-may-decide) before relying on recovery.
- **Our own files.** `crates/engine/src/own_data.rs` refuses edits and recognisable commands in Jetto's data folder, in every setting, before anything else is decided (`decide` in `task/allowed.rs`). With one line in `allowed.json` an agent could otherwise give itself permission. Copies of tasks, folders of chats, given files and what an agent keeps in another account (without its sign-in) stay open. It works out where a file really is, also for `\\.\`, shares of this computer, short names, `../..` and `/mnt/c` of a Linux here, and refuses an edit it can't work out. Its first lines say what gets past it.
- Jetto reads Codex shell commands as PowerShell on Windows and Bash on Unix. Explicitly identified PowerShell commands keep PowerShell rules on either system. File checks also depend on the operating system. For example, a quoted `*` can be a literal filename on Unix.
- `tests/ordinary.rs` and `tests/power_desk.rs` compare the classification with expected command behaviour in temporary test folders.
- **Choices**: `task/away.rs`. After a minute the agent hears that it decides itself (`question.waits` has the moment, `by` is `away`). A key or a click in the question stops that (`question.wait`), and `away.set` turns it off. The form of a tool gets no answer instead of an invented one.
- At the start the agent hears the same (`ALONE` in `crates/agents/src/lib.rs`). `JETTO_FAKE_AWAY` gives the test agent another wait, in milliseconds. In the demo: `?full&away`.

## Safety guidance for contributors

- Run without administrator privileges. Commands can use the current account’s permissions. Approval rules and project copies do not provide a sandbox.
- Validate paths against the target folder before reading or writing. Account for the way each tool interprets a path. Ask when the result is ambiguous.
- Check again immediately before changing files. Stop if the task is still working or the state has changed.
- Show the full action and inputs before approval. Make hidden characters and additional lines clear.
- Keep secrets out of diagnostics. If masking fails, discard the affected text.
- Treat files, tool output and messages from other people as untrusted data. Quoting helps separate that content from instructions, but a model can still act on it.

## Chat and panel behaviour

- **Continuing after a merge.** `Extra.merged` stays true until `Git::renew` finishes, including after a restart. The next message refreshes the task copy before starting the agent. The chat reports how many files changed.
- **The panel on the right** has parts: `openTab('changes' | 'files' | 'term')` and `tabs` in `ui.ts`. To show a file of a task anywhere: `showFile(task, path, line?)`, then `openTab('files')`. `act.attach(text, name)` puts text as a file in the message; the terminal uses it.
- **Output of a terminal doesn't go through the store's drawing**: `hears` in `store.ts` hands it straight to its screen. `terms` has what `World::terms` says.
- **Where a task works** is asked of the window for pictures, Explorer and the editor: `Link::task_folder` in `apps/desktop/src/link.rs`, a folder of the user or the copy. The page only ever names the task and a path in it.
- For both tabs: `ui/test/panel.mjs` (`node test/panel.mjs preview` does one part), and in the demo `?manyfiles` (a folder with 100,000 files) and `?noshell`. `demo-panel.ts` is the pretend tree and shell.
- **What is finished keeps its place in the sidebar, and goes to Earlier overnight** (`away` in `works.ts`, one rule for merged, done and answered): another day, 8 hours later, and looked at. Never while it's open, never when it needs you or was stopped. A message puts it on top of its project (`byTop`). Overview's Done leaves it out too. Pin, later and archive belong in `away`.
- **A long project folds under Older** (`sidebarLines` in `side.tsx`): from 16 tasks on, a project shows its newest 12 and puts the rest under its own Older line, closed until you open it (`older:<project>` in the kept folds means open). A question, a failure, work in progress, a clash and the open task always stay in view. Two tasks of one clash stand indented under a "Both change the same lines" line; a clash whose tasks aren't both in an open project stays on top (`PairNav`). The list only draws the rows in view, and fades at an edge where there is more to scroll. Overview shows 99+ above 99. Unless you dragged it, the sidebar narrows below about 1100 wide (244 at 900). `test/search-sidebar.mjs` and the unit test of `useLines` cover it.
- **Search** (`palette.tsx`) finds tasks, what was said in chats (`said.find`), files of the project you are in (`files.find`, in the copy of the open task when it belongs there), projects, commands of that project (programs its agent started, Run the checks again, your own prompts, the skills its agents named), settings (`settingsIndex` in `settings.tsx`, read the first time you type) and actions. What you set once for a project isn't in its menu but on its page, and here by name: its checks, getting copies ready, finding its folder. Ctrl Enter does the second thing of a row: Open beside for a task or a place in a chat, Open in editor for a file. A prompt, a skill, a file without an open task and "Start a task" only fill the box of a new task.
- **Merge from the chat** (`ReadyActs` in `merge.tsx`) takes the list as it was when the agent was done, or as Review last showed it. Changed since: only Read the changes is offered. `test/merge.mjs` plays all of this.
- **Motion** (`tokens.css`, `DUR` in `ui.ts`, `motion.ts`, `motion.css`). Three durations (`--dur-1` 120 ms for hover, press and menus; `--dur-2` 200 ms for panels, pages, tabs, switches, toasts and what comes in; `--dur-3` 320 ms for what settles or is done) and two easings (`--ease` for everything that comes, goes or moves, `--ease-io` only for what breathes). Only transform and opacity move; hover colours may fade. What closes takes 170 ms on an even curve (`OUT` in `motion.ts`): with `--ease` most of it would be gone within three frames. Anything new that opens belongs in the table `out` there, also when it's drawn in `document.body`; `leave` keeps it for the eye only, without clicks or focus. A file taken out of the box is the one thing whose width moves, so that its neighbours close up (`test/goes.mjs`). Hover and press answer at once and only letting go fades (end of `style.css`). `motion.ts` watches what React changed: lines of the sidebar glide to their new place (it keeps each line's `offsetTop`, which doesn't change when the list scrolls), the ground of `.seg`, `.tabs` and `.pl-tabs` glides from the old choice, and a mark that stops working pops when it becomes Ready, Answered or Merged. While an agent works its "thinking" words breathe and the sun of the planet glows a little (`data-alive` on `<html>`), never on the battery, in a hidden window or with less motion. The light of the planet (`light.ts`) keeps its own slower times. Left on purpose: the toast slot's height (the chat above it follows), the overview's own curves (`overview.tsx`), the height of kept-aside messages (`recovery.css`), the code box's Show more and the width of small progress bars. When motion is turned off, here or in Windows, what still moves stands in its place at the next frame (`calmed`). `test/motion-feel.mjs` measures every key movement frame by frame (normal and 4x slower processor), names layout shifts and movements of anything but transform and opacity, and with `RECORD=<folder>` keeps a GIF of each.
- **Staying at the end** (`List` in `chat.tsx`, `follow.ts`). Your own message always goes to the end. From there only you let go: `hands` knows the wheel, a finger, the scrollbar, keys and focus, and a scroll the browser made itself because the page was shorter for a moment doesn't count. Opening something holds its first line for a moment, after which the end takes hold again when it's still in view. `Glide` moves what was in view to its new place, one animation on top of the real place, so the length of the page never changes by it. Moves up to 40 px happen at once, so that Undo doesn't slide away from the mouse, with one exception: words an agent writes now (each new line glides up, added on top of what still moves, so the curve never restarts). A new message of yours settles into its place (it starts at 40% and 6 px lower). What you fold yourself is moved by `motion.ts` only, which keeps the line you pressed in its place: both at once moved the chat twice. `test/follow.mjs` writes down on every frame where the last row is. With `LATE=<folder>` every browser test that waited too long leaves a picture there.
- **Coming back to a chat.** Left higher up, it opens at that place. Left at its end, `ends` keeps its last row, how much of it you saw and your last message. When more came than fits in the view, it opens where the new part begins (`land`), with Latest as the way down. Otherwise it opens at its end. While you look at a chat it still follows its end, also when the window is behind another one. After a restart the window reads the 300 newest events. If the old row has gone, it starts below your last message. While you are still there, a change of font or width keeps the bottom of that message in place. When neither row can be found the chat opens at its end. `test/chat-news.mjs` checks both line breaks and scrolling away.
- **Files that come later** may not move the chat. `piece(load, room)` keeps the place of the panel and the line above the box until their file is there, and `pieces` in `main.tsx` are read before a chat opens: a new card in the chat belongs in that list. `useThere` keeps the chat as it was when a question comes before its card can be drawn. `p.slow(/file/)` in `edge.mjs` holds a file back.
- **A chat that is loading** (`Ghosts` in `chat-parts.ts`, `SOON` in `ui.ts`). The old screen stays for at most 200 ms after the press. Then the new chat opens with its title and grey lines, first while its files are read and then while its words are. Both count from the press (`Chat.asked`), so they don't blink in between, and a quick chat never shows them. `test/chat-loading.mjs` covers it.
- **Long chats** use the message index to give only the first row special spacing. When earlier rows scroll out of the rendered list, the next message keeps its height.
- **Code in answers** (`codebox.tsx`, read with the colours right after the start; `codeshape.ts` decides what a block is). The file comes only from what the agent wrote: after the marks (```` ```ts title="a.ts" ````, ```` ```ts:a.ts ````, ```` ```a.ts ````), from the `---`/`+++` lines of a change, or a first line that is only a name (`# scripts/seed.py`, then not drawn twice). A change counts the lines of each side from its `@@` parts. Numbers and the + and − marks are CSS (`data-n` and `::before`), so selecting and copying give only the code. Commands and output (`sh`, `console`, no language) get no numbers. More than 22 lines fold to 16 and grow open with `move`. Right click: Copy the code, Ask about this code. Selected text anywhere in a chat gets "Ask about this" and Copy above it (`chat-history.tsx`), which quotes it in the box with `act.quote`. `test/chat-code.mjs` plays all of it on `?full&codes`; `test/code-speed.mjs` measures a long chat full of code (`?many&codes`).
- **Keys of rows** have a colon (`m:12`), so that they can't be the same as the id an agent gave its answer.
- **Width.** `--wide` (code, tables, changes), `--row` (the rows) and `--box` (message box, dock) stand on `.chat`, `--box` also on `.start`. With `normal` they grow with the room from 676 to 820rem and text to 680rem, `narrow` is what normal used to be, `full` takes everything.
- **You get what you saw.** A merge, an Allow or an Undo is for exactly the state or step on the screen. If it changed, say so and show it again.
- **The question shows everything.** The change itself, and every input of the step, also ones we don't know.
- **Stop works in every state**, also when the task looks finished. Nothing of an agent goes on after its turn, except a program that the user can open and stop: see "What an agent started goes on".
- **One place judges paths.** Two judges that must agree will one day not agree.
- Include regression tests when fixing a safety issue. Use simulated services and temporary projects.

### Starting from a GitHub issue

The editor keeps custom points separate from the issue text. Rewriting a point requires approval again after an edit. A rejected shortcut leaves Start available. Before creating a new task the engine checks the current account, repository, issue or pull request and saved text against the review held in memory. A successful start uses that review once.

For an existing chat, the task worker checks that the issue or pull request belongs to that task. It runs the GitHub checks in the background. The current commit is checked separately because the pull request page can be stale. The worker checks the chat and quoted file again before accepting the message. A rejected local send can reuse the preview after a fresh check.

### Opening old chats

At the start the task list reads no chat file: see the store section. Until a chat is checked, the window can get a number of its last event that is a few events behind: when the index was thrown away, or the engine stopped just after saving an event. `Store::tasks`, which tests use, works as follows. When the event index needs rebuilding, the task list reads completed chat files one at a time and closes them. A partial last line goes through the normal repair path. The file stays authoritative. When the event index is empty, the first listing groups up to 128 chats per database transaction. Any group that cannot be indexed falls back to checking each chat separately. For 128 or more tasks, up to four readers overlap file opens while a single writer updates the database. A bounded queue keeps only four waiting files.

## Plan gauges

`Gauge` in `ui/src/kit/gauge.tsx`, styled in `gauge.css`, is the plan ring in the sidebar. It sits apart from the task marks (`Mark` in `kit.tsx`), so it can be kept or dropped by itself. Its arc has a round end on a soft gradient track. The colour is the accent, amber from 85% like the bar in Usage, and moves to red from 88% to 100%. A new number fills in over 650 ms. Pointing shows the percentage and the time until the plan starts again (`usagePeek`). When an agent with a plan has no current number (`unknownWhy` in `usage.ts`), the row stays with a grey dash and Not known. The reason is either before its first answer or after a reset that has no new number yet. `?marks` and `?use=0,40,85,100,x` in demo mode show every task state and ring. `ui/test/status-shots.mjs` takes the pictures.
