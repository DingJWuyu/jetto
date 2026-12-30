# 3. Jetto keeps its own updater and packages

Accepted, December 2026.

**Choice.** The rules, the signed list and the packages stay. The window's part is written again in TypeScript, and the scripts in `packaging/` pack an Electron program instead of a Tauri one.

**Left out: `electron-updater` with `electron-builder`, and Electron's `autoUpdater`.**
- On a Mac both go through Squirrel, which only takes an app with a real signature. Jetto is signed ad hoc, without a certificate of Apple, and updates itself today.
- They don't know Jetto's rules: wait for agents, drafts and websites, a `.deb` through apt with a second check as root, a key that can change, and putting the old version back.

**What it costs.** We keep about 5,000 lines of update code and its tests ourselves.
