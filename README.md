# Joto

![Joto logo](static/logo-48.png) A feature-rich Markdown editor, focused on performance, and a clean, minimal UI.

[![License](https://img.shields.io/badge/license-GPL--3.0-blue.svg)](LICENSE) [![GitHub Issues](https://img.shields.io/github/issues/dcog989/Joto.svg)](https://github.com/dcog989/Joto/issues) [![GitHub Stars](https://img.shields.io/github/stars/dcog989/Joto.svg)](https://github.com/dcog989/Joto/stargazers)

![screenshot 1](assets/screen-1.webp) ![screenshot 2](assets/screen-2.webp) ![screenshot 3](assets/screen-3.webp) ![screenshot 4](assets/screen-4.webp) ![screenshot 5](assets/screen-5.webp) ![screenshot 6](assets/screen-6.webp) ![screenshot 7](assets/screen-7.webp)

## Features

### Performance

- **Native core:** Rust, Tauri and SQLite.
- **Startup:** tuned for instant startup, minimal resource usage.
- **Cached math:** KaTeX output is cached, so unchanged expressions are not re-rendered.

### Editing

- **Markdown:** CommonMark or GitHub Flavored Markdown, raw or rendered mode.
- **Editor:** CodeMirror 6 with comprehensive editing features.
- **Find and replace:** across all open tabs, with match case, whole word and regex.
- **Lint and format:** ([rumdl](#usage)), a Rust-based linter/formatter.
- **Grammar:** optional Harper grammar checker, with [per-rule overrides](#usage).
- **Text tools:** sort lines, case transforms, move or duplicate a line, comment toggle, frontmatter insertion.
- **Emoji:** launch emoji picker with shortcut or inline `:smile`.

### Preview

- **Split view:** bi-directional synchronised scrolling.
- **Math:** KaTeX inline and display, rendered offline.
- **Diagrams:** Mermaid fences, rendered offline.
- **Outline:** heading list that jumps to the section.
- **Writer mode:** a distraction-free writing mode.
- **Minimap:** scroll overview of the document.

### Documents

- **Tabs:** multi-tab editing with pinning and drag reordering; switch by number, by MRU, or reopen the last closed.
- **File tree:** live directory tree with filesystem watcher.
- **Bookmarks:** tagged, stored in SQLite.
- **File history:** recently opened files.
- **Templates:** new files from a configurable Markdown template with `{{date}}` and `{{time}}` placeholders.
- **Hot exit:** unsaved buffers, scroll position and open tabs restore on relaunch.

### Export

- **Documents:** PDF, DOCX, EPUB, LaTeX.
- **MDZip:** export a document with its images to a portable `.mdz`, and import `.mdz` archives into a folder.
- **Images:** PNG, WebP, SVG.
- **Web:** standalone HTML.

### Customisation

- **Themes:** built-in and custom, light, dark, or follow the OS.
- **Command palette:** searchable commands with sorting.
- **Shortcuts:** fully customizable, with reference sheet.
- **Zoom:** in, out and reset.
- **Spellcheck:** over 50 downloadable dictionaries, including technical and scientific.
- **Toggles:** word wrap, minimap, whitespace and line-length guide.

### System Integration

- **Updates:** signed in-app updates for AppImage on Linux and Windows, checked from About.
- **Packages:** AppImage, `.deb`, `.rpm`, pacman, Windows NSIS.
- **Portable mode:** place a `.portable` file next to the executable or AppImage to store data beside it.
- **Windows integration:** optional Explorer context menu entry ("Open with Joto").

### Privacy

- **no cloud** all your documents remain local
- **no data collection** no usage data is ever collected, nothing is uploaded

---

## Install

Download [GitHub Latest Release](https://github.com/dcog989/Joto/releases/latest):

| Platform        | Format         | Install                                         |
| --------------- | -------------- | ----------------------------------------------- |
| Arch / CachyOS  | `.pkg.tar.zst` | `sudo pacman -U joto-*.pkg.tar.zst`             |
| Debian / Ubuntu | `.deb`         | `sudo apt install ./Joto_*.deb`                 |
| Fedora / RHEL   | `.rpm`         | `sudo dnf install ./Joto-*.rpm`                 |
| Linux           | AppImage       | `chmod +x Joto_*.AppImage && ./Joto_*.AppImage` |
| Windows         | NSIS `.exe`    | run the `.exe`                                  |

> [!NOTE]
> Copy the AppImage to a permanent directory; the first run adds Joto to the application menu, and makes it the default Markdown handler.

---

## Usage

### Lint & Format

The embedded [rumdl](https://github.com/rvben/rumdl/) lints and formats Markdown; rules can be configured with the built-in editor. Allows for custom config files (`.rumdl.toml` or `rumdl.toml`), discovered in the project / home / platform config directory (`~/.config/rumdl/` on Linux, `%APPDATA%/rumdl/` on Windows).

### Grammar

[Harper](https://writewithharper.com/) grammar checker rules can be edited in `settings.toml`:

```toml
[harperLinters]
OxfordComma = false      # disable a rule
LongSentences = true     # force a rule on
```

### Math

Math renders using standard [KaTeX](https://katex.org/) notation.

---

## Development

### Tech Stack

| Layer    | Stack                                                                                             |
| -------- | ------------------------------------------------------------------------------------------------- |
| Core     | [Rust](https://www.rust-lang.org/), [Tauri](https://v2.tauri.app/), [SQLite](https://sqlite.org/) |
| UI       | [Svelte](https://svelte.dev/), [TypeScript](https://www.typescriptlang.org/)                      |
| Editor   | [CodeMirror](https://codemirror.net/)                                                             |
| Build    | [Vite](https://vite.dev/), [bun](https://bun.com/)                                                |
| Quality  | [Vitest](https://vitest.dev/), [Biome](https://biomejs.dev/)                                      |
| Workflow | [Lefthook](https://github.com/evilmartians/lefthook), [Cocogitto](https://docs.cocogitto.io/)     |

### Build & Run

Prerequisites: Rust, bun, `just`, and the Tauri system dependencies listed in `.github/workflows/ci.yml`; `just doctor` reports missing recipe tools.

Install JS dependencies and fetch crates: `just init`

```sh
just                  # Verify the repo: lint, format check, types, tests, build and workflows
just bench            # Run the benchmark suite
just build            # Release binary, without installers
just check            # Full local check: lint, format, types, tests, build, workflow lint
just clean            # Remove build artifacts and node_modules
just coverage         # Test coverage report
just format           # Rewrite frontend, Rust, shell, TOML and YAML formatting
just install          # Build the Arch package and install it
just pack             # Package the existing release binary as an Arch package (run just build first)
just package          # Build host-platform installers (.deb, .rpm, .AppImage on Linux; NSIS on Windows)
just release          # Bump, commit, tag and push from conventional commits
just run              # Start the app with hot reload
just update           # Update packages and crates (requires cargo-edit)

just website          # Start website dev server (HMR) @ http://localhost:5173/
```

---

## License

[GNU General Public License v3.0](LICENSE).
