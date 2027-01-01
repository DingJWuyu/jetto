# The work of others in Jetto

Jetto’s own code uses Apache-2.0. The package check compares declared licences with the project’s accepted list. Installed copies include third-party notices in `third-party.txt`. Artwork and trademarks need separate review.

## Not from a package

| What | From | Licence |
| --- | --- | --- |
| The code that Jetto started from, changed since | [Savrion](https://github.com/savrion-app/savrion) 0.2.0, by Dan (Dandr1s) and its contributors | Apache-2.0, in `LICENSE` |
| Fonts Geist and Geist Mono | [The Geist Project Authors](https://github.com/vercel/geist-font), through Fontsource | [OFL 1.1](https://openfontlicense.org). May be shipped inside the app, with the licence text. Not sold on their own. A changed font needs another name if the authors reserved theirs |
| Speech model, downloaded only when the user asks | [Parakeet Ultra](https://huggingface.co/handy-computer/parakeet-ultra-gguf) by Moondream, from NVIDIA's Parakeet TDT 0.6B v3 | CC BY 4.0 |
| Smaller speech model, downloaded only when the user asks | [Whisper small](https://huggingface.co/handy-computer/whisper-small-gguf) by OpenAI | Apache-2.0 |
| Line icons in `ui/src/kit/icons.ts` | [Lucide](https://lucide.dev), partly from Feather | ISC, and MIT for Feather. Adapted: rounder corners |
| Drawings of the agent logos, same file: Claude, the OpenAI mark (shown for Codex) and OpenCode | [Lobe Icons](https://github.com/lobehub/lobe-icons) `@lobehub/icons-static-svg` 1.107.0 | MIT, for the drawing only. See below |
| Logos of the agents in `ui/src/agent-brands.ts` | [Lobe Icons](https://github.com/lobehub/lobe-icons) `@lobehub/icons-static-svg` 1.107.0; Hermes Agent, Snowflake (for Cortex Code), Poolside, CodeBuddy and MiniMax from the Lobe Icons repository, December 2026; GitLab from [Simple Icons](https://simpleicons.org) 16.41.0; Gemini is `gemini-color` from `@lobehub/icons-static-svg` 1.107.0, the mark Google uses since 2025, with the path drawn once and reused | MIT; GitLab CC0. For the drawing only. Poolside without the fade of its outer ring. See below |
| More logos in the same file, each from its maker, December 2026 | Auggie: [ACP registry `auggie/icon.svg`](https://github.com/agentclientprotocol/registry/blob/main/auggie/icon.svg). Factory Droid: [ACP registry `factory-droid/icon.svg`](https://github.com/agentclientprotocol/registry/blob/main/factory-droid/icon.svg). crow-cli: [ACP registry `crow-cli/icon.svg`](https://github.com/agentclientprotocol/registry/blob/main/crow-cli/icon.svg). Corust Agent: [ACP registry `corust-agent/icon.svg`](https://github.com/agentclientprotocol/registry/blob/main/corust-agent/icon.svg). Stakpak: [ACP registry `stakpak/icon.svg`](https://github.com/agentclientprotocol/registry/blob/main/stakpak/icon.svg), in the teal of [its GitHub picture](https://github.com/stakpak). IBM Bob: [bob.ibm.com/icon.svg](https://bob.ibm.com/icon.svg). Kimchi: the mark of [`.github/assets/kimchi-logo.svg`](https://github.com/getkimchi/kimchi/blob/main/.github/assets/kimchi-logo.svg). VT Code: [`resources/icons/vtcode-mark.svg`](https://github.com/vinhnx/VTCode/blob/main/resources/icons/vtcode-mark.svg). Autohand: [`assets/autohand-mark.svg`](https://github.com/autohandai/code-cli/blob/main/assets/autohand-mark.svg). Harn: [`website/src/components/Logo.tsx`](https://github.com/burin-labs/harn/blob/main/website/src/components/Logo.tsx). Aider: traced from [`aider/website/assets/icons/apple-touch-icon.png`](https://github.com/Aider-AI/aider/blob/main/aider/website/assets/icons/apple-touch-icon.png). Open Interpreter: [openinterpreter.com/icon.svg](https://www.openinterpreter.com/icon.svg), a plain circle | ACP registry: Apache-2.0. Kimchi, VT Code, Autohand, Harn and Aider: Apache-2.0, the licence of their repository. Bob and Open Interpreter: no licence stated. For the drawing only; each mark stays a trademark of its owner, see below. Scaled to a 24 box. Autohand's rings are drawn a little thicker so they show at 14 px. Bob's visor fade is simplified to one colour |
| Git logo in `ui/src/computer.tsx` | [Jason Long](https://git-scm.com/community/logos) | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/), adapted to inline SVG |
| Marks of OpenAI and ElevenLabs in `ui/src/connect-facts.tsx` | [Simple Icons](https://simpleicons.org) | CC0 1.0. The mark of OpenRouter there is from [openrouter.ai](https://openrouter.ai/brand), December 2026. Each mark stays a trademark of its owner, see below |
| Marks of services on the Plugins screen, `ui/src/brands.ts` | [Simple Icons](https://simpleicons.org) 16.41.0 | [CC0 1.0](https://github.com/simple-icons/simple-icons/blob/develop/LICENSE.md). Each mark stays a trademark of its owner, see below |
| Marks with colours of their own on the Plugins screen, `ui/src/marks.ts`, each from its maker, December 2026 | Gmail, Google Drive, Calendar, Docs, Sheets and Slides: the 2026 marks on [workspace.google.com](https://workspace.google.com/products/gmail/) (`gstatic.com/images/branding/productlogos/gmail_2026` and so on). Google Chrome and Google Maps: `fonts.gstatic.com/s/i/productlogos`. Playwright: [playwright.dev/img/playwright-logo.svg](https://playwright.dev/img/playwright-logo.svg). Figma: [its app icon](https://static.figma.com/app/icon/2/favicon.svg). Supabase: [supabase.com/favicon/favicon.svg](https://supabase.com/favicon/favicon.svg). Slack: the mark in the header of [slack.com](https://slack.com). GitLab: [press kit](https://about.gitlab.com/press/press-kit/). Hugging Face: [huggingface.co/brand](https://huggingface.co/brand). Shopify: [brand assets](https://www.shopify.com/brand-assets). Firebase: [brand guidelines](https://firebase.google.com/brand-guidelines). PostHog: [posthog.com/brand/posthog-logomark.svg](https://posthog.com/brand/posthog-logomark.svg). Obsidian: [obsidian.md/images/obsidian-logo-gradient.svg](https://obsidian.md/images/obsidian-logo-gradient.svg). Cloudflare: [cloudflare.com/logo.svg](https://www.cloudflare.com/logo.svg). Jira, Confluence and Trello: [atlassian.design](https://atlassian.design/foundations/logos). Context7: [its repository](https://github.com/upstash/context7/tree/master/public). Airtable: the Simple Icons drawing in the colours of [airtable.com/favicon.ico](https://www.airtable.com/favicon.ico) | No licence stated for most; Context7 MIT. For the drawing only; each mark stays a trademark of its owner, see below. Numbers rounded and spare parts left out |
| Inside `pdfjs-dist`, for PDFs: fonts from Foxit, character maps from Adobe, OpenJPEG, the JBIG2 decoder of PDFium, qcms and a small colour profile | [PDF.js](https://github.com/mozilla/pdf.js), which has them in `standard_fonts`, `cmaps`, `wasm` and `iccs` | Foxit, Adobe and PDFium BSD-3-Clause, OpenJPEG BSD-2-Clause, qcms MIT, the profile CC0. Its Liberation fonts (GPL with exceptions) and QuickJS are left out. The texts go along in `pdf/licences` and `third-party.txt` |
| SQLite, inside `libsqlite3-sys` | [SQLite](https://sqlite.org/copyright.html) | Public domain |
| Zstandard, inside `zstd-sys` | [Meta](https://github.com/facebook/zstd) | BSD-3-Clause |
| The installer's own code | [NSIS](https://nsis.sourceforge.io/License) | zlib. Its LZMA part is CPL 1.0, with an exception for installers |

The Windows installer includes Electron's `LICENSE` and `LICENSES.chromium.html` beside `jetto.exe`. When the spelling dictionaries are present, their notices are in `resources/dictionaries`.

## Product names and logos

Jetto is independent. A licence for an icon drawing does not grant trademark permission. Review the [Claude Code terms](https://code.claude.com/docs/en/legal-and-compliance), [OpenAI brand guidelines](https://openai.com/brand/), [GitHub logos](https://github.com/logos) and [OpenCode brand assets](https://opencode.ai/brand) before distribution. The same holds for the logos of the other agents in `ui/src/brands.ts` (Google, xAI, Cursor, Alibaba Qwen, Moonshot Kimi, AWS Kiro, Cline, Goose, Mistral, Kilo Code, GitLab, JetBrains, Cognition Devin, Qoder, Amp, Meta Muse, Nous Research Hermes Agent, Poolside, Tencent CodeBuddy, MiniMax, IBM Bob, Augment Code, Factory, Snowflake, Kimchi, VT Code, Stakpak, Autohand, Corust, crow-cli, Harn, Aider, Open Interpreter). Codex shows the OpenAI mark. Cortex Code shows the Snowflake mark, as its own entry in the ACP registry does. Confirm permission for the app and its screenshots or use plain names where permission is missing.

## Package inventory

The list covers the Rust workspace with speech enabled and the npm lockfiles of the interface and the Electron window. The optional HEIC decoder and its extra dependencies are disabled in the beta and excluded from this list.

<!-- Made by packaging/licences.mjs. Change nothing below this line. -->

### Rust

**In the Windows app: 123**

| Package | Licence |
| --- | --- |
| [adler2](https://github.com/oyvindln/adler2) 2.0.1 | 0BSD OR MIT OR Apache-2.0 |
| [adobe-cmap-parser](https://github.com/jrmuizel/adobe-cmap-parser) 0.4.1 | MIT |
| [aes](https://github.com/RustCrypto/block-ciphers) 0.8.4 | MIT OR Apache-2.0 |
| [anyhow](https://github.com/dtolnay/anyhow) 1.0.105 | MIT OR Apache-2.0 |
| [base64](https://github.com/marshallpierce/rust-base64) 0.23.1 | MIT OR Apache-2.0 |
| [bitflags](https://github.com/bitflags/bitflags) 2.13.2 | MIT OR Apache-2.0 |
| [block-buffer](https://github.com/RustCrypto/utils) 0.10.4 | MIT OR Apache-2.0 |
| [block-buffer](https://github.com/RustCrypto/utils) 0.12.2 | MIT OR Apache-2.0 |
| [block-padding](https://github.com/RustCrypto/utils) 0.3.3 | MIT OR Apache-2.0 |
| [bytes](https://github.com/tokio-rs/bytes) 1.12.2 | MIT |
| [cbc](https://github.com/RustCrypto/block-modes) 0.1.2 | MIT OR Apache-2.0 |
| [cff-parser](https://github.com/jrmuizel/cff-parser) 0.2.0 | MIT OR Apache-2.0 |
| [cfg-if](https://github.com/rust-lang/cfg-if) 1.0.5 | MIT OR Apache-2.0 |
| [chacha20](https://github.com/RustCrypto/stream-ciphers) 0.10.2 | MIT OR Apache-2.0 |
| [cipher](https://github.com/RustCrypto/traits) 0.4.4 | MIT OR Apache-2.0 |
| [const-oid](https://github.com/RustCrypto/formats) 0.10.3 | Apache-2.0 OR MIT |
| [core_detect](https://github.com/thomcc/core_detect) 1.0.0 | MIT/Apache-2.0 |
| [cpufeatures](https://github.com/RustCrypto/utils) 0.2.17 | MIT OR Apache-2.0 |
| [cpufeatures](https://github.com/RustCrypto/utils) 0.3.2 | MIT OR Apache-2.0 |
| [crc32fast](https://github.com/srijs/rust-crc32fast) 1.5.6 | MIT OR Apache-2.0 |
| [crypto-common](https://github.com/RustCrypto/traits) 0.1.7 | MIT OR Apache-2.0 |
| [crypto-common](https://github.com/RustCrypto/traits) 0.2.2 | MIT OR Apache-2.0 |
| [digest](https://github.com/RustCrypto/traits) 0.10.7 | MIT OR Apache-2.0 |
| [digest](https://github.com/RustCrypto/traits) 0.11.3 | MIT OR Apache-2.0 |
| [ecb](https://github.com/magic-akari/ecb) 0.1.2 | MIT |
| [encoding_rs](https://github.com/hsivonen/encoding_rs) 0.8.44 | (Apache-2.0 OR MIT) AND BSD-3-Clause |
| [equivalent](https://github.com/indexmap-rs/equivalent) 1.0.3 | Apache-2.0 OR MIT |
| [euclid](https://github.com/servo/euclid) 0.20.14 | MIT / Apache-2.0 |
| [fallible-iterator](https://github.com/sfackler/rust-fallible-iterator) 0.3.0 | MIT/Apache-2.0 |
| [fallible-streaming-iterator](https://github.com/sfackler/fallible-streaming-iterator) 0.1.9 | MIT/Apache-2.0 |
| [fastrand](https://github.com/smol-rs/fastrand) 2.5.0 | Apache-2.0 OR MIT |
| [flate2](https://github.com/rust-lang/flate2-rs) 1.1.11 | MIT OR Apache-2.0 |
| [foldhash](https://github.com/orlp/foldhash) 0.2.0 | Zlib |
| [generic-array](https://github.com/fizyk20/generic-array.git) 0.14.7 | MIT |
| [getrandom](https://github.com/rust-random/getrandom) 0.3.4 | MIT OR Apache-2.0 |
| [getrandom](https://github.com/rust-random/getrandom) 0.4.4 | MIT OR Apache-2.0 |
| [hashbrown](https://github.com/rust-lang/hashbrown) 0.17.2 | MIT OR Apache-2.0 |
| [hashlink](https://github.com/djc/hashlink) 0.12.3 | MIT OR Apache-2.0 |
| [hybrid-array](https://github.com/RustCrypto/hybrid-array) 0.4.16 | MIT OR Apache-2.0 |
| [indexmap](https://github.com/indexmap-rs/indexmap) 2.15.0 | Apache-2.0 OR MIT |
| [inout](https://github.com/RustCrypto/utils) 0.1.4 | MIT OR Apache-2.0 |
| [itoa](https://github.com/dtolnay/itoa) 1.0.19 | MIT OR Apache-2.0 |
| [libsqlite3-sys](https://github.com/rusqlite/rusqlite) 0.39.1 | MIT |
| [log](https://github.com/rust-lang/log) 0.4.35 | MIT OR Apache-2.0 |
| [lopdf](https://github.com/J-F-Liu/lopdf.git) 0.42.0 | MIT |
| [md-5](https://github.com/RustCrypto/hashes) 0.10.6 | MIT OR Apache-2.0 |
| [memchr](https://github.com/BurntSushi/memchr) 2.8.4 | Unlicense OR MIT |
| [miniz_oxide](https://github.com/Frommi/miniz_oxide/tree/master/miniz_oxide) 0.9.1 | MIT OR Zlib OR Apache-2.0 |
| [mio](https://github.com/tokio-rs/mio) 1.2.6 | MIT |
| [multiversion_no_op](https://github.com/hsivonen/multiversion_no_op) 1.0.0 | Apache-2.0 OR MIT |
| [nom](https://github.com/rust-bakery/nom) 8.0.0 | MIT |
| [num-traits](https://github.com/rust-num/num-traits) 0.2.19 | MIT OR Apache-2.0 |
| [once_cell](https://github.com/matklad/once_cell) 1.21.4 | MIT OR Apache-2.0 |
| [pdf-extract](https://github.com/jrmuizel/pdf-extract) 0.12.1 | MIT |
| [pin-project-lite](https://github.com/taiki-e/pin-project-lite) 0.2.19 | Apache-2.0 OR MIT |
| [pom](https://github.com/J-F-Liu/pom.git) 1.1.0 | MIT |
| [postscript](https://github.com/bodoni/postscript) 0.14.1 | Apache-2.0/MIT |
| [proc-macro2](https://github.com/dtolnay/proc-macro2) 1.0.107 | MIT OR Apache-2.0 |
| [quick-xml](https://github.com/tafia/quick-xml) 0.42.0 | MIT |
| [quote](https://github.com/dtolnay/quote) 1.0.47 | MIT OR Apache-2.0 |
| [rand](https://github.com/rust-random/rand) 0.10.5 | MIT OR Apache-2.0 |
| [rand_core](https://github.com/rust-random/rand_core) 0.10.1 | MIT OR Apache-2.0 |
| [rangemap](https://github.com/jeffparsons/rangemap) 1.9.0 | MIT/Apache-2.0 |
| [rusqlite](https://github.com/rusqlite/rusqlite) 0.41.1 | MIT |
| [scopeguard](https://github.com/bluss/scopeguard) 1.2.0 | MIT OR Apache-2.0 |
| [serde](https://github.com/serde-rs/serde) 1.0.230 | MIT OR Apache-2.0 |
| [serde_core](https://github.com/serde-rs/serde) 1.0.230 | MIT OR Apache-2.0 |
| [serde_derive](https://github.com/serde-rs/serde) 1.0.230 | MIT OR Apache-2.0 |
| [serde_json](https://github.com/serde-rs/json) 1.0.157 | MIT OR Apache-2.0 |
| [serde_spanned](https://github.com/toml-rs/toml) 1.1.3 | MIT OR Apache-2.0 |
| [sha2](https://github.com/RustCrypto/hashes) 0.10.9 | MIT OR Apache-2.0 |
| [sha2](https://github.com/RustCrypto/hashes) 0.11.3 | MIT OR Apache-2.0 |
| [simd-adler32](https://github.com/mcountryman/simd-adler32) 0.3.10 | MIT |
| [simdutf8](https://github.com/rusticstuff/simdutf8) 0.1.5 | MIT OR Apache-2.0 |
| [similar](https://github.com/mitsuhiko/similar) 2.7.0 | Apache-2.0 |
| [smallvec](https://github.com/smallvec/smallvec) 1.16.6 | MIT OR Apache-2.0 |
| [socket2](https://github.com/rust-lang/socket2) 0.6.7 | MIT OR Apache-2.0 |
| [stringprep](https://github.com/sfackler/rust-stringprep) 0.1.5 | MIT/Apache-2.0 |
| [syn](https://github.com/dtolnay/syn) 2.0.119 | MIT OR Apache-2.0 |
| [syn](https://github.com/dtolnay/syn) 3.0.10 | MIT OR Apache-2.0 |
| [tempfile](https://github.com/Stebalien/tempfile) 3.27.0 | MIT OR Apache-2.0 |
| [termcolor](https://github.com/BurntSushi/termcolor) 1.4.1 | Unlicense OR MIT |
| [thiserror](https://github.com/dtolnay/thiserror) 2.0.21 | MIT OR Apache-2.0 |
| [thiserror-impl](https://github.com/dtolnay/thiserror) 2.0.21 | MIT OR Apache-2.0 |
| [tinyvec](https://github.com/Lokathor/tinyvec) 1.13.3 | Zlib OR Apache-2.0 OR MIT |
| [tokio](https://github.com/tokio-rs/tokio) 1.54.2 | MIT |
| [tokio-macros](https://github.com/tokio-rs/tokio) 2.7.2 | MIT |
| [toml](https://github.com/toml-rs/toml) 1.2.3+spec-1.1.0 | MIT OR Apache-2.0 |
| [toml_datetime](https://github.com/toml-rs/toml) 1.1.3+spec-1.1.0 | MIT OR Apache-2.0 |
| [toml_parser](https://github.com/toml-rs/toml) 1.1.7+spec-1.1.0 | MIT OR Apache-2.0 |
| [toml_writer](https://github.com/toml-rs/toml) 1.2.0+spec-1.1.0 | MIT OR Apache-2.0 |
| [transcribe-cpp](https://github.com/handy-computer/transcribe.cpp) 0.6.0 | MIT |
| [transcribe-cpp-sys](https://github.com/handy-computer/transcribe.cpp) 0.6.0 | MIT |
| [transcribe-cpp-types](https://github.com/handy-computer/transcribe.cpp) 0.6.0 | MIT |
| [ts-rs](https://github.com/Aleph-Alpha/ts-rs) 12.0.1 | MIT |
| [ts-rs-macros](https://github.com/Aleph-Alpha/ts-rs) 12.0.1 | MIT |
| [ttf-parser](https://github.com/harfbuzz/ttf-parser) 0.25.1 | MIT OR Apache-2.0 |
| [type1-encoding-parser](https://github.com/jrmuizel/type1-encoding-parser) 0.1.1 | MIT |
| [typenum](https://github.com/paholg/typenum) 1.20.1 | MIT OR Apache-2.0 |
| [unicode-bidi](https://github.com/servo/unicode-bidi) 0.3.18 | MIT OR Apache-2.0 |
| [unicode-ident](https://github.com/dtolnay/unicode-ident) 1.0.27 | (MIT OR Apache-2.0) AND Unicode-3.0 |
| [unicode-normalization](https://github.com/unicode-rs/unicode-normalization) 0.1.26 | (MIT OR Apache-2.0) AND Unicode-3.0 |
| [unicode-properties](https://github.com/unicode-rs/unicode-properties) 0.1.5 | (MIT OR Apache-2.0) AND Unicode-3.0 |
| [weezl](https://github.com/image-rs/weezl) 0.1.12 | MIT OR Apache-2.0 |
| [winapi-util](https://github.com/BurntSushi/winapi-util) 0.1.11 | Unlicense OR MIT |
| [windows](https://github.com/microsoft/windows-rs) 0.62.2 | MIT OR Apache-2.0 |
| [windows-collections](https://github.com/microsoft/windows-rs) 0.3.2 | MIT OR Apache-2.0 |
| [windows-core](https://github.com/microsoft/windows-rs) 0.62.2 | MIT OR Apache-2.0 |
| [windows-future](https://github.com/microsoft/windows-rs) 0.3.2 | MIT OR Apache-2.0 |
| [windows-implement](https://github.com/microsoft/windows-rs) 0.60.2 | MIT OR Apache-2.0 |
| [windows-interface](https://github.com/microsoft/windows-rs) 0.59.3 | MIT OR Apache-2.0 |
| [windows-link](https://github.com/microsoft/windows-rs) 0.2.1 | MIT OR Apache-2.0 |
| [windows-numerics](https://github.com/microsoft/windows-rs) 0.3.1 | MIT OR Apache-2.0 |
| [windows-result](https://github.com/microsoft/windows-rs) 0.4.1 | MIT OR Apache-2.0 |
| [windows-strings](https://github.com/microsoft/windows-rs) 0.5.1 | MIT OR Apache-2.0 |
| [windows-sys](https://github.com/microsoft/windows-rs) 0.61.2 | MIT OR Apache-2.0 |
| [windows-threading](https://github.com/microsoft/windows-rs) 0.2.1 | MIT OR Apache-2.0 |
| [winnow](https://github.com/winnow-rs/winnow) 1.0.5 | MIT |
| [zlib-rs](https://github.com/trifectatechfoundation/zlib-rs) 0.6.9 | Zlib |
| [zmij](https://github.com/dtolnay/zmij) 1.0.23 | MIT |
| [zstd](https://github.com/gyscos/zstd-rs) 0.13.6 | BSD-3-Clause |
| [zstd-safe](https://github.com/gyscos/zstd-rs) 7.4.2 | BSD-3-Clause |
| [zstd-sys](https://github.com/gyscos/zstd-rs) 2.2.0+zstd.1.6.0 | BSD-3-Clause AND BSD-2-Clause |

**In the Mac and Linux app: 8**

| Package | Licence |
| --- | --- |
| [errno](https://github.com/lambda-fairy/rust-errno) 0.3.15 | MIT OR Apache-2.0 |
| [libc](https://github.com/rust-lang/libc) 0.2.191 | MIT OR Apache-2.0 |
| [linux-raw-sys](https://github.com/sunfishcode/linux-raw-sys) 0.12.1 | Apache-2.0 WITH LLVM-exception OR Apache-2.0 OR MIT |
| [objc2](https://github.com/madsmtm/objc2) 0.6.5 | MIT |
| [objc2-encode](https://github.com/madsmtm/objc2) 4.1.0 | MIT |
| [objc2-foundation](https://github.com/madsmtm/objc2) 0.3.2 | MIT |
| [rustix](https://github.com/bytecodealliance/rustix) 1.1.6 | Apache-2.0 WITH LLVM-exception OR Apache-2.0 OR MIT |
| [signal-hook-registry](https://github.com/vorner/signal-hook) 1.4.9 | MIT OR Apache-2.0 |

**Only for building and testing: 23**

| Package | Licence |
| --- | --- |
| [autocfg](https://github.com/cuviper/autocfg) 1.5.2 | Apache-2.0 OR MIT |
| [bumpalo](https://github.com/fitzgen/bumpalo) 3.20.4 | MIT OR Apache-2.0 |
| [cc](https://github.com/rust-lang/cc-rs) 1.14.0 | MIT OR Apache-2.0 |
| [cmake](https://github.com/rust-lang/cmake-rs) 0.1.58 | MIT OR Apache-2.0 |
| [find-msvc-tools](https://github.com/rust-lang/cc-rs) 0.1.18 | MIT OR Apache-2.0 |
| [jobserver](https://github.com/rust-lang/jobserver-rs) 0.1.35 | MIT OR Apache-2.0 |
| [js-sys](https://github.com/wasm-bindgen/wasm-bindgen/tree/master/crates/js-sys) 0.3.107 | MIT OR Apache-2.0 |
| [pkg-config](https://github.com/rust-lang/pkg-config-rs) 0.3.34 | MIT OR Apache-2.0 |
| [r-efi](https://github.com/r-efi/r-efi) 5.3.0 | MIT OR Apache-2.0 OR LGPL-2.1-or-later |
| [r-efi](https://github.com/r-efi/r-efi) 7.2.0 | MIT OR Apache-2.0 OR LGPL-2.1-or-later |
| [rsqlite-vfs](https://github.com/Spxg/sqlite-wasm-rs) 0.2.0 | MIT |
| [rustversion](https://github.com/dtolnay/rustversion) 1.0.23 | MIT OR Apache-2.0 |
| [shlex](https://github.com/comex/rust-shlex) 2.0.1 | MIT OR Apache-2.0 |
| [sqlite-wasm-rs](https://github.com/Spxg/sqlite-wasm-rs) 0.6.3 | MIT |
| [vcpkg](https://github.com/mcgoo/vcpkg-rs) 0.2.15 | MIT/Apache-2.0 |
| [version_check](https://github.com/SergioBenitez/version_check) 0.9.5 | MIT/Apache-2.0 |
| [wasi](https://github.com/bytecodealliance/wasi) 0.11.1+wasi-snapshot-preview1 | Apache-2.0 WITH LLVM-exception OR Apache-2.0 OR MIT |
| [wasip2](https://github.com/bytecodealliance/wasi-rs) 1.0.4+wasi-0.2.12 | Apache-2.0 WITH LLVM-exception OR Apache-2.0 OR MIT |
| [wasm-bindgen](https://github.com/wasm-bindgen/wasm-bindgen) 0.2.130 | MIT OR Apache-2.0 |
| [wasm-bindgen-macro](https://github.com/wasm-bindgen/wasm-bindgen/tree/master/crates/macro) 0.2.130 | MIT OR Apache-2.0 |
| [wasm-bindgen-macro-support](https://github.com/wasm-bindgen/wasm-bindgen/tree/main/crates/macro-support) 0.2.130 | MIT OR Apache-2.0 |
| [wasm-bindgen-shared](https://github.com/wasm-bindgen/wasm-bindgen/tree/master/crates/shared) 0.2.130 | MIT OR Apache-2.0 |
| [wit-bindgen](https://github.com/bytecodealliance/wit-bindgen) 0.57.1 | Apache-2.0 WITH LLVM-exception OR Apache-2.0 OR MIT |

### Interface

**In the Windows app: 26**

| Package | Licence |
| --- | --- |
| [@codemirror/commands](https://www.npmjs.com/package/@codemirror/commands) 6.11.2 | MIT |
| [@codemirror/language](https://www.npmjs.com/package/@codemirror/language) 6.13.1 | MIT |
| [@codemirror/state](https://www.npmjs.com/package/@codemirror/state) 6.7.6 | MIT |
| [@codemirror/streamparser](https://www.npmjs.com/package/@codemirror/streamparser) 6.0.0 | MIT |
| [@codemirror/view](https://www.npmjs.com/package/@codemirror/view) 6.44.3 | MIT |
| [@fontsource-variable/geist](https://www.npmjs.com/package/@fontsource-variable/geist) 5.3.1 | OFL-1.1 |
| [@fontsource-variable/geist-mono](https://www.npmjs.com/package/@fontsource-variable/geist-mono) 5.3.1 | OFL-1.1 |
| [@lezer/common](https://www.npmjs.com/package/@lezer/common) 1.5.7 | MIT |
| [@lezer/highlight](https://www.npmjs.com/package/@lezer/highlight) 1.2.5 | MIT |
| [@lezer/lr](https://www.npmjs.com/package/@lezer/lr) 1.4.14 | MIT |
| [@marijn/find-cluster-break](https://www.npmjs.com/package/@marijn/find-cluster-break) 1.0.4 | MIT |
| [@xterm/addon-fit](https://www.npmjs.com/package/@xterm/addon-fit) 0.11.0 | MIT |
| [@xterm/addon-search](https://www.npmjs.com/package/@xterm/addon-search) 0.16.0 | MIT |
| [@xterm/addon-unicode11](https://www.npmjs.com/package/@xterm/addon-unicode11) 0.9.0 | MIT |
| [@xterm/addon-web-links](https://www.npmjs.com/package/@xterm/addon-web-links) 0.12.0 | MIT |
| [@xterm/addon-webgl](https://www.npmjs.com/package/@xterm/addon-webgl) 0.19.0 | MIT |
| [@xterm/xterm](https://www.npmjs.com/package/@xterm/xterm) 6.0.0 | MIT |
| [crelt](https://www.npmjs.com/package/crelt) 1.0.7 | MIT |
| [marked](https://www.npmjs.com/package/marked) 18.4.1 | MIT |
| [pdfjs-dist](https://www.npmjs.com/package/pdfjs-dist) 6.5.438 | Apache-2.0 |
| [react](https://www.npmjs.com/package/react) 19.3.1 | MIT |
| [react-dom](https://www.npmjs.com/package/react-dom) 19.3.1 | MIT |
| [scheduler](https://www.npmjs.com/package/scheduler) 0.28.0 | MIT |
| [style-mod](https://www.npmjs.com/package/style-mod) 4.1.5 | MIT |
| [temml](https://www.npmjs.com/package/temml) 0.14.1 | MIT |
| [w3c-keyname](https://www.npmjs.com/package/w3c-keyname) 2.2.8 | MIT |

**Only for building and testing: 80**

| Package | Licence |
| --- | --- |
| [@napi-rs/canvas](https://www.npmjs.com/package/@napi-rs/canvas) 1.2.1 | MIT |
| [@napi-rs/canvas-android-arm64](https://www.npmjs.com/package/@napi-rs/canvas-android-arm64) 1.2.1 | MIT |
| [@napi-rs/canvas-darwin-arm64](https://www.npmjs.com/package/@napi-rs/canvas-darwin-arm64) 1.2.1 | MIT |
| [@napi-rs/canvas-darwin-x64](https://www.npmjs.com/package/@napi-rs/canvas-darwin-x64) 1.2.1 | MIT |
| [@napi-rs/canvas-linux-arm-gnueabihf](https://www.npmjs.com/package/@napi-rs/canvas-linux-arm-gnueabihf) 1.2.1 | MIT |
| [@napi-rs/canvas-linux-arm64-gnu](https://www.npmjs.com/package/@napi-rs/canvas-linux-arm64-gnu) 1.2.1 | MIT |
| [@napi-rs/canvas-linux-arm64-musl](https://www.npmjs.com/package/@napi-rs/canvas-linux-arm64-musl) 1.2.1 | MIT |
| [@napi-rs/canvas-linux-riscv64-gnu](https://www.npmjs.com/package/@napi-rs/canvas-linux-riscv64-gnu) 1.2.1 | MIT |
| [@napi-rs/canvas-linux-x64-gnu](https://www.npmjs.com/package/@napi-rs/canvas-linux-x64-gnu) 1.2.1 | MIT |
| [@napi-rs/canvas-linux-x64-musl](https://www.npmjs.com/package/@napi-rs/canvas-linux-x64-musl) 1.2.1 | MIT |
| [@napi-rs/canvas-win32-arm64-msvc](https://www.npmjs.com/package/@napi-rs/canvas-win32-arm64-msvc) 1.2.1 | MIT |
| [@napi-rs/canvas-win32-x64-msvc](https://www.npmjs.com/package/@napi-rs/canvas-win32-x64-msvc) 1.2.1 | MIT |
| [@oxc-project/types](https://www.npmjs.com/package/@oxc-project/types) 0.161.0 | MIT |
| [@rolldown/binding-android-arm-eabi](https://www.npmjs.com/package/@rolldown/binding-android-arm-eabi) 1.4.0 | MIT |
| [@rolldown/binding-android-arm64](https://www.npmjs.com/package/@rolldown/binding-android-arm64) 1.4.0 | MIT |
| [@rolldown/binding-darwin-arm64](https://www.npmjs.com/package/@rolldown/binding-darwin-arm64) 1.4.0 | MIT |
| [@rolldown/binding-darwin-x64](https://www.npmjs.com/package/@rolldown/binding-darwin-x64) 1.4.0 | MIT |
| [@rolldown/binding-freebsd-x64](https://www.npmjs.com/package/@rolldown/binding-freebsd-x64) 1.4.0 | MIT |
| [@rolldown/binding-linux-arm-gnueabihf](https://www.npmjs.com/package/@rolldown/binding-linux-arm-gnueabihf) 1.4.0 | MIT |
| [@rolldown/binding-linux-arm64-gnu](https://www.npmjs.com/package/@rolldown/binding-linux-arm64-gnu) 1.4.0 | MIT |
| [@rolldown/binding-linux-arm64-musl](https://www.npmjs.com/package/@rolldown/binding-linux-arm64-musl) 1.4.0 | MIT |
| [@rolldown/binding-linux-ppc64-gnu](https://www.npmjs.com/package/@rolldown/binding-linux-ppc64-gnu) 1.4.0 | MIT |
| [@rolldown/binding-linux-s390x-gnu](https://www.npmjs.com/package/@rolldown/binding-linux-s390x-gnu) 1.4.0 | MIT |
| [@rolldown/binding-linux-x64-gnu](https://www.npmjs.com/package/@rolldown/binding-linux-x64-gnu) 1.4.0 | MIT |
| [@rolldown/binding-linux-x64-musl](https://www.npmjs.com/package/@rolldown/binding-linux-x64-musl) 1.4.0 | MIT |
| [@rolldown/binding-openharmony-arm64](https://www.npmjs.com/package/@rolldown/binding-openharmony-arm64) 1.4.0 | MIT |
| [@rolldown/binding-wasm32-wasi](https://www.npmjs.com/package/@rolldown/binding-wasm32-wasi) 1.4.0 | MIT |
| [@rolldown/binding-win32-arm64-msvc](https://www.npmjs.com/package/@rolldown/binding-win32-arm64-msvc) 1.4.0 | MIT |
| [@rolldown/binding-win32-x64-msvc](https://www.npmjs.com/package/@rolldown/binding-win32-x64-msvc) 1.4.0 | MIT |
| [@rolldown/pluginutils](https://www.npmjs.com/package/@rolldown/pluginutils) 1.1.2 | MIT |
| [@types/react](https://www.npmjs.com/package/@types/react) 19.3.4 | MIT |
| [@types/react-dom](https://www.npmjs.com/package/@types/react-dom) 19.3.0 | MIT |
| [@typescript/typescript-aix-ppc64](https://www.npmjs.com/package/@typescript/typescript-aix-ppc64) 7.0.2 | Apache-2.0 |
| [@typescript/typescript-darwin-arm64](https://www.npmjs.com/package/@typescript/typescript-darwin-arm64) 7.0.2 | Apache-2.0 |
| [@typescript/typescript-darwin-x64](https://www.npmjs.com/package/@typescript/typescript-darwin-x64) 7.0.2 | Apache-2.0 |
| [@typescript/typescript-freebsd-arm64](https://www.npmjs.com/package/@typescript/typescript-freebsd-arm64) 7.0.2 | Apache-2.0 |
| [@typescript/typescript-freebsd-x64](https://www.npmjs.com/package/@typescript/typescript-freebsd-x64) 7.0.2 | Apache-2.0 |
| [@typescript/typescript-linux-arm](https://www.npmjs.com/package/@typescript/typescript-linux-arm) 7.0.2 | Apache-2.0 |
| [@typescript/typescript-linux-arm64](https://www.npmjs.com/package/@typescript/typescript-linux-arm64) 7.0.2 | Apache-2.0 |
| [@typescript/typescript-linux-loong64](https://www.npmjs.com/package/@typescript/typescript-linux-loong64) 7.0.2 | Apache-2.0 |
| [@typescript/typescript-linux-mips64el](https://www.npmjs.com/package/@typescript/typescript-linux-mips64el) 7.0.2 | Apache-2.0 |
| [@typescript/typescript-linux-ppc64](https://www.npmjs.com/package/@typescript/typescript-linux-ppc64) 7.0.2 | Apache-2.0 |
| [@typescript/typescript-linux-riscv64](https://www.npmjs.com/package/@typescript/typescript-linux-riscv64) 7.0.2 | Apache-2.0 |
| [@typescript/typescript-linux-s390x](https://www.npmjs.com/package/@typescript/typescript-linux-s390x) 7.0.2 | Apache-2.0 |
| [@typescript/typescript-linux-x64](https://www.npmjs.com/package/@typescript/typescript-linux-x64) 7.0.2 | Apache-2.0 |
| [@typescript/typescript-netbsd-arm64](https://www.npmjs.com/package/@typescript/typescript-netbsd-arm64) 7.0.2 | Apache-2.0 |
| [@typescript/typescript-netbsd-x64](https://www.npmjs.com/package/@typescript/typescript-netbsd-x64) 7.0.2 | Apache-2.0 |
| [@typescript/typescript-openbsd-arm64](https://www.npmjs.com/package/@typescript/typescript-openbsd-arm64) 7.0.2 | Apache-2.0 |
| [@typescript/typescript-openbsd-x64](https://www.npmjs.com/package/@typescript/typescript-openbsd-x64) 7.0.2 | Apache-2.0 |
| [@typescript/typescript-sunos-x64](https://www.npmjs.com/package/@typescript/typescript-sunos-x64) 7.0.2 | Apache-2.0 |
| [@typescript/typescript-win32-arm64](https://www.npmjs.com/package/@typescript/typescript-win32-arm64) 7.0.2 | Apache-2.0 |
| [@typescript/typescript-win32-x64](https://www.npmjs.com/package/@typescript/typescript-win32-x64) 7.0.2 | Apache-2.0 |
| [@vitejs/plugin-react](https://www.npmjs.com/package/@vitejs/plugin-react) 6.3.1 | MIT |
| [axe-core](https://www.npmjs.com/package/axe-core) 4.14.1 | MPL-2.0 |
| [csstype](https://www.npmjs.com/package/csstype) 3.2.4 | MIT |
| [detect-libc](https://www.npmjs.com/package/detect-libc) 2.1.2 | Apache-2.0 |
| [fdir](https://www.npmjs.com/package/fdir) 6.5.0 | MIT |
| [fsevents](https://www.npmjs.com/package/fsevents) 2.3.3 | MIT |
| [lightningcss](https://www.npmjs.com/package/lightningcss) 1.33.0 | MPL-2.0 |
| [lightningcss-android-arm64](https://www.npmjs.com/package/lightningcss-android-arm64) 1.33.0 | MPL-2.0 |
| [lightningcss-darwin-arm64](https://www.npmjs.com/package/lightningcss-darwin-arm64) 1.33.0 | MPL-2.0 |
| [lightningcss-darwin-x64](https://www.npmjs.com/package/lightningcss-darwin-x64) 1.33.0 | MPL-2.0 |
| [lightningcss-freebsd-x64](https://www.npmjs.com/package/lightningcss-freebsd-x64) 1.33.0 | MPL-2.0 |
| [lightningcss-linux-arm-gnueabihf](https://www.npmjs.com/package/lightningcss-linux-arm-gnueabihf) 1.33.0 | MPL-2.0 |
| [lightningcss-linux-arm64-gnu](https://www.npmjs.com/package/lightningcss-linux-arm64-gnu) 1.33.0 | MPL-2.0 |
| [lightningcss-linux-arm64-musl](https://www.npmjs.com/package/lightningcss-linux-arm64-musl) 1.33.0 | MPL-2.0 |
| [lightningcss-linux-x64-gnu](https://www.npmjs.com/package/lightningcss-linux-x64-gnu) 1.33.0 | MPL-2.0 |
| [lightningcss-linux-x64-musl](https://www.npmjs.com/package/lightningcss-linux-x64-musl) 1.33.0 | MPL-2.0 |
| [lightningcss-win32-arm64-msvc](https://www.npmjs.com/package/lightningcss-win32-arm64-msvc) 1.33.0 | MPL-2.0 |
| [lightningcss-win32-x64-msvc](https://www.npmjs.com/package/lightningcss-win32-x64-msvc) 1.33.0 | MPL-2.0 |
| [nanoid](https://www.npmjs.com/package/nanoid) 3.3.20 | MIT |
| [napi-windows-process-start-time](https://www.npmjs.com/package/napi-windows-process-start-time) 0.1.0 | MIT |
| [picocolors](https://www.npmjs.com/package/picocolors) 1.1.1 | ISC |
| [picomatch](https://www.npmjs.com/package/picomatch) 4.0.7 | MIT |
| [postcss](https://www.npmjs.com/package/postcss) 8.5.35 | MIT |
| [rolldown](https://www.npmjs.com/package/rolldown) 1.4.0 | MIT |
| [source-map-js](https://www.npmjs.com/package/source-map-js) 1.3.0 | BSD-3-Clause |
| [tinyglobby](https://www.npmjs.com/package/tinyglobby) 0.2.17 | MIT |
| [typescript](https://www.npmjs.com/package/typescript) 7.0.2 | Apache-2.0 |
| [vite](https://www.npmjs.com/package/vite) 8.4.3 | MIT |

### Electron window

**In the app on all three systems: 1**

| Package | Licence |
| --- | --- |
| [electron](https://www.npmjs.com/package/electron) 45.8.2 | MIT |

**Only for building and testing: 70**

| Package | Licence |
| --- | --- |
| [@electron-internal/extract-zip](https://www.npmjs.com/package/@electron-internal/extract-zip) 1.0.11 | MIT |
| [@electron/asar](https://www.npmjs.com/package/@electron/asar) 4.3.4 | MIT |
| [@electron/fuses](https://www.npmjs.com/package/@electron/fuses) 2.1.3 | MIT |
| [@electron/get](https://www.npmjs.com/package/@electron/get) 5.1.1 | MIT |
| [@esbuild/aix-ppc64](https://www.npmjs.com/package/@esbuild/aix-ppc64) 0.28.2 | MIT |
| [@esbuild/android-arm](https://www.npmjs.com/package/@esbuild/android-arm) 0.28.2 | MIT |
| [@esbuild/android-arm64](https://www.npmjs.com/package/@esbuild/android-arm64) 0.28.2 | MIT |
| [@esbuild/android-x64](https://www.npmjs.com/package/@esbuild/android-x64) 0.28.2 | MIT |
| [@esbuild/darwin-arm64](https://www.npmjs.com/package/@esbuild/darwin-arm64) 0.28.2 | MIT |
| [@esbuild/darwin-x64](https://www.npmjs.com/package/@esbuild/darwin-x64) 0.28.2 | MIT |
| [@esbuild/freebsd-arm64](https://www.npmjs.com/package/@esbuild/freebsd-arm64) 0.28.2 | MIT |
| [@esbuild/freebsd-x64](https://www.npmjs.com/package/@esbuild/freebsd-x64) 0.28.2 | MIT |
| [@esbuild/linux-arm](https://www.npmjs.com/package/@esbuild/linux-arm) 0.28.2 | MIT |
| [@esbuild/linux-arm64](https://www.npmjs.com/package/@esbuild/linux-arm64) 0.28.2 | MIT |
| [@esbuild/linux-ia32](https://www.npmjs.com/package/@esbuild/linux-ia32) 0.28.2 | MIT |
| [@esbuild/linux-loong64](https://www.npmjs.com/package/@esbuild/linux-loong64) 0.28.2 | MIT |
| [@esbuild/linux-mips64el](https://www.npmjs.com/package/@esbuild/linux-mips64el) 0.28.2 | MIT |
| [@esbuild/linux-ppc64](https://www.npmjs.com/package/@esbuild/linux-ppc64) 0.28.2 | MIT |
| [@esbuild/linux-riscv64](https://www.npmjs.com/package/@esbuild/linux-riscv64) 0.28.2 | MIT |
| [@esbuild/linux-s390x](https://www.npmjs.com/package/@esbuild/linux-s390x) 0.28.2 | MIT |
| [@esbuild/linux-x64](https://www.npmjs.com/package/@esbuild/linux-x64) 0.28.2 | MIT |
| [@esbuild/netbsd-arm64](https://www.npmjs.com/package/@esbuild/netbsd-arm64) 0.28.2 | MIT |
| [@esbuild/netbsd-x64](https://www.npmjs.com/package/@esbuild/netbsd-x64) 0.28.2 | MIT |
| [@esbuild/openbsd-arm64](https://www.npmjs.com/package/@esbuild/openbsd-arm64) 0.28.2 | MIT |
| [@esbuild/openbsd-x64](https://www.npmjs.com/package/@esbuild/openbsd-x64) 0.28.2 | MIT |
| [@esbuild/openharmony-arm64](https://www.npmjs.com/package/@esbuild/openharmony-arm64) 0.28.2 | MIT |
| [@esbuild/sunos-x64](https://www.npmjs.com/package/@esbuild/sunos-x64) 0.28.2 | MIT |
| [@esbuild/win32-arm64](https://www.npmjs.com/package/@esbuild/win32-arm64) 0.28.2 | MIT |
| [@esbuild/win32-ia32](https://www.npmjs.com/package/@esbuild/win32-ia32) 0.28.2 | MIT |
| [@esbuild/win32-x64](https://www.npmjs.com/package/@esbuild/win32-x64) 0.28.2 | MIT |
| [@isaacs/nonrecursive-glob-match](https://www.npmjs.com/package/@isaacs/nonrecursive-glob-match) 1.1.14 | BlueOak-1.0.0 |
| [@types/node](https://www.npmjs.com/package/@types/node) 24.19.5 | MIT |
| [@typescript/typescript-aix-ppc64](https://www.npmjs.com/package/@typescript/typescript-aix-ppc64) 7.0.2 | Apache-2.0 |
| [@typescript/typescript-darwin-arm64](https://www.npmjs.com/package/@typescript/typescript-darwin-arm64) 7.0.2 | Apache-2.0 |
| [@typescript/typescript-darwin-x64](https://www.npmjs.com/package/@typescript/typescript-darwin-x64) 7.0.2 | Apache-2.0 |
| [@typescript/typescript-freebsd-arm64](https://www.npmjs.com/package/@typescript/typescript-freebsd-arm64) 7.0.2 | Apache-2.0 |
| [@typescript/typescript-freebsd-x64](https://www.npmjs.com/package/@typescript/typescript-freebsd-x64) 7.0.2 | Apache-2.0 |
| [@typescript/typescript-linux-arm](https://www.npmjs.com/package/@typescript/typescript-linux-arm) 7.0.2 | Apache-2.0 |
| [@typescript/typescript-linux-arm64](https://www.npmjs.com/package/@typescript/typescript-linux-arm64) 7.0.2 | Apache-2.0 |
| [@typescript/typescript-linux-loong64](https://www.npmjs.com/package/@typescript/typescript-linux-loong64) 7.0.2 | Apache-2.0 |
| [@typescript/typescript-linux-mips64el](https://www.npmjs.com/package/@typescript/typescript-linux-mips64el) 7.0.2 | Apache-2.0 |
| [@typescript/typescript-linux-ppc64](https://www.npmjs.com/package/@typescript/typescript-linux-ppc64) 7.0.2 | Apache-2.0 |
| [@typescript/typescript-linux-riscv64](https://www.npmjs.com/package/@typescript/typescript-linux-riscv64) 7.0.2 | Apache-2.0 |
| [@typescript/typescript-linux-s390x](https://www.npmjs.com/package/@typescript/typescript-linux-s390x) 7.0.2 | Apache-2.0 |
| [@typescript/typescript-linux-x64](https://www.npmjs.com/package/@typescript/typescript-linux-x64) 7.0.2 | Apache-2.0 |
| [@typescript/typescript-netbsd-arm64](https://www.npmjs.com/package/@typescript/typescript-netbsd-arm64) 7.0.2 | Apache-2.0 |
| [@typescript/typescript-netbsd-x64](https://www.npmjs.com/package/@typescript/typescript-netbsd-x64) 7.0.2 | Apache-2.0 |
| [@typescript/typescript-openbsd-arm64](https://www.npmjs.com/package/@typescript/typescript-openbsd-arm64) 7.0.2 | Apache-2.0 |
| [@typescript/typescript-openbsd-x64](https://www.npmjs.com/package/@typescript/typescript-openbsd-x64) 7.0.2 | Apache-2.0 |
| [@typescript/typescript-sunos-x64](https://www.npmjs.com/package/@typescript/typescript-sunos-x64) 7.0.2 | Apache-2.0 |
| [@typescript/typescript-win32-arm64](https://www.npmjs.com/package/@typescript/typescript-win32-arm64) 7.0.2 | Apache-2.0 |
| [@typescript/typescript-win32-x64](https://www.npmjs.com/package/@typescript/typescript-win32-x64) 7.0.2 | Apache-2.0 |
| [balanced-match](https://www.npmjs.com/package/balanced-match) 4.0.4 | MIT |
| [brace-expansion](https://www.npmjs.com/package/brace-expansion) 5.1.6 | MIT |
| [debug](https://www.npmjs.com/package/debug) 4.4.3 | MIT |
| [env-paths](https://www.npmjs.com/package/env-paths) 3.0.0 | MIT |
| [esbuild](https://www.npmjs.com/package/esbuild) 0.28.2 | MIT |
| [glob](https://www.npmjs.com/package/glob) 15.0.20 | BlueOak-1.0.0 |
| [graceful-fs](https://www.npmjs.com/package/graceful-fs) 4.2.12 | BlueOak-1.0.0 |
| [minimatch](https://www.npmjs.com/package/minimatch) 11.0.31 | BlueOak-1.0.0 |
| [ms](https://www.npmjs.com/package/ms) 2.1.3 | MIT |
| [path-scurry](https://www.npmjs.com/package/path-scurry) 4.1.8 | BlueOak-1.0.0 |
| [pe-library](https://www.npmjs.com/package/pe-library) 2.0.3 | MIT |
| [progress](https://www.npmjs.com/package/progress) 2.0.3 | MIT |
| [resedit](https://www.npmjs.com/package/resedit) 3.1.1 | MIT |
| [semver](https://www.npmjs.com/package/semver) 7.8.6 | ISC |
| [sumchecker](https://www.npmjs.com/package/sumchecker) 3.0.1 | Apache-2.0 |
| [typescript](https://www.npmjs.com/package/typescript) 7.0.2 | Apache-2.0 |
| [undici](https://www.npmjs.com/package/undici) 7.30.5 | MIT |
| [undici-types](https://www.npmjs.com/package/undici-types) 7.24.6 | MIT |
