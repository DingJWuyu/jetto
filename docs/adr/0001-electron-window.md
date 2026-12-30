# 1. Electron and TypeScript for the window

Accepted, December 2026.

**Choice.** The window is an Electron program in TypeScript, with the same Chromium on Windows, macOS and Linux. The Rust engine stays a program of its own.

**Left out**
- *Tauri with the web view of each system* (until now): each feature is adapted and checked three times, and some stop at one system.
- *Tauri with a Chromium of its own (CEF)*: one engine too, but the window stays in Rust, and in December 2026 this is still a branch of Tauri that is being worked on.
- *Chromium without Electron (CEF, nw.js)*: more of our own code for windows, tray, notifications and packages.

**What it costs.** Installers of up to about 145 MB instead of 10, about 1.3 times the memory, and fixes of Chromium reach the user only with a new version of Jetto. So the version of Electron is pinned, and one that gets no fixes anymore isn't released.
