# Parity: what the Tauri window could do

The least that the Electron window has to show, taken from commit `c2d56bd0`: every command and event of `ui/src/link.ts`, every source file of `apps/desktop/src`, the user guide and the flows. **This list is a floor, not the finish.** How it is used stands in design.md.

Systems: W Windows, M Mac, L Linux. Evidence says the kind that is needed; the run or picture is filled in during the build.


## Start, place and end

| | What the user has | Systems | From | Evidence needed | Shown by |
| --- | --- | --- | --- | --- | --- |
| S1 | Jetto opens ready to type; the window is on screen only when its page is drawn | WML | main.rs | real window | WML, Window, `open.mjs` checks paint before show, focus and the visible reply. See `Ready to type.png`. |
| S2 | It comes back at its last place and size; a screen that is gone, a title bar out of reach or a smaller resolution gives a place that can be reached | WML (Wayland: size only) | screen.rs, main.rs | unit, real window | WML, Window, `screen.test.ts` covers mixed scales, negative coordinates and missing screens. `place.mjs` reopens after maximising and full screen and fits an unreachable or oversized window. `drag.mjs` restores a real move. Windows and X11 also reopen at 150% and 100% display scale. On Windows the test measures the outer corner and all four resize borders. In a local Xvnc run one of two screens went away while Jetto was maximised. See [PARTS](PARTS.md#the-electron-window-under-development). |
| S3 | A second start brings the window to the front, also out of the tray; a second quiet start does nothing | WML | main.rs, linux_reopen.rs, mac_reopen.rs | real window | WML, Window, `open.mjs` hides two profiles and reopens each separately. `lifetime.mjs` starts quietly, tries another quiet start and brings back the same page and engine. |
| S4 | A second start while an update is being put in waits for it, two minutes at most | WML | main.rs | flow | |
| S5 | Start at sign-in, quietly in the tray: off until chosen, follows a moved copy or AppImage, leaves entries of others alone, is gone after uninstall | WML | startup.rs, linux_startup.rs, mac_startup.rs, startup.tsx, set-general.tsx | unit, real system | WML, Window, `startup.test.ts` and `linux-startup.test.ts` check the choice, a move, AppImage, permissions and foreign entries. `startup.mjs` clicks the switch, checks the entry with reg query, plutil or desktop-file-validate, starts its command by hand and runs `--uninstall`. On Windows, a second copy leaves a Unicode path alone while the file exists. The entry follows the move and uninstall removes it. Installed copies belong to M12 and M13. |
| S6 | When Jetto can't start, the user reads why in a dialog of the system: data folder not private, not writable, a failed restore | WML | main.rs `no_start`, linux_desktop.rs | flow | WML, Window, `open.mjs` checks the startup message and exit code with `JETTO_POS`, including an unusable profile and a quiet second start. ML cover shared and read-only folders and a blocked Chromium lock, W an occupied and a read-only window lock. L also showed the native dialog on Xvfb. Failed restore belongs to M15. |
| S7 | The data folder is checked before anything is read or written: owner, rights, links, and on a Mac and Linux every known name in it | ML | main.rs, crates/engine/src/place.rs | unit | ML, Window, `apps/window/test/data.test.ts` checks ownership, modes, links, known entries, old defaults and the socket. It also checks non-UTF-8 link names on volumes that allow them. WML, `open.mjs` checks that an engine refusing the folder stops after one attempt. |
| S8 | Close hides to the tray or the Dock, says so once, and agents go on; on a Linux without a place for icons closing the last window quits | WML | main.rs, shell.rs, linux_tray.rs | real window | WML, Window, `drag.mjs` and `lifetime.mjs` check Close, `closed.once`, one notice in `outside.txt` and the completed answer after reopening. Linux `tray.mjs` also removes the panel. The desktop notification belongs to M8. |
| S9 | Quit asks when agents work or websites run, once at a time, from the tray, the menu, the Dock and Cmd Q | WML | shell.rs, quitting.rs, mac_menu.rs, mac_quit.rs | real window | WML, Window, `lifetime.mjs` checks Cancel, two requests, Quit during reconnection after a page crash, an edit during the question and the agent after Quit. Windows also runs a website. `tray.mjs` uses Quit in the tray and on Mac uses Cmd Q and the Dock request. |
| S10 | Signing out, restarting or shutting down saves drafts and never holds the computer up | WML | mac_quit.rs, main.rs | flow, Mac runner | WML, Window, `lifetime.mjs` sends Windows session messages, real signals on ML, a shutdown on a private system bus on L and an Electron shutdown event on M. `tray.mjs` ends the session while the system shows the question of Quit. `lifetime.mjs` also kills the window two seconds after an edit, as a Wayland desktop that ends first does. That was tried by hand in a nested niri. A restart checks the last letter both in storage and in the composer. Mac also checks cancellation and the 25-second deadline. The hosts stay signed in. |
| S12 | Two data folders (`JETTO_DATA`) are two separate Jettos: windows, drafts, profiles | WML | mac_profile.rs, main.rs | real window | WML, Window, `open.mjs` shows both drafts in separate windows, checks both stores and reopens a profile. |
| S11 | Under Wayland nothing depends on knowing or choosing the place of a window | L | main.rs `WAYLAND`, linux_desktop.rs | real window | Linux, Window, `place.mjs` runs again in headless Weston with no X display. It restores the size, leaves the X11 corner alone and reopens from maximised and full screen. |

## The window itself

| | What the user has | Systems | From | Evidence needed | Shown by |
| --- | --- | --- | --- | --- | --- |
| W1 | Our title bar: drag, double click as the system is set, minimise, maximise, close; the page and the menus react to clicks in it as before | WML | main.rs, mac_window.rs, frame.tsx | real window, runner | WML, Window, `drag.mjs` uses the system pointer to move, double click, minimise, restore and close. A press dismisses a menu and returns focus. A double click on the task name edits it, and a press without a move leaves the window in its place. `bars.mjs` presses the buttons of two dialogs beside the system's in a low window. In full screen Windows has no buttons of its own, so the page draws them there: `controls.mjs` leaves full screen with one of them. On a Mac it checks all four double-click choices. |
| W2 | Windows: the snap menu over the maximise button | W | system.rs `snap_area` | runner; the menu itself in GAPS | Windows, Window, `bars.mjs` and `win32.py` ask WM_NCHITTEST for HTMAXBUTTON at the centre and bottom of the native button. See [GAPS](GAPS.md#the-unpacked-electron-window-30-december-2026) for the flyout. |
| W3 | Mac: the red, yellow and green button stand in the middle of our bar, also with larger text and zoom, and not in full screen | M | mac_window.rs, mac.css | runner pictures | Mac, Window, `bars.mjs` measures all three coloured centres on the desktop in 40, 52 and 64 point bars. It checks the corner again at 1100 and 620 points with the sidebar, in a chat and after full screen. See `Bar Dark 100.png`, `Bar Light 130.png` and `Bar Right with larger text 130.png`. `drag.mjs` checks the green button and `controls.mjs` checks the room for the lights. |
| W4 | Full screen with F11 and the button, and the page knows it | WML | link.ts | real window | WML, Window, `controls.mjs` checks F11, the clock and full_screen for existing and new listeners. `place.mjs` closes in full screen. On a Mac `drag.mjs` also presses the green button. |
| W5 | Zoom of the whole window with the keys and in Settings; it stays after a restart | WML | link.ts, zoom.tsx | real window | WML, Window, `keys.mjs` checks the keys, Ctrl and wheel, text size in Settings, the very first bar after reopening and a reset of zoom with text size kept. |
| W6 | None of the browser's own keys work: print, reload, find, caret browsing, zoom, developer tools; ours all do | WML | main.rs, system.rs | real window | WML, Window, `keys.mjs` uses system editing, search and sidebar shortcuts, then checks browser keys, the mouse side buttons, page history, horizontal scroll and pinch before reading an answer. Mac editing uses the Edit menu. `drag.mjs` also checks the keyboard after using the title. |
| W7 | The smallest size is 480 x 400 | WML | screen.rs | real window | WML, Window, `place.mjs` gives the window an 80 by 50 saved size and measures a 480 by 400 page, also on Wayland. `screen.test.ts` covers bad sizes. |
| W8 | The icon in the user's colour: window, taskbar or Dock, tray; for a dark and a light taskbar, for each scale, also at the next start | WML | icon.rs, appicon.ts | unit, runner pictures | WML, Window, `icon.test.ts` checks seven sizes for each taskbar and the Dock margin. `icon.mjs` and `icon.py` compare opaque pixels for Violet and Ocean, the three backgrounds and a restart. Windows also switches taskbar colour and reopens before switching back. The Icon pictures come from WM_GETICON, the image sent to the Dock and _NET_WM_ICON on X11. WML, `waiting.mjs` checks the tray after a colour change, including the template on a Mac. Windows `icon.mjs` also checks the tray pixels after the taskbar changes and Jetto reopens. |
| W9 | Light, dark and high contrast follow the system, no white flash at the start | WML | main.rs, theme.ts | real window | WML, Window, `paint.mjs` samples the desktop from before launch, including a dark choice on a light system and the reverse, and on Linux a desktop whose portal alone knows that it is dark, and the way back to the system without a portal. See the First frames files. `bars.mjs` checks live changes, dialogs over the buttons, panels below them, high contrast in Settings and forced colours. See the Bar pictures and [sampling limits](GAPS.md#the-unpacked-electron-window-30-december-2026). |
| W10 | Times as the computer writes them, 12 or 24 hours | WML | clock.rs | unit, runner | WML, Window, `controls.mjs` compares clock_hours with the desktop and the visible full screen clock with the local format. `clock.test.ts` covers short times in both formats and quoted letters on Windows. |

## Files in and out

| | What the user has | Systems | From | Evidence needed | Shown by |
| --- | --- | --- | --- | --- | --- |
| F1 | Pick a folder, pick files, choose where to save; each with the dialog of the system, on the window that asked | WML | main.rs, link.ts | runner, flow | WML, Window, `dialogs.mjs` checks the visible dialog and disabled owner on Windows, a sheet on Mac and WM_TRANSIENT_FOR on X11. Escape cancels all three. `attachments.mjs` supplies the choices in the test build. |
| F2 | Drop files or one folder on any window; it shows while they hang above it, on the right chat | WML | main.rs `dropped`, link.ts | flow | WML, Window, `attachments.mjs` uses Chromium drag events with two pictures, a note and then a folder. It checks the hint, both sides of a split chat and the chosen project. Detached windows follow in M7. |
| F3 | Pasted, picked and dropped pictures are kept first, so they show and the agent gets what was seen | WML | files.rs | unit, flow | WML, Window, `attachments.mjs` deletes the originals, checks the displayed pixels and the parts received by the pretend ACP agent. `dialogs.mjs` pastes a PNG with the system shortcut and checks the message and the saved pixels. |
| F4 | Pictures show only from our own folders and copies, never through a link that leads out, 25 MB at most | WML | files.rs | unit | WML, Window, `files.test.ts` checks both roots, links, Git, names, a replaced path, the 25 MB boundary and SVG headers. `tauri.mjs` displays a kept picture and `file-actions.mjs` reads a task picture. |
| F5 | Save a picture or a chat where the user picks: whole or not at all | WML | main.rs, files.rs | unit, flow | WML, Window, `attachments.mjs` saves the original bytes and the chat, cancels and sees the error at an occupied directory. `save-file.test.ts` checks replacement and cleanup. |
| F6 | Show a file in Explorer, Finder or the file manager, selected | WML | main.rs `show_in_folder` | flow | WML, Window, `file-actions.mjs` clicks Show in folder and checks the selected file and the project directory in `outside.txt`. It also rejects paths outside the task. |
| F7 | Open a file in the chosen editor at its line and column; editors are found without PATH; a project never opens in a program that runs it | WML | editors.rs, editors_unix.rs, main.rs | unit, flow | WML, Window, `editors.test.ts` finds installed programs without PATH in fixtures, rejects project files for IDEs and starts a pretend editor with a difficult name at 12:3. `file-actions.mjs` checks the requested position. |
| F8 | Open a file in its own program only for plain kinds; nothing that can run; settings of editors and git go to a plain text editor | WML | files.rs, main.rs | unit | WML, Window, `opening.test.ts` checks the real name, file type, program headers, shortcuts, settings and Git. `file-actions.mjs` checks the requests for a script, picture and HTML page. |
| F9 | A link opens in the user's browser, also with Ctrl and the middle button; only web addresses and those that were allowed | WML | main.rs, link.ts | flow | WML, Window, `file-actions.mjs` counts one outside request per click, checks the question for a new site and refuses file and script URLs. The same page stays open. `mac-browser.mjs` checks private errors. |
| F10 | A PDF beside the chat: pages, find, stays at its page when the file changes; 150 MB at most | WML | see.rs, pdf/ | flow | WML, Window, `files.mjs` draws, turns and finds pages, then redraws a replacement on page 9. `see.test.ts` checks the size and signature. |
| F11 | A web page beside the chat: without scripts, with scripts, with the internet, each by its own yes; closed when it goes elsewhere or never ends. **New on a Mac and Linux: Run scripts** | WML | see.rs, pageview.tsx | flow | WML, Window, `files.mjs` checks both choices, a counter, navigation, one response within 50 ms while a script loops, typing and a new script after closure. |
| F12 | Sound and film play and jump ahead, in parts. **Better on Linux**: today it gets the whole file, 150 MB at most | WML | see.rs, sound.rs, playview.tsx | flow | WML, Window, `files.mjs` plays and seeks in WAV and H.264 and checks 206 responses. `see.test.ts` and `files.test.ts` check the ranges. |
| F13 | Charts and visuals in answers; a broken one says why | WML | visuals | flow | WML, Window, `visuals.mjs` checks the charts, pixels of the SVG and HTML, and both explanations. |
| F14 | Office files, sheets and pictures show their text | WML | see-files | flow | WML, Window, `files.mjs` reads a Word heading, a sentence, a sheet and a number, and checks the picture dimensions and colour. |

## Chats, engine and drafts

| | What the user has | Systems | From | Evidence needed | Shown by |
| --- | --- | --- | --- | --- | --- |
| C1 | The page is connected with the engine; it starts one when there is none, once, and never two at a time | WML | link.rs | unit, flow | WML, Window, `engine.test.ts` checks hello, framing, early messages, unsent requests and private replies. `open.mjs` checks one start, reuse and a normal engine stop during startup. Each ends with a visible answer. |
| C2 | An engine that ends answers every open request with `engine_restarted`; nothing is sent again by itself; the chat offers Continue | WML | link.rs | flow | WML, Window, `engine.test.ts` checks each outstanding number and the next snapshot. `recovery.mjs` kills the engine while an agent works and again during a send. Continue appears and Retry sends the missing message once. |
| C3 | Backup before a change of format: the page shows how far it is; a failed one stops with its reason and Open data folder | WML | link.rs, crates/engine/src/format.rs | unit, flow | WML, Window, `recovery.mjs` checks a real format 1 backup and the chat afterwards. `backup.mjs` checks the reason and button for a failed copy, then drives both progress stages with the engine’s note. `backup.test.ts` covers the timeouts, damaged markers, bytes that aren't UTF-8 and a list that can't be read. |
| C4 | An engine of an older version ends only by its own yes, and is used until then | WML | old_engine.rs | unit | WML, Window, `old-engine.test.ts` uses a pretend older engine with real pipes and locks. It checks busy and idle replies, a refusal after calm, a yes followed by more work, a later try and unknown versions. |
| C5 | A data folder of the Tauri version opens with every project, task and chat | WML | link.rs | flow with a kept folder | WML, Window, `tauri.mjs` opens a copy of `fixtures/tauri` made by `c2d56bd0` and compares three projects, six tasks and their events, two attachments, two settings and an automation. It opens the chat and reads the answer on screen. |
| C6 | A chat in a window of its own: open, front, back, on top, narrow, title; dragged out it comes where the mouse is. Its page in the browser tab goes with it, alive, with what was typed | WML (Wayland: place and on top by the system) | chats.rs, windows.tsx | unit, real window | |
| C7 | Those windows come back after a restart, on a screen that is there | WML | chats.rs | unit, real window | |
| C8 | Closing one waits for its draft; a failed or missing save asks before anything is lost | WML | chats.rs | unit, flow | |
| C9 | Drafts survive a crash of the page, quitting at once and a restart | WML | crash.rs, mac_quit.rs | flow | WML, Window, `crash.mjs` checks every letter of a draft after killing the renderer and after a normal quit immediately after typing. The message box, which both windows share, writes a draft down 0.4 seconds after a letter, so a crash can take what was typed in that moment, as in the old window. |
| C10 | A page that crashes comes back after 0, 1 and 4 seconds, says so once. Then the main window shows a plain page with the ways out, and a chat in its own window goes back to the main window | WML | crash.rs, stopped.html | unit, flow | WML, main window, `crash.test.ts` checks the waits and the two minute interval. `crash.mjs` checks the new snapshot, one notice, four crashes, the plain page and its way back, and a crash as soon as the first page begins, before it has loaded and while it is drawn. It also presses the button of an interface that can't be drawn, and starts beside an engine that never answers. `return.mjs` checks a crash in full screen and an engine that answers again behind an open message. `crash.mjs` also throws an error in the main process after show and checks the log. Other chat windows follow in M7. |

## Outside the window

| | What the user has | Systems | From | Evidence needed | Shown by |
| --- | --- | --- | --- | --- | --- |
| O1 | Notifications for a question, an answer, a review, a failure, an automation; each once; the same words and buttons on all systems | WML | news.rs, news/history.rs, toast.rs, linux_notify.rs, mac_notify.rs | unit, runner | |
| O2 | Allow and Decline answer exactly the question that is shown, once. Allow only when the whole step can be read, and on a Mac only when it is unlocked | WML | news.rs, mac_notify.rs | unit, flow | |
| O3 | A click on a notification opens its chat, in the window that has it | WML | shell.rs | flow | |
| O4 | While the user looks at Jetto the page says it instead | WML | shell.rs | unit | |
| O5 | Sounds: each kind on or off, the sound of the system, once; no sound for what was told before | WML | sounds.rs, sounds of news.rs | unit | |
| O6 | How many tasks wait: number on the taskbar, Dock and tray, in the tray menu by name | WML | icon.rs, linux_desktop.rs, shell.rs | unit, runner pictures | WML, Window, `waiting.test.ts` and `menus.test.ts` check the order, names and digits. `waiting.mjs` keeps two questions after a restart, opens each from the tray and checks the tip and count down to zero. `badge.py` checks the Windows overlay and tray pixels on Windows and Linux. A Mac reads the Dock badge and the title beside the template. On Linux, `bus.test.ts` splits a recorded handshake at every byte. `linux-tray.test.ts` checks one sender on a private bus. `panel.py` clears a departed sender's count, and `waiting.mjs` still sees two after two seconds. |
| O7 | Tray menu: Open Jetto, New task, All windows to the front, Put all chats back, Needs you, Quit Jetto | WML | shell.rs | flow | WML, Window, `tray.mjs` uses the real icon and menu for Open Jetto, New task and Quit Jetto. Linux uses stalonetray and a D-Bus panel that starts after Jetto, on both normal and quiet starts. `waiting.mjs` opens both tasks under Needs you. Separate chats belong to M7. |
| O8 | Mac: the menus of a Mac with their keys, New Task, Settings, Hide, Quit with our question; a click in the Dock brings the window back | M | mac_menu.rs | runner | Mac, Window, `menus.test.ts`, `keys.mjs` and `tray.mjs` check the application menu, native editing, New Task, Settings, Hide, reopen and both requests to quit. |
| O9 | Without a notification service on Linux, or in a copy outside an app bundle on a Mac, the plain way of the system shows the words. After a no, or before the answer, nothing shows | ML | shell.rs `plainly` | unit | |

## Writing

| | What the user has | Systems | From | Evidence needed | Shown by |
| --- | --- | --- | --- | --- | --- |
| T1 | Right click in a text box: our menu with cut, copy, paste and better words for one spelled wrong; **new on a Mac and Linux: the same menu** | WML | system.rs `own_menu`, spelling.rs, menus.tsx | real window | |
| T2 | Spelling is checked in the languages of the user, without a connection | WML | spelling.rs | real window without network | |
| T3 | Speak a message: get, use and remove a model; the microphone opens only right after a press; sound stays in memory. Hiding or minimising the window ends it and keeps the words; starting elsewhere ends the one before; late words of an ended one never come in | WML | dictation.rs | unit, flow | |
| T4 | Pasting text, files and pictures, undo, and typing with an input method (Chinese, Japanese, Korean) | WML | composer | real window; input methods by hand on Linux, else GAPS | |

## The browser tab

| | What the user has | Systems | From | Evidence needed | Shown by |
| --- | --- | --- | --- | --- | --- |
| B1 | Open an address of this computer or an html file of the project; go back, forward, reload, stop, zoom, light or dark, phone and tablet, find in the page, developer tools, clear cookies, open the page in the own browser | WML, new on ML | browser.rs, browser/view.rs, browser/marks.js, web.tsx | flow | |
| B2 | Point at an element: picture, name, file and line go into the message | WML, new on ML | webpoint.tsx, browser/view.rs, browser/where.js | flow | |
| B3 | The agent opens, reads, clicks, types, presses, takes a picture and reads errors, on the same page, also out of sight. **A real agent is offered the tool on each system** | WML, new on ML | browser/agent.rs, agent.js | flow | |
| B4 | Another site opens in the user's browser: at once after a click of the user, after a question when a file of the project, the agent or the page itself wants it. Pages of other tasks never | WML, new on ML | browser/site.rs, browser/view.rs | unit, flow | |
| B5 | A page's wish for the camera, a download and the like waits for the user; other rights are refused | WML, new on ML | browser/ask.rs, browser/view.rs | flow | |
| B6 | One profile for each project, apart from the interface; no saved passwords, no autofill | WML, new on ML | browser/view.rs | flow | |
| B7 | A picture stands in its place when something of ours lies above it, after a while out of sight and after a restart | WML, new on ML | browser.rs, web.tsx | flow | |
| B8 | Our keys work while the page has the focus: Ctrl B, J, K, L, N, W, Tab, F6, F11 | WML, new on ML | browser/view.rs `ours` | flow | |
| B9 | A page that crashes or never ends says so in its tab and touches nothing else | WML, new on ML | browser/view.rs | flow | |

## Foreign pages stay out

| | What the user has | Systems | From | Evidence needed | Shown by |
| --- | --- | --- | --- | --- | --- |
| X1 | No page but ours can give a command, read a file outside its own folder, or reach Node: browser tab, frame of a PDF or web page, visual | WML | see.rs, see/page.js, see/policy.txt, build.rs | hostile flow | WML, Window, `frames.mjs` checks visuals, PDFs and a hostile web page with scripts and with or without internet. `see.test.ts` checks paths and visits. The browser tab follows in M10. |
| X2 | A detached chat has no right that the main window lacks, and can't do what only the main window may | WML | capabilities/ | flow | |

## Updates and packages

| | What the user has | Systems | From | Evidence needed | Shown by |
| --- | --- | --- | --- | --- | --- |
| U1 | Looks once a day at a calm moment and on a click; can be switched off; every failure says what kind it is | WML | update.rs, update/source.rs | unit, flow with a made-up release | |
| U2 | Only a list and a file signed with the key of this program count, before anything of them runs | WML | update/release.rs, here.rs, portable.rs | unit | |
| U3 | Waits for working agents, drafts, typing and websites, in every window, and looks at drafts once more at the last moment; can be cancelled; installs after Quit or while away in the tray | WML | update.rs | unit, flow | |
| U4 | A failure anywhere leaves the old version working and says why once | WML | update/swap.rs, mend.rs, unix.rs, setup.nsi | unit, flow | |
| U5 | Each kind of copy updates as today: setup.exe, .app, AppImage and .tar.xz (today .tar.gz) by themselves, .deb with the password of the user, .rpm only tells | WML | update/swap.rs, update/deb.rs | flow for each | |
| U6 | Install, repair, uninstall, with and without the window open; nothing of the user is removed | W | setup.nsi | packaging tests | |
| U7 | Too little room, no connection, a proxy of the system | WML | update/here.rs, update/unix.rs | unit, flow | |
| U8 | A Mac older than 13.3 is told so. **Changed: on macOS 11 and 12 Electron doesn't open at all** | M | older_mac.rs | Info.plist, GAPS | |

## The interface, whole

| | What the user has | Systems | From | Evidence needed | Shown by |
| --- | --- | --- | --- | --- | --- |
| I1 | Every screen looks as before in the new engine: 480 x 400 to 3840 x 2160, light, dark, high contrast, larger text | WML | ui/test/sizes, looks | click tests in the same Chromium | |
| I2 | All click tests, all flows of `ui/test/e2e` and the window tests pass, none taken out without a reason in this list | WML | ui/test | the runs themselves | |
