# Changelog

All notable changes to Neuron are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), derived from git tags and `project.md`.

## [Unreleased]

## [0.4.5] - 2026-12-30

### Added
- Groups: take an AI out of a group (click it above the message box, then "Remove from group"). Its messages and usage
  stay in the chat, its unfinished tasks go back to the others, and the next AI coordinates if it was the first one. From
  a phone or another PC, both devices need this version.
- Claude Code: fast mode, with `/fast` or the lightning button of the prompt bar, on the models that have it. Off by
  default: it costs twice the standard rate, taken from your usage credits even if your plan has quota left. Neuron
  checks the model and the account before turning it on, and tells whether the last answer was really served fast.
  Not in group chats.

## [0.4.4] - 2026-12-27

### Fixed
- Chats: the view stays on the answer being written. It could jump up when a long answer ended, or stop following while
  you typed a message of several lines, and show "New messages" although you had not scrolled.

## [0.4.3] - 2026-12-27

### Added
- Usage of several devices in one place: Settings > Devices > "Add its usage to this PC's", for each paired device.
  Home then counts its tokens and costs too, even while it is off, with the share of each device. Both devices need
  this version.

## [0.4.2] - 2026-12-27

### Fixed
- Groups: the quotas of every AI fit in the bar (the last one was cut off), and a reset more than a day away says which
  day.
- Groups: an AI woken for one turn shows that it works instead of the moon, and "Rest until the reset" is no longer
  offered to an AI that already does.
- Small windows: the names at the top of a group message no longer squeeze each other.
- Messages that arrive while the window is hidden or in the tray no longer stay invisible.
- Back on the window after a while, every chat is read again when you open it, not only the one on screen.
- Small windows: the model picker of the prompt bar becomes an icon instead of showing half a letter.
- Long chats: a missed message recovered on return no longer shifts what you were reading.
- Codex: the cost and tokens of a chat were counted several times (each turn added the whole conversation so far). Past
  turns are corrected too.
- Groups: an AI waiting for its quota no longer keeps another one from going on with its own task.
- Antigravity: the tokens of a `/btw` question count in the cost of the chat.
- Costs say that they are the equivalent at the API price, not billed with a subscription, and "≈" shows wherever a part is
  estimated (groups and dashboard included).
- Dashboard: imported Claude usage of a model whose price was still unknown is priced later; the comparison with the
  previous period no longer overlaps on a clock change; custom `CLAUDE_CONFIG_DIR` / `CODEX_HOME` folders are read.
- Codex: what an interrupted turn used is counted when Codex logged it.
- Groups: the arrow also shows who a message starts with when the name has no `@` ("Gemini, …").
- Phone: the Back button no longer fails when a menu or dialog is open over a chat; the bar of a group stays on one line.
- 24/7 mode: a reset that isn't today shows its date.
- `/btw`: Neuron's hidden summary line no longer shows in the answer.

## [0.4.1] - 2026-12-27

### Added
- `/btw <question>` in Antigravity chats: ask a side question while the agent works, without interrupting it or leaving a
  trace in its conversation. By @FoxCraft67.
- Set an AI of a group aside, until its quota resets or until you wake it: it no longer answers messages that aren't for
  it. Mention it with `@` for a single turn; it rests again afterwards.
- Continuous work also spares the quotas, like the 24/7 mode: an AI that reaches the limit (95% by default) rests until
  the reset and the others go on. They know that an `@` still wakes it for one turn. When everyone rests, the work waits
  for the first reset.
- The AIs of a group see everyone's quotas at each turn, and can check them again while they work. From 80%, an AI is
  told to finish its step, note where it stands and hand the big tasks to the one with the most quota left.

### Changed
- In a group, the arrow next to a name only shows who a message starts with (`@Name …`), not everyone it mentions.
- The text of an AI at work looks clearly different from its messages.

### Security
- Antigravity: refusing a request can no longer select an option that allows it, when the CLI offers no refusal.

### Fixed
- Groups: an AI that said everything along the way no longer leaves an empty message at the end of its turn.
- Back on the window after a while, the open chat is read again, so that no message written meanwhile is missing.
- Codex quotas are asked to your account, every few minutes and without using tokens: a change of plan (Free to Plus)
  or a reset shows up without waiting for Codex to work again.

## [0.4.0] - 2026-12-26

### Added
- Add AIs to a conversation under way, up to four. An ordinary chat becomes a group and keeps its conversation; the AI
  already there keeps its memory of it.
- 24/7 mode, for one AI or several, with a goal: they share the work and go on by themselves until you pause or stop
  them. An AI rests when its subscription reaches the limit you choose and comes back at the reset; the others take over
  its tasks. Failures are tried again, unanswered requests are refused after a while, and the work resumes when Neuron
  restarts. On Windows, the PC doesn't fall asleep meanwhile.
- A short name is enough to call an AI: `@Luna` for GPT-6-Luna.
- In a group, a line under your message tells who already got it and who will read it at the end of its turn.

### Fixed
- First launch: no more duplicate "not installed" notice, no group with AIs that aren't installed, and a new chat opens
  with an installed AI when the default one is missing.
- Settings: every section can be reached in a small window (Devices, Notifications and Updates were cut off).
- Small windows: all Extensions tabs stay visible, and a long project name no longer squeezes the chat title.
- Live threads filtered on a project without chats show its name.
- Groups: an AI's plan is shown above the question that asks to run it; `/plan` no longer flashes "Run the plan" before
  any plan exists; every AI of the bar stays visible when "Continue" appears.
- Phone, glass theme: messages no longer show through the title of the chat.
- A project of a computer with another version of Neuron no longer crashes the context view.
- Quick prompt: generic CLIs, which it can't use, are no longer offered; long project names leave room for the title and the time.
- Glass theme: labels of plain buttons stay readable on a light background; dialogs fit a small window.
- Touch screens: copy, edit and stop buttons, only shown on hover until now, are visible.
- Phone: tables no longer break words into columns of a few letters; theme previews can be seen; no empty frames.
- In a group, a message you send while Claude is working reaches it between two steps: it no longer waits for the end of a
  long turn.

### Security
- Updated dependencies with known flaws (JSON parsing, encryption).
- An AI that gets a message from the AI of another chat is told so, and asked not to
  delete, publish or send anything without your agreement: it took it for a message of yours.

## [0.3.1] - 2026-12-26

### Added
- Groups can work continuously until a time you choose: the AIs start a new round by themselves, and stop at that time,
  when you press Stop, or when there is nothing left to do.
- Antigravity's questions show up as cards you can answer, like Claude's.
- `/new` and `/plan` in the message box.

### Changed
- In a group, the AI in charge hands out every part first, then does its own at the same time as the others.
- Long chats open in small batches, without a jump; groups at work no longer slow the window down.
- The steps of Claude, Codex and Antigravity use the same labels and layout.
- Every view adapts to its own width and stays readable in a small window; better contrast in the glass theme.
- `/clear` and `/compact` show their result as a command, not as an AI answer.

### Fixed
- Messages sent while a chat is stopping are no longer lost, and Stop on a chat at rest no longer cuts the next answer.
- In a group: messages that arrive during a turn reach the AI, an AI that asked a colleague is woken up by the answer,
  and empty messages are gone.
- Codex kept working (and kept its chat locked) after a crash of Neuron: such turns are ended at the next start.
- Codex `/review` follows the permissions of the chat.
- Keyboard focus goes back where it was when a dialog or the search closes.
- Phone: the clock and battery were invisible when the phone uses a light theme; the AIs of a group no longer show up as
  separate chats; projects of a disconnected computer and forgetting a computer.

### Security
- Suspicious links, images and hidden characters in answers and approval requests are blocked or flagged.

## [0.3.0] - 2026-12-25

### Added
- Group chats: 2 to 4 AIs (Claude Code, Antigravity, Codex) in one conversation. They all get your message, answer each
  other, split the work with shared tasks and reserved files, and wait for you after a number of turns you choose.
  `@Name` addresses one of them.
- Group chats name each AI after its model (`Opus-5.6`, `GPT-6-Luna`) and highlight `@mentions`; `@opus`, `@claude` or
  `@claude-2` work too. A renamed participant (model changed) is announced to the others.
- Group chats show the quota of every subscription they use, above the message box and in the consumption details.
- Turn limit of a group: up to 50 turns, or no limit.
- Start a group chat on a paired computer, with its own AIs and subscriptions, from another computer or the phone.
- Put one AI of a group in charge of the others: it hands out the tasks, they carry them out, and it is called back to
  check the work and report to you.
- The status dot of a group chat shows how many AIs are at work.

### Changed
- The prompt bar always fits on one line; the settings of a new chat moved into the page.
- The project Context tab fits the window.

### Fixed
- A new approval request no longer takes the keyboard focus from one already waiting for your answer.

## [0.2.35] - 2026-12-22

### Added
- `/btw <question>` in Claude Code chats: ask a side question while the agent works, without interrupting it.
- Chats of a paired computer show that computer's subscription quotas (phone and desktop).
- The Threads live panel can be resized by dragging its edge.

### Changed
- Much lighter status animations while an agent works; paused when the window is hidden.
- Tidier chat spacing; the agent's logo follows the conversation more closely.

### Fixed
- `/usage` answers at once while Claude is working instead of waiting for the end of the turn.
- The chat no longer bounces when coming back from the Agents tab, and keeps its reading position.
- CLI probes no longer show up as sub-agents in the graph.
- Linux: large diffs no longer block the interface; `neuron service` works from shells without session variables.

## [0.2.34] - 2026-12-22

### Added
- **Composer image preview**: clicking any attached image thumbnail in the composer opens it full-size in the shared `ImageLightbox` viewer (with keyboard/arrow navigation across attached images).

### Performance
- **Long chat timeline optimization**: progressive 80-item turn-aligned windowing (auto-expanding upward on scroll without viewport jumps), collapsing historical `FileEditBlock` diffs before the latest turn (keeping the latest turn + 3 most recent edits open), CSS `content-visibility: auto` on settled timeline rows, and removing history mount animations and `filter: blur()` reveal layers.
- **60 FPS streaming & composer typing**: reduced `AgentCursor` `ResizeObserver` tracking from `O(N)` children to `O(1)` last child, kept block-level syntax-highlighted `Markdown` stable across stream completion (eliminating end-of-message freezes), coalesced `MessageDelta` chunks on both Rust IPC (20 ms / 4 KiB window) and frontend (`reduceTimelineBatch`), bounded `useActivity` streaming accumulation to a 2 KiB rolling tail, debounced `localStorage` draft writes (400 ms), scoped `--composer-h` to Windows Acrylic glass only, and avoided single-line textarea `height="auto"` reflows.
- **Memory & SQLite**: added 12-thread LRU cache eviction for inactive timelines and agent graphs in `useChat` / `useAgentGraph`, and configured SQLite `cache_size = -16000` (16 MiB), `mmap_size = 64 MiB`, and `wal_autocheckpoint = 1000`.

### Fixed
- **AI screenshots on mobile & paired devices**: allow remote clients to view displayable image files outside `cwd` (e.g. `%TEMP%`, Antigravity brain artifacts, Desktop, or chats without a project folder) when explicitly cited in the thread's persisted `assistant` messages, while keeping uncited paths and non-image files strictly refused; fixed Unix `file:///` path stripping and unencoded spaces in Markdown links; added automatic retry in `AgentImages` when a paired host reconnects; added `https://asset.localhost` to the mobile CSP.

## [0.2.33] - 2026-12-21

### Fixed
- **Claude Code dynamic model catalog**: discover available models, `[1m]` variants, effort levels, and active default model directly from the installed `claude` CLI via `stream-json` `initialize` (0 tokens, no session, no MCP servers) instead of a hardcoded list, so newly released models (e.g. Opus 5.6 / Sonnet 5.6 and future releases) appear automatically after updating Claude Code.
- Automatically invalidate and refresh the model catalog when any managed agent CLI changes version (including updates done outside Neuron), and generalize Claude 5.x context-window fallbacks, `[1m]` stripping, and `formatModelShort`.
- **Extensions store** (PR #36): preserve each CLI's native curated/popular catalog ranking for the default "Recommended" sort (interleaving agents round-robin when viewing All) instead of falling back to A-Z when `installCount` is absent, and restore Claude catalog-cache enrichment for `anthropic-plugin-directory` entries with source compatibility guards.
- **Mobile navigation** (PR #35): fix Android/mobile back navigation from the Agents tab so back returns to Conversation and then the main tabs cleanly.

## [0.2.32] - 2026-12-18

### Security
- Blocked remote `workspace_op` writes/edits targeting `.git/` (case-insensitive) and hardened `git` invocations in `workspace::exec_git` and `context::git` (`core.fsmonitor=false`, `core.hooksPath` disabled, `diff.external=`, `core.pager=cat`, `safe.bareRepository=explicit`, `--no-ext-diff`, `--no-textconv`, `GIT_CONFIG_NOSYSTEM=1`).
- Closed `Chat` → `Full` remote escalation vectors: checked `is_mutating_slash` on `create_thread` and `interchat` (`send`/`start`), rejected mutating slash commands from inter-chat callers, required `Full` for elevated permission modes (`auto`, `dontAsk`, `bypassPermissions`), and raised `save_project_context` to `Full`.
- Prevented `auto` mode from auto-approving `remote_run` in cross-device Claude Code and Antigravity sessions, and excluded `remote_run` and `neuron_chats_send` from `plan_auto_approve`.
- Added symlink/reparse-point checks and bounded UTF-8-safe reads for `.neuron/context.md`.
- Hardened desktop and mobile updaters: enforced `.https_only(true)`, validated GitHub release asset/page URLs, escaped single quotes in Linux terminal update scripts, randomized Windows update temp directories, published `SHA256SUMS` (and `.apk.sha256` for Android) in release workflows, verified SHA-256 checksums in `install.sh` and `update.rs` (plus optional `.apk.sha256` verification in `download_apk`), and added chunk timeouts + 200 MiB cap + `.part` cleanup on APK downloads.
- Hardened mobile attachment handling: rejected `file://` URIs in Android `MobileAttachmentsPlugin`, canonicalized `pasted-media` paths before deleting staging folders, parsed `open_link` URLs with `tauri::Url`, and capped `frontend_log` length.
- Hardened extensions, control channel, and workspace grants: stopped expanding project skill symlinks outside the project root, checked confinement before file-type errors, capped `read_skill_document` reads, moved `CLAUDE_JSON_LOCK` before reading `~/.claude.json` and preserved/applied `0o600` on Unix, rejected leading `-` in Claude MCP health checks, confined `plugins::skills_dir` to the plugin directory, stopped `control::probe()` from sending the admin token, added a 10 s read timeout on the control channel, enforced `allows_chats_send` on inter-chat control calls, capped `wait_multi` IDs before SQLite lookup, added a 30-day hard cap on sliding workspace grant TTLs, and cleared `allow_remote_shell` when disabling remote tools.
- Rejected Windows NTFS alternate data streams (`:`) in `workspace::resolve_confined`, checked `is_file()` + bounded per-line reads in `WorkspaceOp::Read`, and escaped single quotes in PowerShell `login_script` / `open_terminal`.
- Tightened GitHub Actions workflow permissions (`contents: read` by default, `write` only where needed), validated all 5 version-bearing files on Windows release tags, secured Android keystore temp file (`chmod 600` + `EXIT` trap), and hardened `linux-main.yml` quoting.

### Fixed
- Fixed standalone `neuron-mobile` / Android compilation (`--no-default-features`) by moving `RemoteCapabilities` from desktop-only `remote::workspace` to `remote::protocol`, and resolved Linux-only clippy warnings.
- Fixed manual chat composer resize freeze on Linux / WebKitGTK (#34): replaced `setPointerCapture` on the sticky handle with `window` pointer listeners, replaced the `:root[data-composer-resizing] *` universal selector with a lightweight portaled cursor overlay, cached `composerMaxHeight()` on drag start, and used a `translate3d` preview guide on Linux (committing textarea height once on `pointerup`).
- Initialized `i18n` inside `AppState::open` before resetting stale tool calls and exporting `~/.neuron/memory.md` (and fell back to `i18n::detect()` in MCP servers), preventing `memory.md` and interrupted tool messages from being written in French for English users.
- Localized `"Unknown error"` in the Claude parser, the `workspace` truncation marker, and `"Interrompu (Neuron fermé)"` in `reset_stale_active`.
- Stripped raw English category prefixes (`invalid input:`, `not found:`) from serialized IPC error messages (`AppError::plain_message`).
- Localized legacy migration-0002 French plan labels inside `QuotaEditor` and removed duplicate subtitle text in `QuotaRow`.
- Fixed mobile attachment cache pruning (now walks nested subdirectories recursively and removes empty directories).
- Fixed Antigravity remote mode auto-approving `ask_question` instead of prompting the user.
- Reaped finished `JoinHandle`s in `Node::spawn` and finished `JoinSet` tasks in both MCP stdio servers.
- Ignored IME composition `Enter` in `QuickLauncher`, fixed `AddDeviceDialog` scan gating/spinner-on-error/duplicate label, surfaced `NewProjectDialog` home-folder fetch errors, and switched default `<html lang>` to `en`.
- Added `AgentAccessNotice` to `StartChatCard` and placed `SetupAgentsCard` above `StartChatCard` when no managed agent is installed.
- Updated `install.sh` with `EXIT` trap temp cleanup, `--proto '=https' --tlsv1.2`, exit code 2 on trailing `--lang`, and piped `--help` output.
- Fixed stale `Settings › Generic CLIs` wording in the generic adapter error message and broken screenshot URL in `.github/release-notes.md`.

### Added
- Interactive demo GIF (`docs/demo.gif`) embedded at the top of `README.md`.
- MIT `LICENSE` (and aligned `package.json`, `Cargo.toml`, `tauri.conf.json`, `PKGBUILD*`, and `build-rpm.sh` metadata).
- PR/push CI workflow (`.github/workflows/ci.yml`), issue/PR templates, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `SECURITY.md`, `CHANGELOG.md`, `ROADMAP.md`, and `docs/adding-an-agent.md`.

## [0.2.31] - 2026-12-17
- Unified mobile chat UI (PR #33).
- Four-wave stabilization pass across Plan mode (`PlanFollowUp` persistence/guards), live Antigravity `invoke_subagent` tracking, pending approval rehydration, Codex stdin prompt passing and shutdown, session lifecycle `generation` guards, Windows `TokenUser` alignment, SQLite `busy_timeout`/WAL and `IMMEDIATE` transactions, React 19 `Date.now()` selector loop, scoped `ErrorBoundary`, `iroh` dial locks / RPC timeouts / parallel reconnect, and Android attachment cache pruning.
- Fixed Linux WebKitGTK composer resize freeze (#34).
- Added `npm test` (37 TypeScript tests) alongside 435 Rust workspace tests.

## [0.2.30] - 2026-12-15
- Added Antigravity official and partner catalogs to the Extensions plugin store.
- Fixed marketplace badge truncation on store cards and detail sheets.
- Fixed missing mobile/remote chat replies after sleep, reconnect, or `summary` event filtering.

## [0.2.29] - 2026-12-12
- Migrated Antigravity adapter to `agy acp --stdio` (PR #32; requires `agy` 1.5.30+): interactive permissions, live mode/model/effort changes, native system prompt, per-session MCP, and cross-device isolation.
- Added background, terminal-free CLI updates (`<cli> update`).
- Added 0-token Claude Code quota refresh via `/usage`.
- Fixed crash opening chats on older remote hosts missing `plugins` in extension snapshots.

## [0.2.28] - 2026-12-09
- Fixed Antigravity cumulative context-token overflow with `is_plausible_context_tokens` guard.

## [0.2.27] - 2026-12-09
- Instant Codex plugin disk scanning, non-blocking store search, and add-GitHub-source empty-state CTA.
- Moved context meter to an icon-only ring and compact context button inside the composer.

## [0.2.26] - 2026-12-08
- Added Plan mode + "Allow everything" (`plan_auto_approve`, migration `0018`) to auto-approve inspection tools while keeping direct edits, `ExitPlanMode`, and `AskUserQuestion` interactive.

## [0.2.25] - 2026-12-08
- Added dedicated Extensions view (plugins, skills, MCP) and plugin store with Rust-side search and pagination.
- Shown killed Claude background tasks as stopped instead of failed.
- Merged PRs #25, #27, #29, #31 (failed-start status, Codex web search, shell wrapper stripping, `#` in folder names and extensionless file links).

## [0.2.24] - 2026-12-06
- Merged PRs #18–#23: Antigravity context window from LiteLLM, dock attention cleanup, `agy` effort handling, sub-agent utility-call filtering, multiple task plans per chat, and Android `content://` attachments + keyboard image paste (`mobile-attachments` plugin).

## [0.2.23] - 2026-12-05
- Merged PR #17: MCP & skills inspector/manager with opt-in health checks.
- Added unified local slash-command router (`/skills`, `/plugin`, `/mcp`, `/doctor`, `/hooks`, `/features`, `/status`, `/cost`, `/help`).
- Improved `neuron status` legacy compatibility, `install.sh` systemd service stopping, and stale CLI session clearing.

## [0.2.22] - 2026-12-05
- *Liquid glass* theme polish (opaque sticky bars, custom scrollbar, composer opacity), nested `neuron` process filtering in `proc_watch`, and Live Dock header alignment.

## [0.2.21] - 2026-12-05
- Added themes support (desktop + mobile) and *Liquid glass* theme (Windows 11 Acrylic, transparent mode, custom wallpaper with SVG refraction).

## [0.2.19] - 2026-12-04
- Added Android in-app APK self-updater (`apk-installer` plugin) and sidebar device status alignment.

## [0.2.18] - 2026-12-04
- Security, performance, MCP, and UX audit waves 1–3 (migration `0017`, `allow_remote_shell` opt-in, pairing level picker, scoped MCP tokens & `control.token`, new MCP tools `neuron_workspace`/`remote_git`/batch `remote_read`, Settings consolidated from 9 to 6 sections, sub-agent model display).

## [0.2.17] - 2026-12-04
- Cross-device inter-chat (`device` parameter), automatic CLI update checks, and Linux package rename `neuron` → `neuron-desktop` (issue #15).

## [0.2.16] - 2026-12-03
- Chat header wrapping fix, compact running background task line, and improved sub-agent graph layout.
