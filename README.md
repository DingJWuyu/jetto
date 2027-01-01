<h1><img src="docs/guide/logo.svg" width="36" height="36" alt=""> Jetto</h1>

**All your AI coding agents in one app.** Jetto runs Claude Code, Codex and about 35 other agents side by side. Each task gets its own copy of your project, and you review and merge what you want to keep.

Jetto is built on [Savrion](https://github.com/savrion-app/savrion) 0.2.0 and goes its own way from there. See [Where it comes from](#where-it-comes-from).

## What it does

- **Run agents side by side.** Each task gets its own copy of the project, so agents don’t trip over each other. Or work straight in your folder, or chat without one.
- **See who needs you.** The overview shows every task. Answer a question, review or merge right from its row.
- **Catch clashes before you merge.** When two tasks change the same lines, Jetto says so and asks which goes first.
- **Keep only what you want.** Read the changes beside the chat, comment on lines and send the comments back as one message. Undo a turn or merge.
- **Find anything.** **Ctrl K** searches tasks, files, chats, commands and settings.
- **Use the accounts you have.** Your agents’ own prices and limits apply.

## Which agents work

| Agent | Support |
| --- | --- |
| **Claude Code**, **Codex CLI** | Built in |
| **OpenCode**, **Goose**, **Qwen Code**, **Kimi Code**, **Mistral Vibe**, **Cline**, **Aider** | Supported on Windows and Linux |
| 29 more, such as Gemini CLI, Copilot CLI and Cursor CLI, and any agent that speaks the [Agent Client Protocol](https://agentclientprotocol.com) | Experimental |

Install the agents you want separately. [Setup steps per agent](docs/guide/agents.md).

## Build

Jetto has no published downloads yet. Install Git 2.45.1 or newer, Node.js 24 (`.node-version`) and Rust 1.97 or newer. With rustup, `rust-toolchain.toml` chooses the release toolchain.

- **Linux** on x64 needs glibc 2.35 or newer, a C and C++ toolchain, OpenSSL development files, GTK 3, NSS, ALSA, GBM, `flock` from util-linux and a working Chromium sandbox. See the [Linux instructions](packaging/linux/README.md).
- **macOS 13.3 or newer** needs the command line tools of Xcode.
- **Windows 10 1809 or newer** on x64 needs Build Tools for Visual Studio with the **Desktop development with C++** workload, including the Windows SDK.

Run these commands at the repository root.

```sh
npm --prefix ui ci
npm --prefix apps/window ci
npm --prefix apps/window run build
```

Open `jetto` on Linux, `Jetto.app` on a Mac or `jetto.exe` on Windows in `target/window`. Keep the entire folder together. The window loads the interface from `app.asar` and starts `jetto-engine` beside it. To try a build with separate chats, set `JETTO_DATA` to an empty folder before starting the app. The usual folder is `~/.jetto` or, on Windows, `%LOCALAPPDATA%\Jetto`.

The microphone also needs `jetto-dictation`. The [Linux](packaging/linux/README.md), [Mac](packaging/mac/README.md) and [Windows](docs/RELEASE.md#build-and-test) packages include it. See [the window](apps/window/README.md) for development builds.

## Check a change

Run the window and click tests on a private desktop. The Linux tests need a display and a session bus.

```sh
npm --prefix ui test
npm --prefix apps/window test
cargo fmt --all --check
cargo clippy --workspace --all-targets --locked -- -D warnings
cargo build --workspace --examples --locked
cargo test --workspace --locked
npm --prefix ui run test:click
npm --prefix ui run sizes
```

More in [AGENTS.md](AGENTS.md), which coding agents read too.

## Good to know

- **Full access is selected on first start.** An agent can then run commands, read private files and change files outside your project without asking. Pick **Ask me** in the button with the model to approve each step. A project copy keeps edits apart but doesn’t isolate the agent.
- Jetto keeps chats, attachments and settings on your computer without encrypting them. Your agent can send prompts, files and command output to its provider. There is no telemetry.
- Jetto itself doesn’t look for new versions. It does keep Claude Code and Codex up to date: it asks npm once a day which version is newest. [How it works, and how to turn it off](docs/guide/agents.md#staying-up-to-date).
- The built-in browser tab works on Windows, macOS and Linux. On Linux it needs the Chromium sandbox.
- Everything that isn’t verified yet is listed in [Known limitations](docs/GAPS.md).

## Documentation

[First task](docs/guide/start.md) · [Agents](docs/guide/agents.md) · [Common questions](docs/guide/faq.md) · [How the parts fit together](docs/PARTS.md) · [Making a release](docs/RELEASE.md)

## Where it comes from

Jetto is a modified version of [Savrion](https://github.com/savrion-app/savrion) by Dan ([Dandr1s](https://github.com/Dandr1s)) and its contributors, taken from commit `5d30eb3be1b2a239ec92588e91ace6ffe123b68a` on 26 December 2026. It has another name and icon in every file that had them, and doesn’t take updates from Savrion. The Git history shows every change since. Jetto isn’t made or endorsed by the makers of Savrion, nor by those of the agents it runs.

Both use the [Apache 2.0 license](LICENSE). [The work of others in Jetto](THIRD_PARTY.md).
