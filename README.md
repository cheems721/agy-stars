# AgyStars

A local, zero-dependency desktop app and PowerShell CLI for browsing your GitHub Star Lists, previewing AI skill repos, and installing or toggling Google Antigravity plugins on Windows. Your GitHub lists stay untouched unless you explicitly change them.

## Requirements

- Windows with Node.js 20+ and PowerShell 5.1 or PowerShell 7 (`pwsh`)
- [GitHub CLI (`gh`)](https://cli.github.com/) signed in (`gh auth login`), or `$env:GITHUB_TOKEN`
- Google Antigravity CLI (`agy`) on `PATH`
- Optional (to create, edit, or auto-group GitHub Star Lists): run `gh auth refresh -s user` once

## Quick Start

1. Clone and run the installer (copies the app to `%USERPROFILE%\.gemini\config\agy-stars\` and wires your PowerShell profiles):

   ```powershell
   git clone https://github.com/cheems721/agy-stars.git
   cd agy-stars
   .\install.ps1
   ```

2. Double-click `AgyStars.bat` (or run `agy-stars ui`).
3. When the dashboard opens at `http://127.0.0.1:47291`, click **Scan GitHub stars**.

## What You Can Do

- **Browse stars and lists (read-only):** **Scan stars** loads your starred repos, existing GitHub Star Lists, star counts, primary language, and starred dates without modifying any list. Filter by `All`, `Skills`, or `Other`; sort by `Recently starred`, `Oldest starred`, `Most stars`, `Recently updated`, or `Name A–Z`; press `/` to search.
- **Preview before installing:** Click any repository name (or the preview icon) to read its `SKILL.md` or `README.md` inside the app.
- **Install, update, and uninstall:** Git-backed plugins update in place with `git pull --ff-only`; repositories over 100 MB use sparse-shallow clones to pull only the plugin manifest and source directory. Use **Update \<N\> due** to update all outdated repos, or uninstall without unstarring on GitHub.
- **Auto-group on demand:** Click **Auto-group** to preview and optionally move unlisted (or all) stars into the managed `Antigravity - *` lists.
- **Manage plugin bundles:** On the **Plugins** tab, search installed plugins, filter by `Enabled only`, create/edit/delete custom bundles (**New bundle**), choose your own Core set (**Edit Core**), and run **Reset to Core**. Empty built-in bundles are hidden automatically.

## CLI Reference

| Command | Description |
| :--- | :--- |
| `agy-stars ui` / `app` | Open the local web dashboard |
| `agy-stars scan [-DryRun]` | Fetch your GitHub stars and check what is installed in Antigravity |
| `agy-stars inbox` | Scan stars, open the checkbox picker for pending skills, and install picks |
| `agy-stars pick [-IncludeSkipped]` | Open the checkbox picker for pending skills |
| `agy-stars lists [-DryRun]` | Sync starred repos into the 4 managed `Antigravity - *` GitHub Star Lists |
| `agy-stars sync [-DryRun] [-Force]` | Update approved `autoSync` repos with newer commits and optionally notify a linked chat |
| `agy-stars status` | Show counts, `chatId`, `guidePath`, last scan/sync times, and schedule status |
| `agy-stars set-chat <id>` | Bind an Antigravity conversation ID for sync summaries |
| `agy-stars set-guide <path>` | Set an optional local docs repository path |
| `agy-stars schedule -DailyAt "09:30"` / `unschedule` | Manage the daily Windows Scheduled Task (`Antigravity-Star-Sync`) |

## How It Stays Safe

- **Loopback only:** The server binds to `127.0.0.1` and requires a per-session CSRF token on all `POST` endpoints.
- **No stored tokens:** GitHub credentials are read at runtime from `$env:GITHUB_TOKEN` or `gh auth token` and never saved to disk.
- **Safe execution and rendering:** Commands run with `spawn(..., { shell: false })` and array arguments; repo names match `^[A-Za-z0-9._-]+/[A-Za-z0-9._-]+$`; uninstall and sparse-checkout paths are checked against traversal; Markdown previews are HTML-escaped with `https://` links only.
- **Local state:** `%USERPROFILE%\.gemini\config\star-sync-state.json` stays local and is ignored by Git.

New installs start empty with your GitHub login detected from `gh` and **Auto-reset to Core** disabled by default.

## Troubleshooting

- **Star Lists ask for permission:** Run `gh auth refresh -s user` once, then click **Scan stars**.
- **Not signed in to GitHub:** Run `gh auth login` (or set `$env:GITHUB_TOKEN`).
- **UI looks outdated after pulling updates:** Click **Quit app** on the **Settings** tab, then reopen `AgyStars.bat`.
- **Terminal runs an older CLI version:** Open a new terminal or run `. "$env:USERPROFILE\.gemini\config\agy-stars.ps1"`.

## Project Layout

- `AgyStars.bat` — Double-click launcher for the web dashboard
- `app/` — Node.js loopback server (`core.mjs`, `server.mjs`) and UI (`index.html`, `styles.css`, `client.js`)
- `agy-stars.ps1` — PowerShell 5.1 / 7 CLI companion
- `install.ps1` — Copies the app + CLI and wires PowerShell profiles

Licensed under the [MIT License](LICENSE).

Built with Google Antigravity.
