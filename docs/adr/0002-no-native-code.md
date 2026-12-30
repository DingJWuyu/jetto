# 2. No native code in the window

Accepted, December 2026.

**Choice.** The window program is TypeScript only: no addon, no FFI library, no helper of our own that has to be compiled. What Electron and Node don't have comes from small tools of the system, started through one shared function.

**Why.** An addon has to be built, signed and tested for every system and again for new versions of Electron. That is the work this change takes away. Everything that looked like it needed one was tried without:

| Need | Without native code | Tried on |
| --- | --- | --- |
| Is `engine.lock` held? | Linux: `/proc/locks` and the open files of its owner. Mac and Windows: opening the file for ourselves alone | All three |
| One window for each data folder | Electron's own lock; on Windows also `window.lock` held open, which setup looks at | Windows |
| The snap menu of Windows | `titleBarOverlay` | Drawn on Windows; the menu itself needs Windows 11 and a mouse |
| Swap two folders in one step | Mac: `renamex_np` through `osascript`. Linux: `mv --exchange` or `perl`. Without these two renames, and the old one is put back when the second fails, as today | Mac, Ubuntu, Arch |
| Is an opened file really inside its folder? | Its device and number are compared with the file at the checked path | Not yet |
| Allow only on an unlocked Mac | `powerMonitor` says whether it is locked | The call answers; a locked Mac not yet |
| Better words for spelling | The dictionaries of Chromium, put into the profile from our own files | Linux, with no connection |

**Left out.** A small addon of our own, or `koffi`: they would keep our own buttons on Windows, for a build step on three systems. If one of the needs above fails in the build, an addon for that need alone is the way out, and this record says so then.
