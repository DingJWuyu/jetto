# Task: build the Electron window

The ledger of the build. What it has to be stands in [intent.md](intent.md), what is decided in [design.md](design.md), what the old window can do in [docs/parity.md](docs/parity.md). This file says how far we are, what shows it, and what was decided on the way. Only the orchestrator changes it.

## How it is worked

| Role | Who | Does |
| --- | --- | --- |
| Orchestrator | Claude Opus 5.6 | Cuts the work, briefs, checks the evidence, judges the findings, keeps this file, opens the pull requests |
| Builder | `gpt-6.3-astra`, persistent | Builds one milestone with its tests |
| Reviewer | `gpt-6.3-astra`, high, with a fresh context every round | Checks a finished milestone. Changes nothing |
| Second reviewer | `claude-opus-5-6`, high | Only in the third round, apart from the first, when two rounds sent the milestone back. Its quota is small |
| Advisers | `gpt-6.3-astra`, high. `gemini-4-carbon`, high | The first read the first draft of this file. The second looks once when a serious problem is left after three rounds, and only then: its quota is small too |
| Owner | The user | Reviews and merges the pull requests. Isn't asked anything before that |

**A milestone is done when**

1. each of its rows in docs/parity.md names its evidence for each system in it, and the evidence is a run, a picture or a recording of the real Electron window, or a unit test where the row asks for no more;
2. the workflow **Window** is green on Windows, macOS and Linux for the commit that is reviewed, and it really ran what it was asked: a flow, a frame or a file that isn't there is a failure;
3. each file and unit test of the old window that belongs to it has its line in the ledger, and the tests elsewhere that read or drive that part of the old window have a version for the new one. The old ones stay beside them until M17;
4. the old window still builds and passes the tests that the milestone could touch (not M17);
5. a reviewer has looked, and no serious finding is open. At most three rounds. What is left then gets `[!]` here and in the pull request;
6. it is pushed on its own branch with its own pull request, on top of the one before.

`[!]` can't stand on something that intent.md asks for under Verification. That is worked on until it holds, or the reason why it can't goes to the owner in the pull request.

**What a test may not hide.** With `JETTO_POS` or `JETTO_DATA` the old window writes the tray, notifications and the start at sign-in into files instead of using the system. The new one keeps that for tests, so M4, M8, M12 and M13 also need one ordinary start on a machine of GitHub that is thrown away, where the system itself is asked. An answer counts when its words stand in the chat on the screen, not when a file says that the turn is done. What such a machine can't show goes into docs/GAPS.md.

**A reviewer** gets the intent, the design, the rows, the commit range and the way to run it, and not the builder's own account. First they compare the old source with the new one without the list, and write down what is missing. Then they look at acceptance, code and security. A finding needs a case in which a user, their data or the next milestone is hurt. Taste, more process, and attackers who already run code as the user are left out.

Status: `[ ]` open, `[~]` in work, `[?]` in review, `[x]` done, `[!]` done with an open problem.

## Milestones

The order is the order of the pull requests. Putting packages together (M12a, M12b, M13a) can begin after M4a in a worktree of its own, and is finished in its turn.

### [x] M0. The design is settled

- **Goal:** what an agent must not guess is decided and approved by the owner, and this plan is checked.
- **Evidence:** intent.md, design.md, `ui/src/bridge.ts` (checked by `tsc`), docs/adr, docs/parity.md. Approved on 30 December 2026.
- **Review:** The design, by `gpt-6.3-astra` high: six blockers and two suggestions. All were checked. Five were taken over as proposed; the three about recovery after an update, the unlocked Mac and the sandbox were solved in another way (design.md, ADR 2). This plan, by `gpt-6.3-astra` high: ten findings, all checked against the source and taken over (decisions 6 to 10).

### [x] M1. Jetto opens in Electron and answers

- **Goal:** On all three systems an unpacked Jetto (Electron, interface, engine beside it) opens the unchanged interface on a fresh data folder, starts the engine or finds a running one, and the words of the pretend agent's answer stand in the chat. What the rest stands on is there: the layout of the program, `window.lock`, the bridge with its checks on both sides, one driver for the real window over the DevTools protocol, the workflow **Window** on every pull request, and the ledger with its script.
- **Rows:** S1, S6 (without the failed restore of an update), S7, S12, C1.
- **Depends on:** M0.
- **Evidence:** eight flows in the real window and the unit tests on windows-2025, macos-26 and ubuntu-24.04, [run 52741570368](https://github.com/DingJWuyu/jetto/actions/runs/52741570368) for `7d137417`. The rows name their tests. A first look at the numbers on the owner's Linux computer, five starts each in turn, without a graphics card (Xvfb): ready to type after 553 ms (Tauri 710 ms), 395 MB at rest (Tauri 282 MB, so 1.40 times; the limit is 1.5). The processor at rest is over 0.5 % of a core in both versions there.
- **Review:** Round 1, `gpt-6.3-astra` high, sent it back: a dead connection when the engine ends during the start, a window that ends without a word when Chromium's profile can't be used, a link with a name that isn't UTF-8. All three were shown, then repaired with tests that failed before. A blank first frame went to M2. Round 2 confirmed the repairs and found one more way to a folder with such a name, through a link. The orchestrator didn't take it for a blocker (it needs a folder whose name isn't text), closed it with one condition and a test, and called no third round.

### [x] M2. The window behaves like Jetto's

- **Goal:** Place, size, title bar, zoom, full screen, keys, icon, colours and times are as before on each system.
- **Rows:** S2, S11, W1 to W10 (W8 without the tray).
- **Depends on:** M1.
- **Evidence:** 29 flows in the real window on windows-2025, 31 on macos-15-intel, 30 on ubuntu-24.04 with X11 and 2 with Wayland, [run 52792449063](https://github.com/DingJWuyu/jetto/actions/runs/52792449063) for `439c0321`. The title bars stand beside those of the old window, in light and dark, at 100 % and 130 %, and look the same except for the three buttons that Windows draws itself. Five starts each in turn on the owner's Linux computer: ready to type after 393 to 402 ms (M1 635 to 659 ms), 395 to 401 MB at rest (M1 374 to 378 MB in the same turns), so 1.43 times Tauri at most.
- **Review:** Three rounds, the most there are. Round 1, `gpt-6.3-astra` high: with a scale that isn't whole the window moved a little at every start, and the name of a chat didn't drag the window. Round 2, the same model afresh: with such a scale dragging the name made the window grow, and a quick drag did nothing. Round 3, `gpt-6.3-astra` and `claude-opus-5-6`, both high and apart from each other: Search's Clear lay under Windows' Minimise in a low window, a dark desktop that only the portal knows was shown light, a still press on the name moved the window, "Match system" without a portal needed a new start (astra), and full screen on Windows had no buttons (Opus). All were shown, then repaired with tests in the real window. One wasn't taken over: after the release the window follows the pointer for a few more pixels. Only a pointer that jumps shows it, and coordinates of the page would be wrong on Windows while the window moves. The repairs of round 3 (`ebfc961a`, `439c0321`) weren't reviewed again.

### [x] M3. The engine and the page may fall over

- **Goal:** A killed engine, a page that crashes, a backup, an older engine and a data folder of the Tauri version lose nothing. The folder is made once by the old window at `c2d56bd0`, with made-up content, and its projects, tasks, chats and engine settings are compared one by one.
- **Rows:** C2, C3, C4, C5, C9, C10 (main window).
- **Depends on:** M1.
- **Evidence:** Unit tests for the engine, the backup, an older engine and crashes, and flows in the real window on each system (`crash`, `recovery`, `backup`, `tauri` and `return`): a killed engine while an agent works and during a send, a real backup and a failed one, four crashes of the page in a row with the plain page and the way back, a crash at three moments of the first start, an interface that can't be drawn, an engine that never answers, a draft after a crash and after quitting at once, and the folder in `fixtures/tauri` that the old window made at `c2d56bd0` (three projects, six tasks with 101 events, two attachments, two settings, an automation). [Run 52801417116](https://github.com/DingJWuyu/jetto/actions/runs/52801417116) at `3dca2204` is green on three systems: 43 flows on Windows, 45 on a Mac, 44 on Linux under X11 and 2 under Wayland. An engine of an older version is a pretend one with real pipes and locks: no earlier release runs in that test. Five starts each in turn on the owner's Linux computer: ready to type after 375 ms, 414.64 MB at rest, Tauri 349.89 MB in the same turns. That is under the limit of 423 MB from the first measuring by 8 MB only, so M16 has to look at memory.
- **Review:** Three rounds, the most there are. Round 1, `gpt-6.3-astra` high: a crash during the first load ended Jetto, a marker with broken bytes was read in another way than before, and a crash behind the message about a failed backup started another engine. Round 2, the same model afresh: a crash during the first picture ended Jetto, and a crash during a backup took the reason of its failure along, so a second engine tried again without a word. Round 3, apart from each other: `gpt-6.3-astra` high passed it. `claude-opus-5-6` high sent it back: a crash right at the start could still end Jetto a second later (the late word about the first load), the button of an interface that can't be drawn did nothing, and beside an engine that never answers there was a message but no window. All were shown, then repaired with tests that fail without the repair. The repairs of round 3 (`50a1fbc2`) weren't reviewed again.

### [x] M4a. It stays

- **Goal:** Closing hides the window and agents go on. It comes back from the tray, the Dock and by a second start. Quitting and signing out ask when agents work, once at a time, and lose no draft. A Mac has its menus.
- **Rows:** S3, S8, S9, S10, O7 (without chats in windows), O8.
- **Depends on:** M2, M3.
- **Evidence:** Unit tests for the drafts, the one decision about quitting, the menus and the Linux tray, and flows in the real window (`lifetime`, `tray`): closing while an agent works, a quiet start, quitting idle, busy, during a reconnect, with an unsaved message and with a page that hangs, the end of a session (also while a question of Quit is open), a window that is killed two seconds after an edit, a signal at eleven moments of the start, and the system's own icon and menu after an ordinary start (Windows' shell, the Mac's status bar and Dock, on Linux a small panel that comes early or late, `stalonetray`, and neither). [Run 52826639815](https://github.com/DingJWuyu/jetto/actions/runs/52826639815) at `e3fd85a1` is green on three systems: 57 flows on Windows, 64 on a Mac, 66 on Linux under X11 and 2 under Wayland. Windows ended twenty sessions in a row with the last letter still in the composer and kept each of them ([run 52804327078](https://github.com/DingJWuyu/jetto/actions/runs/52804327078)). The sessions are ended by the system's messages to the window, on Linux by a system bus that belongs to the test: nobody signs out for real. Under a nested niri that was quit by hand, the whole draft was there afterwards. Five starts each in turn on the owner's Linux computer with a tray, at `20bf8b22`: 369.62 MB at rest, Tauri 263.73 MB in the same turns, the limit is 423 MB.
- **Review:** Three rounds, the most there are. Round 1, `gpt-6.3-astra` high: Windows lost the draft at sign-out, Quit during a reconnect ended without a question, and a panel that starts after Jetto got no icon. Round 2, the same model afresh: on Linux the window never heard of a shutdown, and a signal behind an open question of Quit lost the last edit. Round 3, apart from each other: `claude-opus-5-6` high sent it back, because a desktop that takes its display away (niri) lost the end of a draft that Chromium held back for up to a minute. `gpt-6.3-astra` high sent it back, because the test of the dialog without a window had never passed on a Mac, and because the end of a Mac session got the words of an open Quit instead of its own. Once that test worked, it showed a real fault: such a dialog holds the whole program on a Mac, so no signal got through. Building M13a showed another: a signal in the first tenths of a second was lost. All were shown, then repaired with tests that fail without the repair. After the pull request was open, 10,000 starts that were cut short on GitHub's Linux machines showed a last one: 23 times the page still sent a word to a window that was already gone, and the message about that error held a Jetto without a window. What was repaired after round 3 (`ed038c0d`, `09d32f0c`, `e3fd85a1`, `74c4a5ab`) wasn't reviewed again.

### [x] M4b. It comes back by itself

- **Goal:** The start at sign-in works as before, and the tray and the Dock show how many tasks wait, in the user's colour.
- **Rows:** S5, O6, W8 (tray).
- **Depends on:** M4a.
- **Evidence:** Unit tests for the entry at sign-in on each system, the list of waiting tasks, the session bus and the icons, and flows in the real window (`startup`, `waiting`, `tray`): the switch in Settings is off at first, writes the entry and clears it, the system's own tool reads the entry back and its command starts Jetto quietly in the tray, `--uninstall` clears our entry and leaves another program's alone, a moved copy under a Chinese path takes its entry along on Windows, two waiting tasks give the number, the tip and both names in the menu and go one by one, also behind the plain page, and the icon follows the chosen colour. [Run 52826648716](https://github.com/DingJWuyu/jetto/actions/runs/52826648716) at `45ec44f8` is green on three systems: 63 flows on Windows, 69 on a Mac, 71 on Linux under X11 and 2 under Wayland. Nobody signs in again for real: the test starts the command that it read from the system. The pictures and counts given to the system are compared, nobody looked at a real taskbar or Dock.
- **Review:** Three rounds, the most there are. Round 1, `gpt-6.3-astra` high: the count on a Linux dock went as soon as its sender ended, and letters outside the code page could make Jetto overwrite another copy's entry. Round 2, the same model afresh: a failed export of the Run key still led to a write, its file could get into a backup, and without environment variables Linux had no count. Round 3, apart from each other: `claude-opus-5-6` high passed it with one point, an `&` in a title that a Mac menu lost. `gpt-6.3-astra` high sent it back, because two reads without an answer in time could still lead to a write, and the count stood still behind the plain page after a fourth crash. All were shown, then repaired with tests that fail without the repair. What was repaired after round 3 (`8e9477fc`, `3310292a`, `1e14706f`) wasn't reviewed again.

### [x] M5. Files go in and out

- **Goal:** Picking, dropping, pasting, showing, opening and saving files, and links.
- **Rows:** F1 to F9.
- **Depends on:** M4b.
- **Evidence:** Unit tests for checked paths and links, names for saving, pictures, the kinds of files, the search for editors on each system and their arguments, and flows in the real window (`attachments`, `dialogs`, `file-actions`): the system's own dialogs belong to the window that asked and Escape changes nothing, two pictures and a note dropped into a message reach the agent after the originals are gone, a dropped folder becomes the project, a picture pasted with the system's keys, saving a picture and a chat and a refusal that leaves no half file, showing, opening and editing a file of a task at its line, and each kind of click on a link opening it once outside. On Windows a script opens in the real Notepad, which can be seen and outlives Jetto. [Run 52842529545](https://github.com/DingJWuyu/jetto/actions/runs/52842529545) at `568ca032` is green on three systems: 71 flows on Windows, 76 on a Mac, 78 on Linux under X11 and 2 under Wayland. No other real editor, no file manager and no browser is started: the test build writes down what it would hand over. The drags come from Chromium's test interface.
- **Review:** Three rounds, the most there are. Round 1, `gpt-6.3-astra` high, sent it back with six findings, four of them repaired: a picture that an agent was still writing was saved cut off over a good one, Save as lost names such as `.editorconfig`, an `.asar` archive passed for a folder, and Linux didn't find a text editor whose entry lies in a folder. Two were left out on purpose. The reviewer called one of them a blocker: an agent that swaps a folder in the moment between the check and the opening can bring a picture from outside the task onto the page. An agent has the rights of the user and can copy that picture into the task itself, so this would protect nothing. The other is a variable in PATH that was made after the start of Jetto. Round 2, the same model afresh, sent it back with three: a workspace file could open in an IDE although the user had chosen another program for text (Linux), entries in deeper folders still weren't found, and names that only Windows refuses were changed on every system. Round 3, apart from each other: `claude-opus-5-6` high sent it back, because on Windows Notepad and editors that are an `.exe` started without a visible window and ended with Jetto. It also found that a Mac offered no New Folder, that choosing began in Downloads each time and that others couldn't read a saved file. `gpt-6.3-astra` high passed it, with the last of these and a text editor that wasn't found when the system speaks Chinese. All were repaired. What was repaired after round 3 (`df062ec4`, `b2b5f6f1`, `c5b00aa5`, `cf486fa2`) wasn't reviewed again.
- **Repaired here for earlier milestones:** The checks of this pull request and the next went red in three flows that had been green, each for a fault of the product. A preference was lost on Windows when another program had its file open for a moment (M2, `40c4e3a8`). The last words of a draft could miss the store when Jetto ended right after the page's answer: 5 of 300 ends under load, 0 of 600 after the repair (M4, `06b7bed5`). On a Mac 4 of 360 quick drags by the name of a chat stopped short, because the release came after a move without a button (M2, `a1c6219f`). They stand here so that the pull requests before this one keep the commits that were checked. The first review of M7 read these three and found one gap: letters typed between the page's last answer and the end were still lost. M7 closes it (`218d00f3`).

### [x] M6. What stands beside a chat

- **Goal:** PDF, web page, sound, film, charts, visuals and Office files. A hostile page in each frame reaches nothing, and one that never ends leaves the page answering within 50 ms, on all three systems. Run scripts asks `can` first.
- **Rows:** F10 to F14, X1 (frames).
- **Depends on:** M5.
- **Evidence:** Unit tests for the paths, kinds, ranges, permissions and policies of a preview, the old tests of the interface against the new `see/`, and six flows in the real window (`files`, `visuals`, `frames`): a PDF that is turned, searched and replaced while it is open, sound and H.264 that play, jump and come in parts, a page that counts zero connections with everything off and with scripts only, and arrives at the counter once the internet is allowed, a script that never ends beside which the page answers within 50 ms and takes a letter, and after which the next script runs in another process, a Word document, a sheet and a picture, charts and visuals. A hostile page finds no `window.jetto`, Node, Electron, cookie, `jetto:`, `pic:`, `file:` or other visit, opens nothing, goes nowhere and downloads nothing, and the flow goes red when a leak or a download is planted. [Run 52843304368](https://github.com/DingJWuyu/jetto/actions/runs/52843304368) at `13372080` is green on three systems: 77 flows on Windows, 82 on a Mac, 84 on Linux under X11 and 2 under Wayland.
- **Review:** One round. `gpt-6.3-astra` high passed it with three points. With scripts off an old page (HTML 4.01) was drawn by the rules of a modern one and lost its layout. The flow tried a download but never looked for the file: with the protection taken away on purpose it stayed green, and now it goes red. Both are repaired (`cfe432d0`, `77b42404`). The third stays: what plays is what Chromium plays, so on Linux a Motion JPEG recording that GStreamer could play has to be opened in its own program. That follows from one Chromium on every system.

### [x] M7. Chats in windows of their own

- **Goal:** They open, come back, close with their draft kept, and have no right that isn't theirs.
- **Rows:** C6 (without its browser page), C7, C8, C10 (their windows), O7 (their entries), X2 (without updates).
- **Depends on:** M4b, M6.
- **Evidence:** Unit tests for the saved windows, the numbered attempts to close, the rights of each window over every call of the bridge, the place of a new window and a second connection to the engine, and flows in the real window (`windows`, `chat-desktop`): two chats in windows of their own that open once, keep their title, width and place on top, and send each message once; half a message that comes back to the main window; a save that fails or never answers; Quit and a new start with both windows, also with a screen that is gone; four crashes of one page, after which its chat opens in the main window and the other goes on; every call that only the main window has, tried from a chat's page; a chat dragged out of the sidebar and files dropped on its window; the menu of the tray. [Run 52872029587](https://github.com/DingJWuyu/jetto/actions/runs/52872029587) at `b44e1aac` is green on three systems: 101 flows on Windows, 104 on a Mac, 110 on Linux under X11 and 3 under Wayland. The missing screen is a changed place in the saved file, and nobody dragged a window between two real screens.
- **Review:** Three rounds, the most there are. Round 1, `gpt-6.3-astra` high, sent it back with three findings. A chat that was closed or given back lost its draft when Jetto was killed a moment later (`7d572597`). Letters typed after the last question about drafts were lost at Quit, at a shutdown and at SIGTERM (`218d00f3`). On Windows only the main window's taskbar button showed how many tasks wait (`e0a6f87f`). Round 2, the same model afresh, sent it back with three. A page could begin without its local storage, and closing such a chat wiped its good draft. That was an old fault from M2: 4 of 113 restarts here and 5 of 93 on Windows, and none of 499 and 122 since the page first waits for an answer (`95008732`). Quit during a rename made a half typed name real and lost the text in that file (`0b0a237f`). While one page was away after a crash, the other windows missed their news (`cb601fb3`). Round 3, apart from each other: `claude-opus-5-6` high passed it with two points, `gpt-6.3-astra` high sent it back. Both had found that closing a chat's window can lose unsaved text of a file. With a name half typed it was the whole text, in 5 of 6 trials, and right after typing the last 300 ms, in 6 of 6. The other points were tests: the new crash flow stopped at the question of Quit on Windows, and two flows had come into the suite of the old window. Opus also proved an older fault that stands in the old window's code too: when a chat came back, the main window's older text of a file replaced the newer one. All were repaired (`b9c7d449` to `2ea31ed0`). A flow holds the database busy while the window closes, and goes red without each of the two repairs. The second review of M10a read what was repaired after round 3 and found that a chat opened at once, while the store was slow, still showed the older text of a file. That is repaired too (`b44e1aac`), and the third review of M10a reads it. The flow with the recorded data folder of the old window went red on every system the day after it was recorded, because finished chats of another day stand folded. It opens that group now (`689f6233`).

### [x] M8a. What there is to tell

- **Goal:** Which news there is, once each, with its words, buttons and sound, a yes or no that answers only its own question, and the message in the page while the user looks at Jetto.
- **Rows:** O1 (what is told), O2 (the rule for Allow and the answer), O3, O4, O5 (the choices and the sound in the window).
- **Depends on:** M7.
- **Evidence:** All 18 tests of `news.rs`, the two of its history and the five of the sound choices moved over one by one, and flows in the real window (`news`, `news-sound`, `asks`, `autos`): a question with a short command that can be answered from the notice and one that can only be opened, its answer, a failure, each told once with its words and buttons and taken back when it is answered in the window; nothing told twice after the engine was killed; news that goes on while the page comes back after a crash and behind the plain page after the fourth; two chats that ask at once, of which only the one out of sight is announced, and **Open** that goes there; a press on Allow that counts once and only for the question it showed; the choices of sounds after a restart. [Run 52879392981](https://github.com/DingJWuyu/jetto/actions/runs/52879392981) at `9068ae92` is green on three systems: 109 flows on Windows, 112 on a Mac, 118 on Linux under X11 and 3 under Wayland. Nothing shows outside the window yet: that is M8b.
- **Review:** One round. `gpt-6.3-astra` high passed it with two points, both repaired. While the main page came back after a crash, which takes up to four seconds, a press on Allow was lost and what finished in that time was never told. Now the connection stays after every crash and only the page stops listening (`ebadff3a`), and a flow that was red before presses Allow in that moment. A sound choice was confirmed before it was safe on the disk (`b364d87d`).

### [x] M8b. The system shows it

- **Goal:** Windows, macOS and Linux show it with its buttons and take it back. Nothing shows after a no.
- **Rows:** O1 and O2 on each system, O5 in a notification, O9, and the notification "Jetto is still here" of the first close (S3).
- **Depends on:** M8a.
- **Evidence:** Unit tests for the messages of the Linux session bus, cut at every byte, for a service that is slow, refuses or is replaced, for the buttons of a notification that was replaced, and for a Mac that is locked, was locked before the start or doesn't say. A flow in the real window on each system (`notifications`), on a desktop of GitHub's that is thrown away afterwards. Linux: dunst shows a question with a title full of markup as plain text, Allow on it runs the command, a press on the answer brings the window forward, Quit takes the reminder back, and `notify-send` says it once dunst has ended. Windows: the question stands in Action Center with both buttons, goes when it is answered in the window and at Quit, a reminder that a crash left behind goes at the next start and that of another copy stays, and shortcut, name, icon and activator belong to this copy alone. Mac: Notification Center gets each notification, and only a copy outside an app bundle uses `osascript`. [Run 52888083218](https://github.com/DingJWuyu/jetto/actions/runs/52888083218) at `c29b243e` is green on three systems: 111 flows on Windows, 113 on a Mac, 119 on Linux under X11 and 3 under Wayland. Not shown: a press on a real button on Windows and on a Mac, a Mac that is really locked, the sound of a Windows notification, and how GNOME, KDE and Wayland bring the window forward. They stand in `docs/GAPS.md`.
- **Review:** Two rounds. Round 1, `gpt-6.3-astra` high, sent it back with four findings. A Mac that was locked before Jetto started didn't count as locked, so Allow would have worked from the lock screen (`65c4d8e5`). One slow answer of the Linux service made the buttons of all earlier notifications useless (`380a3459`). On Windows, notifications of a window that had crashed stayed for good (`6b7c2d19`). An unpacked copy on Windows took the presses on notifications away from the installed one (`4feec263`). Round 2, the same model afresh, passed it with two smaller points, both repaired by the orchestrator: a late answer on Linux could take back the next question of the same chat (`2e14999b`), and a second copy with its own data cleared the notifications of the first (`3f51e2eb`).

### [x] M9. Writing and speaking

- **Goal:** Spelling without a connection, the menu of a text box, input methods, and speaking a message with its own download and check of a model.
- **Rows:** T1 to T4.
- **Depends on:** M5, M7.
- **Evidence:** Unit tests for the choice of dictionaries, the download and check of a model, the speech program and its order of sound and end, and flows in the real window (`spelling`, `writing`, `speak`): a wrong word is underlined without a connection and its suggestions come first in the menu, in English and German at once, while a proxy counts no request of the check (Windows and Linux; a Mac asks its own service); cut, copy, paste and Select all, a picture from the clipboard, and on X11 a copied file, alone and with its path as text; the title of a chat edited from the menu beside a selected draft; composition of Chinese, Japanese and Korean with Enter and undo; a message spoken with a made-up microphone while the window hides, crashes and loads again, and a microphone that changes windows without late words. On Linux fcitx5 Pinyin was tried by hand under X11 and Wayland, with the list of words at the caret. [Run 52888083037](https://github.com/DingJWuyu/jetto/actions/runs/52888083037) at `e8795fdb` is green on three systems: 118 flows on Windows, 120 on a Mac, 128 on Linux under X11 and 3 under Wayland. No real microphone, no real model and no native input method on Windows and Mac was used.
- **Review:** Two rounds. Round 1, `gpt-6.3-astra` high, sent it back with four findings: Cut, Paste and a suggestion in the menu of a chat's title changed the draft of the message (`012ac070`), a speech program that died took words along that it had already said (`b08f4f94`), two quick right clicks got the suggestions of the wrong word (`cc26e45e`), and Paste of a copied file emptied the selection (`35ed2248`). Round 2, the same model afresh, passed it with four smaller points, all repaired: F6 out of the menu lost the new title (`42ebeef6`), at 175 % with a small zoom some right clicks opened no menu (`2dd92aa7`), a file copied in GNOME Files came as its path (`2b6c3b7e`), and a broken pipe hid why speaking had failed (`9f8f6863`). Each repair has a test that was red without it, except the rounding at 175 %, which is tested as a click without an answer. After that the first right click on a Mac opened the menu without better words, because the system's first look-up took longer than the 600 ms the menu waited. It waits up to two seconds now (`48d361d0`), and the flow prints the time: 572 ms in the run above.

### [x] M10a. A page stands in the tab

- **Goal:** The user opens a page on Windows, macOS and Linux, steers it, finds words in it and sees it in its place, and no page gets out of the tab.
- **Rows:** B1, B4, B6, B7, B8, X1 (tab).
- **Depends on:** M6.
- **Evidence:** Unit tests for the rules of addresses, folders and requests, the steps of the history and the files of a site, and flows in the real window (`tab`, `tab-guard`, `tab-rest`, `tab-keys`, `tab-workers`, `tab-place`): a website and a file of the project with redirects, forms, events and a WebSocket; sizes, zoom, colours and developer tools; a hostile page that finds no `window.jetto`, no file of another task, no private file, no cookie of another project and no way out of the tab, and that goes red when a leak is planted; a page that opens 200 windows and downloads while the interface answers within 50 ms, and a dialog of a page out of sight that stays out of sight; a page that rests, comes back after a restart in its layout and place, and can be used before its last file has come; every key of Jetto with the focus in a text box of the site, the search, the mouse buttons and the menu; plain, shared and service workers with files that change; the four edges on the screen at several scales. [Run 52890554414](https://github.com/DingJWuyu/jetto/actions/runs/52890554414) at `4a8a5ab9` is green on three systems: 137 flows on Windows, 139 on a Mac, 148 on Linux under X11 and 4 under Wayland. The dialogs of the system for printing and saving a picture were not opened, and `prompt()` of a page gives nothing.
- **Review:** Three rounds, the most there are, and one more look at the last repairs. Round 1, `gpt-6.3-astra` high, sent it back with five findings: a page stayed open when its task moved (`abafd1a0`), a side button of the mouse went two steps (`fc881c5a`), a hidden page changed its size (`1cb690cc`), a first visit that was cancelled couldn't be tried again (`a842e49b`), and typing didn't return to the page after Find (`0eb0e559`). Round 2, the same model afresh, sent it back because the developer tools could not open (`e1b1b6aa`), with four smaller points: one click opened two sites (`721122cb`), a page out of sight showed its dialog over another chat (`aefecc71`), the first file of a chat closed its website (`995296e0`), and shared and service workers couldn't read the files of their page (`f1fa4679`). The builder's provider stopped its thread during that last repair, so the orchestrator wrote it and what came after. Round 3, apart from each other: `claude-opus-5-6` high passed it with two points, `gpt-6.3-astra` high sent it back with one fault and three points. A shared worker stopped answering after a reload, a service worker that answers from its cache went on showing old files, and that of a website could hang in two chats (`34cced2b`); a slow file kept the old picture over the page (`ef6e3e1d`); Load everything again did nothing on a page with unsaved changes (`0d26eff7`). `gemini-4-carbon` high then looked once at these last repairs and sent them back with one fault and two points: Stop, or a second address, lost against a visit that was still getting ready (`466f7c50`), and a page with a file that never comes lost its place and picture (`4d5cf696`). The third, two chats that leave project files for the same website at the same moment and wait for each other, didn't happen in 12 tries and stands in `docs/GAPS.md`. Each repair has a flow that was red without it.
- **Repaired here for M7:** A file that got a new name right after its chat came back lost the text written in the chat's own window. The old window has the same fault. Found by round 3, `881e6c5e`.

### [x] M10b. The page asks, and the user points at it

- **Goal:** What a page wishes waits for the user, an element that is pointed at goes into the message with its file and line, a page that crashes or never ends says so, and a page goes along when its chat moves to another window.
- **Rows:** B2, B5, B9, C6 (its browser page).
- **Depends on:** M7, M10a.
- **Evidence:** Unit tests for the order of the last click and the check that follows it, for the names of files and lines, and for a download on a disk without hard links, and flows in the real window (`tab-asks`, `tab-life`, `tab-point`): camera, microphone, place and clipboard asked, allowed for one document and gone after a reload; a copy button and a locked pointer after a click and neither without one; a file that a website reads at once, changes only after the answer and that stays whole until then; two downloads to the same name of which both stay; a download that goes on out of sight; a sign-in that serves the page and its scripts at once, a wrong password and a cleared one; an element of an HTML file and of a React page with its picture, name, file and line in the message; a real print dialog that stays open for six seconds on X11; a page that is killed and one in an endless loop while the interface answers and the draft stays; a chat with its page that moves to a window of its own and back. On GitHub all flows went well at `ab7c8806`: Windows 158, X11 173, Wayland 4, an Intel Mac 160 ([run](https://github.com/DingJWuyu/jetto/actions/runs/53010392283)). Real cameras and microphones, the question of macOS itself, real sticks and network folders, and pages that loop without a click are not shown. They stand in `docs/GAPS.md`.
- **Review:** Three rounds, the most there are, and one more look. Round 1, `gpt-6.3-astra` high, sent it back with six findings: a download could replace a file that had come meanwhile (`c3a45b27`), the scripts behind a sign-in stayed out (`eaabebdd`), an accepted download ended when its page went to rest (`18903674`), and a page dialog, the last input of a gesture and a move during the first visit (`c25e6a1b`, `507a3d71`, `3d480a38`). Round 2, the same model afresh, sent it back with three: a slow visit or an open sign-in counted as a page that hangs (`412d4de6`), Quit left the part of a download on another disk (`9930befd`), and Stop left the question of the sign-in (`7ca7e844`). Round 3, the same model and `claude-opus-5-6` high apart, both sent it back with six in all: an open print dialog counted as a page that hangs (`372a1921`), a website emptied an existing file and then couldn't write it (`1fade971`, `4a6624af`), copy buttons and pointer lock were refused (`43320c3d`), a download needed twice its size on a disk without hard links (`bc571e1a`), a closed warning never came back (`38dae85c`), and pointing waited for a slow visit (`5516b6c1`). Then `gemini-4-carbon` high looked at these repairs once and passed them with three smaller points, all repaired with a flow that was red before: printing from a frame (`ffc6f535`), a website that kept a file in its storage read it again without the user, and with one site in two chats the question went to the hidden one (`0ceda936`). These last repairs had no review of their own.
- **Repaired here for M10a:** a page whose picture failed as it went out of sight kept its old place, seen twice on an Intel Mac at GitHub (`ab7c8806`).

### [ ] M11. The browser tab, for agents

- **Goal:** A real agent is offered the tool on every system and uses it. The condition in the engine changes here, with the check of an engine without `--fake`.
- **Rows:** B3.
- **Depends on:** M10b.
- **Evidence:**
- **Review:**

### [ ] M12a. The Windows setup

- **Goal:** `setup.exe` is built from the Electron window on GitHub, is at most 160 MB, and installs, opens, answers, goes over an older one and goes away on a clean system. The switches of Electron are off, and the licences of what is inside are named.
- **Rows:** U6, S5 (installed, Windows).
- **Depends on:** M9, M11.
- **Evidence:**
- **Review:**

### [ ] M12b. The app for the Mac

- **Goal:** `Jetto.app`, its `.dmg` and its archive for both processors, with the same demands. An older macOS says itself that Jetto needs 13.3.
- **Rows:** U8, S5 (installed, Mac).
- **Depends on:** M12a.
- **Evidence:**
- **Review:**

### [ ] M13a. The Linux packages

- **Goal:** AppImage, `.deb`, `.rpm` and `.tar.xz`, with the same demands. The `.deb` and the `.rpm` bring their sandbox along.
- **Rows:** S5 (installed, Linux).
- **Depends on:** M12b.
- **Evidence:**
- **Review:**

### [ ] M13b. The question for the sandbox

- **Goal:** On an Ubuntu that blocks the sandbox the AppImage and the archive ask once. A yes, a no, asking again in Settings and a moved file do what design.md says.
- **Rows:** `can` and `allow_sandbox` of the bridge.
- **Depends on:** M13a.
- **Evidence:**
- **Review:**

### [ ] M14a. A new version is found and trusted

- **Goal:** The tools that make and sign a release know the new packages. The window finds a release, checks its signature, version and sum, fetches it and offers it. Whatever is wrong leaves nothing behind and says what kind of problem it is. Ordinary builds keep their empty addresses and keys.
- **Rows:** U1, U2, U7.
- **Depends on:** M7, M12a, M12b, M13b.
- **Evidence:**
- **Review:**

### [ ] M14b. A new version is agreed on

- **Goal:** Jetto asks agents, websites and every window before it restarts for a new version, waits when something works, and can be called off up to the last draft. Every way back leaves it as it was, with its engine.
- **Rows:** U3, X2 (updates).
- **Depends on:** M14a.
- **Evidence:**
- **Review:**

### [ ] M15a. An update is put in, on a Mac and Linux

- **Goal:** Two real builds of different versions with a test key inside: the app of the Mac, the AppImage, the folder of the archive and the `.deb` go from one to the other, keep chats, drafts and looks, and are stopped at each step without leaving a mix.
- **Rows:** S4 (all but Windows), U4, U5.
- **Depends on:** M14b.
- **Evidence:**
- **Review:**

### [ ] M15b. An update is put in, on Windows

- **Goal:** The same for the installed copy on Windows, where setup is the helper. A setup that was cut off is finished, also when `jetto.exe` can't start in between.
- **Rows:** S4, S6 (failed restore), U4, U5 (Windows).
- **Depends on:** M14b.
- **Evidence:**
- **Review:**

### [ ] M16. Side by side

- **Goal:** Both windows are compared on copies of the same data, the old one as built from `c2d56bd0`. The whole suite runs with the new window, click tests in the Chromium of this Electron, the ledger has no open line, and the numbers of intent.md under "It stays fast" are measured in the same way for both, over all their processes, with 5 and with 5,000 tasks. What is slower or missing is repaired here.
- **Rows:** I1, I2, and every row that is still empty.
- **Depends on:** M15a, M15b.
- **Evidence:**
- **Review:**

### [ ] M17. The old window goes

- **Goal:** `apps/desktop` and everything that only served it is gone from code, packages, workflows, checks of licences and documents. No Rust is left in the window. PARTS, GAPS, RELEASE, README, AGENTS and the guide say what is true now. A last review looks at the whole: the seams between the milestones, and `main` against the end of the stack.
- **Depends on:** M16.
- **Evidence:**
- **Review:**

## Decisions

What was decided during the build, by the orchestrator. The design wins over this list. Where the design turned out to be wrong, the line says so, and the pull request names it for the owner.

| # | Decision | Left out, and why |
| --- | --- | --- |
| 1 | `gpt-6.3-astra` builds, and a fresh `gpt-6.3-astra` reviews. Opus 5.6 joins in the third round only, as the owner asked | Another model in every round: the quotas of Opus and Gemini are too small. What a reviewer of the builder's own model may miss is caught by the flows in the real window on three systems, and by the orchestrator, who reads the parts with the highest risk (M1, M6, M10, M14, M15) |
| 2 | The new window lives in `apps/window`. Until M17 both windows can be built, and `ui/src/link.ts` takes the bridge when `window.jetto` is there, else Tauri | A long branch without the old window: then nothing can be compared side by side |
| 3 | A new workflow **Window** runs on each push to a branch of this work, with the engine built once per system and kept in the cache | The existing workflows: they are made for the old window, run on `test/next` and on the default branch only, and take hours. They are changed over in M12 to M17 |
| 4 | Pull requests in one stack, each based on the one before. The owner merges from the bottom | One large pull request; separate ones on `main` that conflict with each other |
| 5 | The ledger is one file of tab-separated lines: `path` or `path::test` at `c2d56bd0`, the milestone, what replaces it, its evidence, or why it isn't needed. A script makes the list from Git: 63 files and 243 tests under `apps/desktop`, and a written list of the tests, scripts and workflows elsewhere that read or drive the old window. Lines of later milestones may be open, none in M16 | The Rust tests alone: tests in `ui/test` and `packaging` hold rules of the old window too. Asking `cargo` for its tests: it only knows those of one system |
| 6 | The engine changes in two places, not one: the condition for the browser tool stands in `task.rs:480` and in `spare.rs:212`. **Corrects the design.** It is the same condition that the owner allowed to change | Only the first one: an agent that was started ahead would be thrown away each time on a Mac and Linux, without a word |
| 7 | 17 milestones instead of 11. The large ones are cut where one half can be used without the other, and cases that need a later part are finished with that part | Few large pull requests: nobody can judge them |
| 8 | `allow_sandbox` is added to the bridge. **Adds to the design**, which has the question in Settings but had no call for it | |
| 9 | Old data and an update are two different things to show. M3 opens a folder of the Tauri version (without its drafts, as intent.md says). M15 goes from Electron to Electron, with drafts and looks | The old flow for updates: it needs published releases, and Jetto has none |
| 10 | Tests move over with the part they test | All of them in M16: then half the suite would still test the old window until the end |
| 11 | A review and the next milestone run side by side, each in its own checkout. What the review finds is repaired on the branch it belongs to and merged upwards | Waiting for each other: most of the time of M1 after its first version went into waiting, above all for a Mac of GitHub |
| 12 | On GitHub's Intel Mac the tests of the interface check their results but not their time limits. Windows, Linux and Mac with Apple silicon keep the limits | Making search and the colours of code faster for that one machine, as M2 had begun: the interface isn't part of this move, and such a change needs a review of its own. It was taken back. Waiting for macos-26 each time: 10 to 15 minutes, and often no machine |
| 13 | A builder hands in after two hours at the latest, with a list of what is open. Speed and memory are measured against the limits of intent.md and made better in M16 only | Working on until nothing can be improved: M2 took three hours, and one of them went into measuring under the limit and into time limits of old tests |
| 14 | `title_bar` of the bridge also carries the chosen theme. **Adds to the design**: the window needs it to open in the right colour when Jetto and the system disagree | Asking the page: it is there only after the first frame |
| 15 | M4 is cut in two, so there are 19 pull requests. It covers about 3,000 lines of the old window, and one half works without the other. The lines of the ledger keep the name M4 | One milestone of three hours, as M2 was |
| 16 | The bridge gets `drag` in `window`. **Adds to the design**: a double click on the name of a chat edits it, so the system can't have that press, and without `drag` the name would no longer move the window as it did. It doesn't snap to an edge and can't work under Wayland | Giving the name to the system: then its double click enlarges the window. Leaving it out: the name is the largest thing in the title of a chat |
| 17 | When the engine can't start, the first start ends with the reason at once. A window that is already open goes on trying, as the old one does | Waiting 20 seconds at the first start too, as the old window does, with nothing to see |
| 18 | M8 is cut in two as well, so there are 20 pull requests. Its lines of the ledger keep the name M8. On Linux the window speaks to the notification service itself, in TypeScript, as the old one did in Rust: Electron's own notifications there can't be silent and don't escape what a stranger wrote | One milestone of three hours. Electron's notifications on Linux: a title from GitHub with markup in it would be shown as markup |
| 19 | In full screen on Windows the page draws its three buttons, as before, because Windows shows none there. Maximise then leads back to the window | Leaving the corner empty: then only the keyboard leaves full screen |
| 20 | M10 is cut in two, so there are 21 pull requests. Its lines of the ledger keep the name M10 | One milestone of three hours: about 1,900 lines of the old window, and on a Mac and Linux it is new |
| 21 | What WebView2 brought along in the browser tab and Electron doesn't have is built: a bar to find words, a menu for the right click, the keys for reload, zoom and back, and the question for a name and password of a website. **Adds to the design**: `find` of the bridge takes the words, and `found` answers. `prompt()` of a page can't be had in Electron and gives nothing | Leaving them out: the tab of the old window has them on Windows |
| 22 | A project's own files reach the browser tab through the `Fetch` part of the DevTools protocol, which touches only their address | `protocol.handle` for all of `http`: tried, and it breaks redirects, `Origin` and the errors of other websites on this computer |
| 23 | M12 is cut in two, so there are 22 pull requests: the setup of Windows and the app of the Mac have no file in common. Its lines of the ledger keep the name M12. Setup takes the names of its files from a list, because Electron has about 130 of them where the old window had six, and keeps today's rule for each file | Changing whole folders in one step, as design.md says: uninstalling and a folder that holds something of the user need the names all the same, and then there would be two rules |
| 24 | M13 is cut in two, so there are 23 pull requests. In the `.tar.xz` the program moves to `Jetto/app`, and `Jetto/jetto` becomes a short script that starts it. Electron ends before any script of ours runs when it has no sandbox, so what starts it has to decide. The AppImage has `AppRun` for that already | Starting the program a second time after it failed: that is a crash report of the system each time, and a wait |
| 25 | M14 and M15 are cut in two, so there are 25 pull requests. Their lines of the ledger keep the names M14 and M15 | Two milestones of three hours each: 2,900 lines of the old updater and 1,900 of its tests and tools |
| 26 | The part of a `.deb` update that runs as root starts the installed Jetto with `--no-sandbox`, because Electron ends at once as root without it. It runs before Chromium, draws nothing, opens no page and takes only signed bytes | A program of its own for root: one more to build, sign and keep safe. A shell script: it can't check the signature |
| 27 | Two folders are swapped in one step through `perl`, which can call the system for it, and with two renames where that isn't possible. The old window called the system itself | Native code in the window, which ADR 0002 leaves out. Only two renames: a power cut between them leaves no Jetto in its place |
| 28 | The tools for releases change over to the packages of the new window in M14a, before the old window goes in M17 | Knowing both: no release of the old window was made or will be |
| 29 | The bridge gets `paste` in `window`, for Paste in the menu of a text box. **Adds to the design**: a page sees a copied file only as its path, or not at all, and the window pastes what Ctrl V would | Reading the clipboard in the page, as the old window did on Windows: files don't come through |
| 30 | The name and password for a website stay in Chromium's memory until Jetto ends or the cookies of the project are cleared. **Corrects the design**, which said that nothing is kept | Forgetting them after the first answer: every script and picture behind the sign-in asks again, so such a page never works. The old window kept them the same way |
| 31 | A website may write to the clipboard and lock the pointer for one second after a press of the user in its main frame. **Corrects the design**, which refused everything outside its list | Refusing: every copy button in a website fails without a word. Asking each time: no browser does, and the answer would come after the press has expired |
| 32 | A website may read a file that the user chose for it and write to an empty one. Its first write to a file with contents is refused while the tab asks, and works after Allow once. **Adds to the design.** The old window held the write until the answer | Turning the file dialogs of websites off, as the builder did first: a function of the old window would be gone. Allowing every write: a page changes a file that was only opened. Waiting with a dialog inside the check: a nested event loop in Chromium's file code, which can end the whole program |

## Open problems

None yet.
