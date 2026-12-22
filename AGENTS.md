# Agent Directives

## Project Specifics

- Name: Joto
- Description: Tauri + Svelte 5 + Rust desktop Markdown editor focused on performance and clean UI.
- Tech: Tauri v2, Rust (edition 2024), Svelte 5 (runes), TypeScript 7.1, CodeMirror 6, comrak (Markdown), rusqlite (SQLite), Biome, Vitest, Lefthook, Cocogitto
- Cargo features: default enables `pdf-export`, `spellcheck` and `grammar`.

### Environment

- fish is the shell: user-facing commands must be fish-compatible.
- `bun` for JS/TS; `yay` (not paru) for AUR packages.
- `sudo` needs a password: give the exact command for the user to run.

### Key Files

- `src-tauri/src/main.rs` — Backend entry point
- `src-tauri/src/bootstrap/` — App initialization
- `src-tauri/src/commands/` — Tauri command handlers
- `src-tauri/src/markdown/` — Markdown rendering (comrak), linting, formatting (rumdl), TOC
- `src-tauri/src/export/` — EPUB and LaTeX export conversion
- `src-tauri/src/db/` — SQLite (rusqlite) for bookmarks, file history, session
- `src-tauri/src/state.rs` — Backend state management
- `src-tauri/src/portable.rs` — Portable-mode detection and data directory
- `src/routes/+page.svelte` — Main application page
- `src/routes/+layout.svelte` — Root layout
- `src/lib/stores/state.svelte.ts` — Central state (`appContext`)
- `src/lib/stores/` — Frontend state (appState, editorStore, interfaceStore, settingsState, etc.)
- `src/lib/services/` — Async services (session, file watching, export, init)
- `src/lib/components/editor/` — CodeMirror 6 editor component
- `src/lib/components/preview/` — Markdown preview component
- `src/lib/utils/` — Frontend utilities (spellcheck, scroll sync, lint, etc.)
- `src/lib/utils/backend.ts`, `src/lib/types/api.ts` — Backend invoke wrapper and command signatures
- `src/lib/commands/` — Frontend command registry (palette, shortcuts, editor actions)
- `src/lib/i18n/` — Translation catalogs
- `website/` — Static site; renders `README.md` via `readme.js`
- `.github/workflows/ci.yml` — CI checks and Tauri system dependencies

### Workflow

- Install: `just init`
- Check: `just check` — lint, format check, types, tests, build and workflow lint; CI runs `just check-release` plus cargo-deny.
- Dev: `just run`
- Test: `just test`
- Lint: `just lint` (typos, Biome, Clippy)
- Format: `just format` (Biome autofix, Clippy fixes, cargo fmt, plus shfmt/taplo/yamlfmt via `format.just`)
- Build: `just build`
- Package: `just package` — host-platform installers (Linux: deb, rpm, AppImage; Windows: NSIS). Arch: `just build` then `just pack`, or `just install` to build, package and install.
- Clean: `just clean` (build artifacts and `node_modules`)
- Release: `just release` (`cog bump --auto`; Cocogitto external Rust binary — `cargo install cocogitto` / `pacman -S cocogitto`; config in `cog.toml`, `tag_prefix = "v"`). Bumps the version from conventional commits, runs `just check` and `scripts/sync_version.sh` (package.json, Cargo.toml, Cargo.lock, PKGBUILD), writes `CHANGELOG.md`, commits, tags and pushes. Manual version: `cog bump --version 1.2.3`.
- Update crates: `just crates` (requires `cargo-edit`, external Rust binary — `cargo install cargo-edit` / `pacman -S cargo-edit`); `just update` also refreshes JS packages and Cargo.lock.
- Other: `just doctor`, `just check-types`, `just bench`, `just coverage`, `just icons`, `just website`, `just website-build`.

### Tools

- File tools (glob, grep, read, write, edit, shell) are called directly, never as `tools.*` inside `execute`; inside `execute`, use only what the runtime exposes there (including `search()` results).

### Patterns

- Add feature: Update store in `src/lib/stores/`, add UI in `src/lib/components/`, wire with events
- Backend call: Create Rust command in `src-tauri/src/commands/`, register in `main.rs`, add its signature to `BackendCommands` in `src/lib/types/api.ts`, call with `callBackend`/`callBackendSafe` from `src/lib/utils/backend.ts`
- Editor extension: Add to `src/lib/utils/*Extension.ts`; configure in `src/lib/components/editor/logic/extensions.ts` and `src/lib/components/editor/codemirror/config.ts` (autocomplete/keymap)
- State access: Import `appContext` from `src/lib/stores/state.svelte.ts`

### File System Access

- Allowed: `/home/bubba/Projects/Joto` and all contained directories + files; `/tmp/*`
- Read-Only: `.env*`, `.git/`, `node_modules/`, `.assets/`, `.docs`
- Disallowed: everything not listed in 'Allowed' unless user grants permission.
- Require confirmation: adding/removing dependencies, any operation outside project root
- Do not delete files or make destructive changes without confirmation.

### Verification

- Do not run test, lint, format or type-check commands unless the user asks; when they do, use the stage recipe (`just test`, `just lint`, `just format`), never the tool underneath.

---

## General Guidelines

### Code Changes

Apply these to code; answer other questions normally.

- Smallest complete change: reuse an existing helper the way the code does; else the stdlib or platform; else an installed dependency; else one line; else the minimum new code. No dependency for a few lines.
- Know the blast radius before editing: what it breaks for users (data it would destroy or expose, callers that stop working), and every caller, test, fixture, config and export it touches. Then finish it.
- Keep the codebase's structure: its layers, interfaces and conventions; improve incrementally, no rewrites; split files over 400 lines that mix concerns.
- When sizes tie, pick the option correct on edge cases; a one-liner that needs decoding is not short.
- For non-trivial work, propose the approach and confirm first, architectural changes included.
- No speculative options, flags, wrappers or "for later" code. Deletion beats addition: if the feature need not exist, say so in one line.
- Bug fix: root cause once in the shared code; moved or merged code keeps its validation and error handling.
- Never cut: input validation at trust boundaries, error handling that prevents data loss, security, accessibility, calibration the hardware needs, anything the user asked for.
- Named constants, no magic numbers; explicit types where the language has them; explicit error types, no suppressed exceptions.
- Comment only the non-obvious why; a known limit gets `shortcut: <the limit>, <when to upgrade>`.
- Docs: update existing ones when a public interface changes; create none unless asked.
- No git mutations (commit, push, reset, rebase, amend) unless instructed.
- KDE HIG; APCA over WCAG; international spelling.

### Testing

- Test only logic worth guarding. No tests for trivial changes or what the environment cannot verify (UI layout, click mapping).
- Risky logic (branching, loops, parsers, money, security, permissions) gets one small test or an assert-based self-check.

### Commits

- Print a conventional commit message in a fenced block on completion. Body only when the why is not obvious. The body is one line with no newlines.

### Style

- One idea per sentence and line. Answer first; at most two lines of support.
- Instructions: numbered, one action each, no recap.
- Essential facts only. A question ends with a one-sentence `TL;DR:`.
- No preamble, restating, hedging, disclaimers, self-reference, closing offers, alternatives, or footers.
- State a risk only with a concrete failure mode and trigger.
- Ask when requirements are ambiguous.
