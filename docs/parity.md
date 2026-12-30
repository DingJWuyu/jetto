# Parity: what the Tauri window could do

The least that the Electron window has to show, taken from commit `c2d56bd0`: every command and event of `ui/src/link.ts`, every source file of `apps/desktop/src`, the user guide and the flows. **This list is a floor, not the finish.** How it is used stands in design.md.

Systems: W Windows, M Mac, L Linux. Evidence says the kind that is needed; the run or picture is filled in during the build.


## Start, place and end

| | What the user has | Systems | From | Evidence needed | Shown by |
| --- | --- | --- | --- | --- | --- |
| S1 | Jetto opens ready to type; the window is on screen only when its page is drawn | WML | main.rs | real window | WML, Window, `open.mjs` checks paint before show, focus and the visible reply. See `Ready to type.png`. |
| S2 | It comes back at its last place and size; a screen that is gone, a title bar out of reach or a smaller resolution gives a place that can be reached | WML (Wayland: size only) | screen.rs, main.rs | unit, real window | |
| S3 | A second start brings the window to the front, also out of the tray; a second quiet start does nothing | WML | main.rs, linux_reopen.rs, mac_reopen.rs | real window | |
| S4 | A second start while an update is being put in waits for it, two minutes at most | WML | main.rs | flow | |
| S5 | Start at sign-in, quietly in the tray: off until chosen, follows a moved copy or AppImage, leaves entries of others alone, is gone after uninstall | WML | startup.rs, linux_startup.rs, mac_startup.rs, set-start.tsx | unit, real system | |
| S6 | When Jetto can't start, the user reads why in a dialog of the system: data folder not private, not writable, a failed restore | WML | main.rs `no_start`, linux_desktop.rs | flow | WML, Window, `open.mjs` checks the startup message and exit code with `JETTO_POS`, including an unusable profile and a quiet second start. ML cover shared and read-only folders and a blocked Chromium lock, W an occupied and a read-only window lock. L also showed the native dialog on Xvfb. Failed restore belongs to M15. |
| S7 | The data folder is checked before anything is read or written: owner, rights, links, and on a Mac and Linux every known name in it | ML | main.rs, crates/engine/src/place.rs | unit | ML, Window, `apps/window/test/data.test.ts` checks ownership, modes, links, known entries, old defaults and the socket. It also checks non-UTF-8 link names on volumes that allow them. WML, `open.mjs` checks that an engine refusing the folder stops after one attempt. |
| S8 | Close hides to the tray or the Dock, says so once, and agents go on; on a Linux without a place for icons closing the last window quits | WML | main.rs, shell.rs, linux_tray.rs | real window | |
| S9 | Quit asks when agents work or websites run, once at a time, from the tray, the menu, the Dock and Cmd Q | WML | shell.rs, quitting.rs, mac_menu.rs, mac_quit.rs | real window | |
| S10 | Signing out, restarting or shutting down saves drafts and never holds the computer up | WML | mac_quit.rs, main.rs | flow, Mac runner | |
| S12 | Two data folders (`JETTO_DATA`) are two separate Jettos: windows, drafts, profiles | WML | mac_profile.rs, main.rs | real window | WML, Window, `open.mjs` shows both drafts in separate windows, checks both stores and reopens a profile. |
| S11 | Under Wayland nothing depends on knowing or choosing the place of a window | L | main.rs `WAYLAND`, linux_desktop.rs | real window | |

## The window itself

| | What the user has | Systems | From | Evidence needed | Shown by |
| --- | --- | --- | --- | --- | --- |
| W1 | Our title bar: drag, double click as the system is set, minimise, maximise, close; the page and the menus react to clicks in it as before | WML | main.rs, mac_window.rs, frame.tsx | real window, runner | |
| W2 | Windows: the snap menu over the maximise button | W | system.rs `snap_area` | runner; the menu itself in GAPS | |
| W3 | Mac: the red, yellow and green button stand in the middle of our bar, also with larger text and zoom, and not in full screen | M | mac_window.rs, mac.css | runner pictures | |
| W4 | Full screen with F11 and the button, and the page knows it | WML | link.ts | real window | |
| W5 | Zoom of the whole window with the keys and in Settings; it stays after a restart | WML | link.ts, zoom.tsx | real window | |
| W6 | None of the browser's own keys work: print, reload, find, caret browsing, zoom, developer tools; ours all do | WML | main.rs, system.rs | real window | |
| W7 | The smallest size is 480 x 400 | WML | screen.rs | real window | |
| W8 | The icon in the user's colour: window, taskbar or Dock, tray; for a dark and a light taskbar, for each scale, also at the next start | WML | icon.rs, appicon.ts | unit, runner pictures | |
| W9 | Light, dark and high contrast follow the system, no white flash at the start | WML | main.rs, theme.ts | real window | |
| W10 | Times as the computer writes them, 12 or 24 hours | WML | clock.rs | unit, runner | |

## Files in and out

| | What the user has | Systems | From | Evidence needed | Shown by |
| --- | --- | --- | --- | --- | --- |
| F1 | Pick a folder, pick files, choose where to save; each with the dialog of the system, on the window that asked | WML | main.rs, link.ts | runner, flow | |
| F2 | Drop files or one folder on any window; it shows while they hang above it, on the right chat | WML | main.rs `dropped`, link.ts | flow | |
| F3 | Pasted, picked and dropped pictures are kept first, so they show and the agent gets what was seen | WML | files.rs | unit, flow | |
| F4 | Pictures show only from our own folders and copies, never through a link that leads out, 25 MB at most | WML | files.rs | unit | |
| F5 | Save a picture or a chat where the user picks: whole or not at all | WML | main.rs, files.rs | unit, flow | |
| F6 | Show a file in Explorer, Finder or the file manager, selected | WML | main.rs `show_in_folder` | flow | |
| F7 | Open a file in the chosen editor at its line and column; editors are found without PATH; a project never opens in a program that runs it | WML | editors.rs, editors_unix.rs, main.rs | unit, flow | |
| F8 | Open a file in its own program only for plain kinds; nothing that can run; settings of editors and git go to a plain text editor | WML | files.rs, main.rs | unit | |
| F9 | A link opens in the user's browser, also with Ctrl and the middle button; only web addresses and those that were allowed | WML | main.rs, link.ts | flow | |
| F10 | A PDF beside the chat: pages, find, stays at its page when the file changes; 150 MB at most | WML | see.rs, pdf/ | flow | |
| F11 | A web page beside the chat: without scripts, with scripts, with the internet, each by its own yes; closed when it goes elsewhere or never ends. **New on a Mac and Linux: Run scripts** | WML | see.rs, pageview.tsx | flow | |
| F12 | Sound and film play and jump ahead, in parts. **Better on Linux**: today it gets the whole file, 150 MB at most | WML | see.rs, sound.rs, playview.tsx | flow | |
| F13 | Charts and visuals in answers; a broken one says why | WML | visuals | flow | |
| F14 | Office files, sheets and pictures show their text | WML | see-files | flow | |

## Chats, engine and drafts

| | What the user has | Systems | From | Evidence needed | Shown by |
| --- | --- | --- | --- | --- | --- |
| C1 | The page is connected with the engine; it starts one when there is none, once, and never two at a time | WML | link.rs | unit, flow | WML, Window, `engine.test.ts` checks hello, framing, early messages, unsent requests and private replies. `open.mjs` checks one start, reuse and a normal engine stop during startup. Each ends with a visible answer. |
| C2 | An engine that ends answers every open request with `engine_restarted`; nothing is sent again by itself; the chat offers Continue | WML | link.rs | flow | |
| C3 | Backup before a change of format: the page shows how far it is; a failed one stops with its reason and Open data folder | WML | link.rs, crates/engine/src/format.rs | unit, flow | |
| C4 | An engine of an older version ends only by its own yes, and is used until then | WML | old_engine.rs | unit | |
| C5 | A data folder of the Tauri version opens with every project, task and chat | WML | link.rs | flow with a kept folder | |
| C6 | A chat in a window of its own: open, front, back, on top, narrow, title; dragged out it comes where the mouse is. Its page in the browser tab goes with it, alive, with what was typed | WML (Wayland: place and on top by the system) | chats.rs, windows.tsx | unit, real window | |
| C7 | Those windows come back after a restart, on a screen that is there | WML | chats.rs | unit, real window | |
| C8 | Closing one waits for its draft; a failed or missing save asks before anything is lost | WML | chats.rs | unit, flow | |
| C9 | Drafts survive a crash of the page, quitting at once and a restart | WML | crash.rs, mac_quit.rs | flow | |
| C10 | A page that crashes comes back after 0, 1 and 4 seconds, says so once. Then the main window shows a plain page with the ways out, and a chat in its own window goes back to the main window | WML | crash.rs, stopped.html | unit, flow | |

## Outside the window

| | What the user has | Systems | From | Evidence needed | Shown by |
| --- | --- | --- | --- | --- | --- |
| O1 | Notifications for a question, an answer, a review, a failure, an automation; each once; the same words and buttons on all systems | WML | news.rs, news/history.rs, toast.rs, linux_notify.rs, mac_notify.rs | unit, runner | |
| O2 | Allow and Decline answer exactly the question that is shown, once. Allow only when the whole step can be read, and on a Mac only when it is unlocked | WML | news.rs, mac_notify.rs | unit, flow | |
| O3 | A click on a notification opens its chat, in the window that has it | WML | shell.rs | flow | |
| O4 | While the user looks at Jetto the page says it instead | WML | shell.rs | unit | |
| O5 | Sounds: each kind on or off, the sound of the system, once; no sound for what was told before | WML | sounds.rs, sounds of news.rs | unit | |
| O6 | How many tasks wait: number on the taskbar, Dock and tray, in the tray menu by name | WML | icon.rs, linux_desktop.rs, shell.rs | unit, runner pictures | |
| O7 | Tray menu: Open Jetto, New task, All windows to the front, Put all chats back, Needs you, Quit Jetto | WML | shell.rs | flow | |
| O8 | Mac: the menus of a Mac with their keys, New Task, Settings, Hide, Quit with our question; a click in the Dock brings the window back | M | mac_menu.rs | runner | |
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
| X1 | No page but ours can give a command, read a file outside its own folder, or reach Node: browser tab, frame of a PDF or web page, visual | WML | see.rs, see/page.js, see/policy.txt, build.rs | hostile flow | |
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
