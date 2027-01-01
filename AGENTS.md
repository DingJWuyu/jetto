# Jetto: for every agent that works here

Jetto is a fast, light desktop app for Linux, macOS and Windows that runs coding agents (Claude Code, Codex and others) side by side. The engine and speech program use Rust (`crates/`). The Electron window uses TypeScript (`apps/window/`). The interface uses React 19, TypeScript and plain CSS (`ui/`). It started from Savrion 0.2.0 in December 2026 and takes nothing over from there anymore. The measurements and test reports in `docs/` from before 26 December 2026 are about Savrion.

## Read first
1. `docs/PARTS.md`: how the parts talk, and what the tests taught. Long: search the heading you need.
2. `docs/GAPS.md`: what is missing or still untested. `docs/RELEASE.md`: making a release. Distinguish the published release from local work and prototypes.

## Build and test
Use Node 24 and the Rust toolchain in `rust-toolchain.toml`. Start at the repository root. See [the build requirements](README.md#build) for each system.

```sh
npm --prefix ui ci
npm --prefix apps/window ci
npm --prefix apps/window run build
```

The build checks the types and puts the interface, window and release engine in `target/window`. Keep the whole folder. To check a change, run the tests for the parts you touched. Run window tests on a private desktop, such as Xvfb on Linux.

```sh
cargo fmt --all --check
cargo clippy --workspace --all-targets --locked -- -D warnings
cargo build --workspace --examples --locked
cargo test --workspace --locked
npm --prefix ui test
npm --prefix apps/window test
npm --prefix ui run test:click
npm --prefix ui run sizes
npm --prefix apps/window run pack -- --test
node ui/test/e2e/run.mjs target/test-app --only open
```

The last two commands make a separate test build and open it with a pretend agent and a fresh `JETTO_DATA` for each flow. See [the driver and the full suite](ui/test/e2e/README.md) for the extra pretend programs and desktop services.

## Light and fast
Measure before and after a change that could affect these goals, both versions on the same machine with `ui/test/window/compare.mjs`. Report any regression. Where the old Tauri window missed a time on a machine, Jetto has to be at least as fast as that window was.

| What | Goal |
| --- | --- |
| Open the app, ready to type | 1 second |
| Switch between tasks | 50 ms |
| Memory when idle | At most 1.5 times the old window (423 MB on the owner's computer) |
| Processor when nothing runs | Under 0.5% of one core, with focus elsewhere and in the tray |
| Installer on each system | At most 160 MB |
| With 5,000 old tasks | As fast as with 5 |

[Measurements from 31 December 2026](docs/PARTS.md#light-and-fast), with those of the old window. Each pair gives 5 and 5,000 tasks. Memory counts the whole app, with different counters on each system.

| System | Start (ms) | Switch (ms) | Memory (MiB) | Open (%) | Tray (%) |
| --- | --- | --- | --- | --- | --- |
| Linux, Xvfb | 315 / 366 | 33.00 / 33.10 | 343.46 / 480.80 | 0.216 / 0.299 | 0.116 / 0.249 |
| Linux, Wayland | 562 / 602 | 35.60 / 42.40 | 375.21 / 500.13 | 0.183 / 0.250 | 0.100 / 0.200 |
| Windows Server 2025 | 390 / 595 | 45.10 / 62.05 (the old window took 61.35) | 155.70 / 240.29 | 0.182 / 0.312 | 0.104 / 0.104 |
| macOS 26, virtual M1 | 1,589 / 1,567 (the old window took 3,521 / 2,699) | 33.60 / 41.50 | 171.69 / 301.89 | 0.304 / 0.416 | 0.126 / 0.241 |

The Linux x64 AppImage was 156,146,168 bytes.

Draw only what can be seen. Nothing on a timer when an event can start it. Load heavy parts when they're first used. No new library when a few lines do the same.

## Rules
- Never open a window or terminal on the user's screen in a test. In Rust use the crate’s shared process helper (`CREATE_NO_WINDOW`). In the window use `apps/window/src/process.ts` (`windowsHide`). Only an editor the user asks for should show itself. Run browsers headless.
- Never stop programs by name, only what you started, by its id. The user may have Jetto open: leave it and its data (`~/.jetto`, `%LOCALAPPDATA%\Jetto`) alone.
- Tests use the pretend agent and no AI usage. Don't read or print tokens or sign-in files. Don't touch `~/.claude`, `~/.codex`, WSL or the global Git settings.
- Commit, push and publish only when the user asks for it.
- `ui/src/protocol.ts` is made from `crates/protocol`; don't edit it by hand.
- The first interface script stays under 150 KB gzipped, as the build prints it (`ui/test/first-size.mjs`, part of `npm test`). New screens load when they open.
- Use what is in `ui/src/kit` and `ui/src/style.css`; no interface libraries. No outlined frames, no orange text, real brand colours for logos, plain short English that a non-programmer understands.
- A limit exists only when the user sets one. Texts say what is true now, no "always" or "never".
- Say honestly what is untested. Put gaps in `docs/GAPS.md`, and how things work in `docs/PARTS.md`.
