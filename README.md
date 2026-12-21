# AgyStars

A fast, zero-dependency **GitHub Star & Antigravity Plugin Manager** for Windows (**Node.js 20+** desktop web app + **PowerShell 5.1 / 7** CLI companion).

Browse your real **GitHub Star Lists**, detect which starred repos are AI skills or plugins, preview `SKILL.md` / `README.md` inline, install/update/uninstall in one click, and toggle **Google Antigravity** plugin bundles—without modifying your GitHub lists unless you ask it to.

---

## Features

- **Read-Only Scan First:** `Scan Stars` fetches your exact GitHub stars, real **GitHub Star Lists**, star counts (`★`), primary language, and the date you starred each repo. Your GitHub lists are **never modified** automatically.
- **Fast GitHub-Lists-First UI:** Smart in-memory caching keeps switching lists, filtering, and toggling plugins nearly instant.
- **Sorting & Clean Skill Filter:** Sort by **Recently starred**, **Oldest starred**, **Most stars (★)**, **Recently updated**, or **Name (A–Z)**. Filter with **`All` | `AI Skills` | `Non-Skills`**, plus live search (`/`).
- **Inline `SKILL.md` / `README.md` Preview:** Click any repo name (or **Preview**) to read what a skill does before installing.
- **Install, Update & Uninstall:**
  - Updates git-backed plugins in place via `git pull --ff-only` (avoids Windows file-lock errors).
  - Uses fast **sparse-shallow clones** for giant monorepos (>100 MB), downloading only the plugin manifest and source directory.
  - One-click **Update All (X)** for outdated plugins and **Uninstall (`✕`)** that keeps the repo starred on GitHub.
- **Optional Auto-Group (with Preview):** Organize unlisted stars (or all stars) into managed `Antigravity - *` lists only when you explicitly click **Auto-Group…** and confirm the dry-run preview.
- **Antigravity Plugins & Custom Bundles:** Search installed plugins, filter **Enabled only**, create/edit/delete your own named bundles, configure your own **Core** plugins (**Edit Core**), and **Reset to Core** in one click. Empty built-in bundles are automatically hidden.
- **Zero Personal Hardcodes:** New users start clean with their own GitHub login auto-detected from `gh`, no pre-seeded repos, and auto-reset-to-Core turned **off** by default.

---

## Quick Start

1. Clone and run `.\install.ps1` once (copies the app to `%USERPROFILE%\.gemini\config\agy-stars\` and wires PowerShell profiles):
   ```powershell
   git clone https://github.com/cheems721/agy-stars.git
   cd agy-stars
   .\install.ps1
   ```
2. **Double-click `AgyStars.bat`** (inside `%USERPROFILE%\.gemini\config\agy-stars\AgyStars.bat` or the repo folder) — or run `agy-stars ui`.
3. Your browser opens the local dashboard at `http://127.0.0.1:47291` (light/dark adaptive). Click **Scan My GitHub Stars** to get started.

---

## Requirements

- **Windows** with **Node.js 20+** and **PowerShell 5.1** or **PowerShell 7 (`pwsh`)**
- **[GitHub CLI (`gh`)](https://cli.github.com/)** signed in (`gh auth login`), or `$env:GITHUB_TOKEN`
- **Google Antigravity CLI (`agy`)**
- **One-time Star Lists permission** (only needed if you want to create, edit, or auto-group GitHub Star Lists):
  ```powershell
  gh auth refresh -s user
  ```

---

## CLI Companion (`agy-stars`)

| Command | What It Does |
| :--- | :--- |
| `agy-stars ui` / `app` | Opens the local **AgyStars** web dashboard |
| `agy-stars scan [-DryRun]` | Fetches your GitHub stars and checks what is installed in Antigravity |
| `agy-stars inbox` | Scans stars, opens the checkbox picker for pending skills, and installs picks |
| `agy-stars pick [-IncludeSkipped]` | Opens the native Windows checkbox picker for pending skills |
| `agy-stars lists [-DryRun]` | Syncs starred repos into the 4 managed `Antigravity - *` GitHub Star Lists |
| `agy-stars sync [-DryRun] [-Force]` | Updates approved `autoSync` repos with newer commits and optionally notifies a linked chat |
| `agy-stars status` | Shows counts, `chatId`, `guidePath`, last scan/sync times, and schedule status |
| `agy-stars set-chat <id>` | Binds a dedicated Antigravity conversation ID for sync summaries |
| `agy-stars set-guide <path>` | Sets an optional local docs/guide repo path |
| `agy-stars schedule -DailyAt "09:30"` / `unschedule` | Manages the daily Windows Scheduled Task (`Antigravity-Star-Sync`) |

---

## Security & Privacy

- **Loopback-only server:** Binds strictly to `127.0.0.1` with per-session CSRF token validation on all `POST` endpoints.
- **Zero stored tokens:** Reads GitHub credentials at runtime from `$env:GITHUB_TOKEN` or `gh auth token` only. `star-sync-state.json` never stores tokens.
- **Safe process execution:** Uses `spawn(..., { shell: false })` with argument arrays and strict `owner/repo` validation (`^[A-Za-z0-9._-]+/[A-Za-z0-9._-]+$`).
- **Path-traversal & XSS protection:** Guards uninstall paths inside `SKILLS_DIR`, guards sparse-checkout `source` paths inside the temp dir, and HTML-escapes all Markdown preview content (allowing `https://` links only).
- **Local state stays local:** `%USERPROFILE%\.gemini\config\star-sync-state.json` is never committed (see `.gitignore`).

---

## Troubleshooting

- **GitHub Star Lists ask for permission:** Run `gh auth refresh -s user` once, then click **Scan Stars**.
- **Not signed in to GitHub:** Run `gh auth login` (or set `$env:GITHUB_TOKEN`).
- **Older dashboard still showing after an update:** Click **Quit App** in **Settings & Schedule** and relaunch `AgyStars.bat`.
- **Terminal uses an older CLI version:** Open a new terminal or reload with `. "$env:USERPROFILE\.gemini\config\agy-stars.ps1"`.

---

## Files

- `AgyStars.bat` — Double-click launcher for the local web dashboard.
- `app/` — Zero-dependency Node.js loopback server (`core.mjs`, `server.mjs`) and UI (`index.html`, `styles.css`, `client.js`).
- `agy-stars.ps1` — PowerShell 5.1 / 7 CLI companion.
- `install.ps1` — Installs the app + CLI and idempotently wires PowerShell profiles.
- `LICENSE` — MIT License.
