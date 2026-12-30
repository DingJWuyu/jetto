# Intent: one Chromium window on every system

## Goal

Today the window of Jetto is a Tauri program in Rust that draws its page in the web view of each system: WebView2 on Windows, WebKit on a Mac, WebKitGTK on Linux. A feature has to be adapted and checked for each of them. That slows development down, and some features stop at one system: the browser tab of a task works on Windows only.

We want the window to be an Electron program in TypeScript, with the same Chromium on Windows, macOS and Linux. A feature is built once, and code for one system is left only where the system itself differs, such as the tray, notifications and installers. Development speed is the reason for this change.

For the user it is the same Jetto. They open the new version on their data folder and find their chats, projects and settings of the engine, and everything they could do before works as before. The browser tab now works on all three systems.

We accept the price: a larger download, more memory, and security fixes of Chromium that reach the user through a new version of Jetto.

## Verification

**Nothing is lost.** A table lists everything a user could do with the Tauri version at commit `c2d56bd0`. Each row names, for each system, the evidence from the running Electron app: a picture, a recording or the output of a flow in the real window. It covers at least:

- chats, tasks, review and merge, files beside the chat (PDF, web page, sound, film), charts and visuals in answers
- chats in windows of their own, their place and size after a restart, and drafts that move with them
- the tray, start at sign-in, notifications with Allow and Decline, their sounds, the number on the icon, the icon in the user's colour
- the title bar with the buttons of each system, full screen, zoom, dragging files in, the right-click menu with spelling suggestions
- opening files in the user's editor or file manager, picking and saving files, pasted pictures
- speaking a message

**The browser tab works on Windows, macOS and Linux.** The one exception is a portable copy on a Linux that blocks the sandbox, whose user didn't allow it ([design.md](design.md#only-here)). On each system, the user opens a local page, uses it and points at an element for the agent. An agent opens a page, reads it, clicks, types and takes a picture. Links go to the tab as they do on Windows today.

**It survives trouble.** Evidence for each case:

- The page crashes: it comes back, and the unsent draft is still there.
- The engine is killed while an agent works: the chat offers Continue, and no message is sent twice.
- The window is closed: agents go on, and a second start brings the window back.
- Quit while an agent works: Jetto asks first.

**Old data opens.** A data folder made by the Tauri version opens with every project, task and chat in it.

**Foreign pages stay out.** A hostile page in the browser tab, a web page or PDF beside the chat, and a visual in an answer each try to reach the commands of the app, Node, and files of the user outside the folder that the page was opened from. Each attempt fails.

**It installs and updates.** Every package that exists today (`setup.exe`, `.dmg`, AppImage, `.deb`, `.rpm`, the archive for Linux) installs on a clean system, opens and answers with the pretend agent. Every kind that updates itself today goes from one Electron build to a higher one with a test key. That update waits for working agents, refuses a wrong signature, and leaves the old version working when it fails.

**It stays fast.** Both versions are measured in the same way on the same computer, and the numbers are written down:

| What | Limit |
| --- | --- |
| Open the app, ready to type | 1 second, or no slower than the Tauri version where that one misses it too |
| Switch between tasks | 50 ms, or no slower than the Tauri version where that one misses it too |
| Processor when nothing runs | under 0.5% |
| With 5,000 old tasks | as fast as with 5, or no slower than the Tauri version where that one misses it too |
| Memory when idle | at most 1.5 times the Tauri version |
| Installer, each system | at most 160 MB |

**Where it is shown.** Linux on the owner's computer. Windows and macOS on the standard machines of GitHub, which are free for a public repository. What those machines can't show, such as a real mouse on the snap menu of Windows, is listed in `docs/GAPS.md` as untested.

## Constraints

- The Rust engine, the messages between window and engine, and the format of the data folder stay as they are. The speech program stays too. One condition in the engine is the exception, in the two places where it stands: it gives the tool for the browser tab, and with it the reading of the user's own terminals under the same questions, to agents on every system instead of on Windows only.
- The interface keeps its looks, words and shortcuts. What a user can see change stands in [design.md](design.md#interface).
- At the end there is one window program. The Tauri one is gone, and no Rust is left in the window.
- The app makes no network connection that the Tauri version doesn't make. On Windows and Linux, for example, Electron fetches its lists of words for the spelling check from Google unless told otherwise.
- It runs on the same systems: Windows 10 1809, macOS 13.3, and Linux with glibc 2.35, or newer. One loss is accepted: on macOS 11 and 12 the message that the system is too old disappears, because Electron doesn't start there.
- The repository on GitHub is public. Nothing private goes into it: no keys, no chats and no personal data, in files or in evidence. Runs that cost money need the owner's yes.

## Not part of this

- Moving unsent drafts and interface settings out of the old web views. Jetto has had no release.
- Working with the update keys, update lists or installed copies of Savrion.
- Cleaning up the workarounds for WebKit in `ui/`, refactoring the React code or redesigning a screen.
- New features, apart from what only Windows had and now works on macOS and Linux too: the browser tab, **Run scripts** for a web page beside the chat, and the right-click menu of a text box.
- A release for users, turning updates on, or paid signing certificates.
