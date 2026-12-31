# Windows update tests

These are the steps of the three files named in [the ledger](ledger.tsv), in their original order. The ledger counts each source file once. Window runs the flows in `ui/test/e2e` and the tests in `apps/window/test`. Window packages runs the installation tests in `packaging`. The original Tauri drivers remain available until the old window is retired.

## test-update.mjs

| Step | Where the check lives |
| --- | --- |
| Isolate Windows, choose the page and check the engine version | The original `--self-test` checks the Tauri driver. The Electron driver uses a private home, data folder and Git settings, the test archive's loopback port, the exact app URL and the engine's `format.json`. |
| Install the real programs | `windows-update.mjs` installs both downloads, asks both for their version and compares every file against the respective clean installation. |
| Refuse a mixed version and recover later | `test-runonce.mjs` removes the main executable mid-swap and tests a missing helper. `test-recovery.mjs` holds a file during restore and repeats the repair after releasing it. |
| Look once while idle and fetch only the list | `news-of-jetto.mjs` and `updates.test.ts` record requests and advance the clock. |
| Reject a foreign key, a changed list and a changed download | `news-of-jetto.mjs` covers all three. The installed test also serves the wrong key and changes a byte of setup. |
| Lose half the download, run out of space, get no answer or an empty list | `news-of-jetto.mjs`, `download.test.ts`, `fetch.test.ts` and `release.test.ts` check the transfer, available space, timeout and signed bytes. |
| Ask for a missing list by hand and automatically | `news-of-jetto.mjs` and `updates.test.ts` distinguish an empty release channel from an offline server. |
| Ask for a missing installer by hand and automatically | The same flow and tests check the quiet retry and the explanation on request. |
| Ignore the same or an older version | `release.test.ts` checks both and `download.test.ts` keeps a newer offer already on disk. |
| Turn checks off and reopen | `news-of-jetto.mjs` checks the saved switch and a manual request. |
| Change a file on disk after download | `test-self-update.mjs` changes the installer before the click. `setup.test.ts` also removes the uninstaller before the click. |
| Wait for an agent, update, keep the chat and draft, then read the news | `restart.mjs` waits for the running agent. `test-self-update.mjs` follows the click through setup and sends the saved draft once in the new window. |
| Refuse a silent downgrade | `windows-update.mjs` and `test-self-update.mjs` compare the installation and chats again after exit code 4. `test-downgrade.mjs` still checks the warning shown by interactive setup. |
| Stay in the tray | `test-self-update.mjs` counts native show events before and after asking to show the new window. |
| Reopen the old version after refusal | `windows-update.mjs` checks each reason on screen, reopens again and counts attempts. `install.test.ts` advances the clock to the end of the day without a retry. |
| Stop setup during installation | `test-runonce.mjs` ends setup by process id. `test-recovery.mjs` also cuts after every move and during a second repair. |
| Open Jetto while setup is working | `test-runonce.mjs` starts the old program during setup without `/R` and counts the resulting windows and engines. |
| Leave data of a newer version untouched | `open.mjs` checks the warning, unchanged format marker and engine count. |
| Uninstall and keep chats | `test.mjs` still exercises both uninstallers, including the installed Electron program. |
| Cancel a delayed restart and type in a separate chat | `restart.mjs` covers cancellation, recent typing, another click and the last draft check. |
| Change signing keys across two upgrades | `release.test.ts` checks what each generation accepts and `test-owner.mjs` checks the two signatures. The installed trial builds two versions with one temporary key. A third build and a key handover remain untried. |

## test-migration.mjs

The old driver opens a particular Windows beta of Savrion and checks its digest. The engine and its data format stay common to both windows. Jetto's migration trial uses data written by Tauri and a format 1 marker. It does not install that beta.

| Step | Where the check lives |
| --- | --- |
| Check paths, program identity and isolated folders | The original `--self-test` covers the beta's guards. `open.mjs` checks isolated Jetto profiles and data folders. |
| Open each engine on empty data | `open.mjs` and the two clean installations check first starts of the current builds. |
| Save a reply and a held follow-up, then copy the folder | `tauri.mjs` reads the recorded tasks and events. `recovery.mjs` checks that the backup precedes the format change. The beta's held message remains in the engine driver. |
| Reopen the old tasks, identities and history | `tauri.mjs` compares complete task and project records and every event with the fixture. |
| Schedule a message, edit it and reopen with review pending | The original driver still tests the queue revision across the beta migration. Engine tests in `crates/engine/tests/whole/schedule_routes.rs` check review and restart. |
| Let the old engine refuse newer data without changing it | `open.mjs` and `crates/engine/tests/whole/window.rs` check the newer format. The original beta driver also hashes its copy. |
| Approve a revision, then reopen with an empty queue and one answer | The engine driver keeps this protocol check. Neither the queue command nor its storage changed with the window. |
| Restore the snapshot to the beta and compare the originals | `recovery.mjs` checks the backup contents. Opening a rollback in the old beta stays with the original driver. |
| Release the original follow-up once, leaving the other message pending | The engine driver keeps the exact queue and history comparisons across both opens. `recovery.mjs` continues the old chat after migration. |

## test-window-migration.mjs

| Step | Where the check lives |
| --- | --- |
| Verify the test profile and a blank composer | `open.mjs` checks separate Chromium profiles. The original `--self-test` still checks the beta paths and WebView2 guards. |
| Type without sending, paste a file and remember the destination | `windows-update.mjs` uses the real paste handler, checks the saved path and bytes and reads the destination. |
| End and reopen the original window | `crash.mjs` restores a draft after a page crash and after quitting at the last letter. `tauri.mjs` reads attachments saved by the old engine. |
| Upgrade, reopen twice and compare text, attachment and destination | `test-self-update.mjs` checks these in the next installed Electron version. Tauri's WebView2 local storage is outside the shared engine data. The Electron trial covers an Electron upgrade, with no import of WebView2's unsent drafts. |
