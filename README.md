# agy-stars

A lightweight, zero-dependency **Opt-In GitHub Star Organizer** for **Google Antigravity** on Windows (**PowerShell 5.1 & PowerShell 7**).

Instead of auto-installing everything you star on GitHub, `agy-stars` scans all of your stars via GraphQL, detects which repos are AI skills or plugins, checks whether you already have them in Antigravity, sorts them into **4 managed GitHub Star Lists**, and opens a **native checkbox popup** so you can pick and install only what you want—immediately.

---

## How It Works

```mermaid
flowchart LR
  Star["Star any repo on GitHub"] --> Inbox["agy-stars inbox"]
  Inbox --> Scan["GraphQL scan (all stars + root tree)"]
  Scan --> Detect["Check Antigravity plugins & skills"]
  Detect --> Lists["Auto-group 4 GitHub Star Lists"]
  Lists --> Pick["Checkbox popup (Search + Multi-select)"]
  Pick --> Install["Install picked repos immediately"]
  Install --> Hygiene["Reset agy-bundle to core + keep skills.json"]
```

### Key Features
- **Strict Opt-In Inbox:** Newly starred repos always start as `pending` (`autoSync = false`). Nothing is downloaded until you explicitly approve it.
- **Skill & Plugin Detection:** Inspects each repo's root tree in the GraphQL scan (`plugin.json`, `.claude-plugin`, `.antigravity-plugin`, `SKILL.md`, `skills`, `hooks.json`, `mcp.json`, `mcp_config.json`).
- **Duplicate Check Against Antigravity:** Scans `%USERPROFILE%\.gemini\config\plugins\`, `%USERPROFILE%\.gemini\config\skills\`, and `agy plugin list` so already-installed plugins/skills are flagged before you click install.
- **Native Windows Checkbox Picker:** Single-click ticking, live search/filter box, **Select Visible**, **Clear Visible**, **Cancel**, and an optional **"Mark unchecked as Skipped"** checkbox (unchecked by default so remaining skills stay in your inbox for later).
- **Immediate Install + Bundle Hygiene:** Installs your selected repos right away, resets `agy-bundle` back to `core` (`agy-fast`, `context7`, `gdocs`, `gdrive`, `browse`, `impeccable`), disables `rea` MCP if active, and preserves `%USERPROFILE%\.gemini\config\skills.json` excludes (never globally excluding `reverse-engineer-anything`).
- **Real GitHub Star Lists:** Creates and maintains 4 managed lists on your GitHub Stars tab without touching any other custom lists you created manually.
- **Optional Scheduled Sync & Chat Summary:** Registers a daily Windows Scheduled Task (`Antigravity-Star-Sync`) and sends a headless summary to your dedicated Antigravity chat (prefixed with `agy-fast` routing guidance).

---

## Quick Start — Double-Click App (No Command Line Needed)

1. Clone and run `.\install.ps1` once (copies the app to `%USERPROFILE%\.gemini\config\agy-stars\`):
   ```powershell
   git clone https://github.com/cheems721/agy-stars.git
   cd agy-stars
   .\install.ps1
   ```
2. **Double-click `AgyStars.bat`** (inside `%USERPROFILE%\.gemini\config\agy-stars\AgyStars.bat` or this repo folder) — or run `agy-stars ui` anytime.
3. Your browser opens the local **AgyStars v2** dashboard (`http://127.0.0.1:47291`, zero external dependencies, light/dark adaptive, smart in-memory caching) with 3 focused tabs:
   - **Stars & Lists:** Read-only **Scan Stars** pulls your exact GitHub stars, real **GitHub Star Lists**, star counts (`★`), languages, and when you starred each repo — **without modifying your lists**. Click any list in the left sidebar (`All GitHub Stars`, `Unlisted`, `Installed in Antigravity`, `Updates Due`, or any real GitHub list), filter by **`All | AI Skills | Non-Skills`**, sort by **Recently starred**, **Oldest starred**, **Most stars (★)**, **Recently updated**, or **Name (A–Z)**, **Preview** `SKILL.md` / `README.md` inline, **Install / Update / Uninstall**, or click **Auto-Group…** (preview + apply) only when you want to auto-organize stars.
   - **Antigravity Plugins:** Search plugins, filter **Enabled only**, create/edit/delete **Custom Bundles**, enable/disable entire bundles in one click, or **Reset to Core**.
   - **Settings & Schedule:** Load & bind your dedicated Antigravity chat, set your guide repo path, toggle the daily background sync schedule, **Refresh Data**, and **Quit App**.

*(CLI mode is still included below for power users and scheduled tasks.)*

## Requirements

- **Windows** with **Node.js 20+** (for the `AgyStars.bat` desktop web app) and **PowerShell 5.1** or **PowerShell 7 (`pwsh`)**
- **[GitHub CLI (`gh`)](https://cli.github.com/)** signed in (`gh auth login`), or `$env:GITHUB_TOKEN`
- **Google Antigravity CLI (`agy`)**
- **One-time Star Lists permission** (for creating/sorting lists on github.com):
  ```powershell
  gh auth refresh -s user
  ```

---

## The 4 Managed GitHub Star Lists

| GitHub Star List | What Goes Here |
| :--- | :--- |
| **`Antigravity - Installed`** | Approved & already-installed Antigravity plugins/skills |
| **`Antigravity - Skills Inbox`** | Newly starred AI skills/plugins waiting for your pick |
| **`Antigravity - Reference`** | Reference apps, routers, and non-skill starred repos |
| **`Antigravity - Skipped`** | Starred repos you chose to skip (bookmark only) |

Any other custom Star Lists you create on github.com are left untouched.

---

## Command Reference

| Command | What It Does |
| :--- | :--- |
| `agy-stars ui` / `app` | Opens the interactive local **AgyStars** web dashboard (same as double-clicking `AgyStars.bat`) |
| `agy-stars inbox` | Scans all stars, syncs GitHub Star Lists, opens checkbox picker if skills are pending, and installs picks immediately |
| `agy-stars scan` | Scans all GitHub stars via GraphQL, checks local Antigravity installs, and syncs Star Lists |
| `agy-stars pick` | Opens the checkbox picker for pending skills/plugins and installs selected ones right away |
| `agy-stars pick -IncludeSkipped` | Opens the checkbox picker including previously skipped skills/plugins |
| `agy-stars reopen` | Moves all skipped skills/plugins back into your pending inbox and re-syncs Star Lists |
| `agy-stars lists` | Organizes all starred repos into the 4 managed GitHub Star Lists |
| `agy-stars approve <owner/repo>` | Approves a specific repo for `autoSync` |
| `agy-stars skip <owner/repo>` | Marks a specific repo as skipped (bookmark only) |
| `agy-stars sync` | Updates only `approved` (`autoSync = true`) repos with a newer `pushed_at`, resets to `core`, and notifies your linked chat |
| `agy-stars status` | Shows counts, `chatId`, `guidePath`, last scan/sync times, and scheduled task status |
| `agy-stars set-chat <id>` | Binds a dedicated Antigravity conversation ID for sync summaries |
| `agy-stars set-guide <path>` | Sets your local orchestration guide repo path |
| `agy-stars schedule -DailyAt "09:30"` | Registers the daily Windows Scheduled Task (`Antigravity-Star-Sync`) |
| `agy-stars unschedule` | Removes the scheduled task |
| `agy-stars help` | Prints quick CLI help |

### Useful Flags
- `-DryRun` — preview `scan`, `lists`, `sync`, or `inbox` without modifying anything.
- `-CliPicker` — use a numbered terminal menu instead of the checkbox popup.
- `-AllPending` — include non-skill pending repos in `pick` or `inbox`.
- `-IncludeSkipped` — show previously skipped skills/plugins inside `pick`.
- `-NoInstall` — approve in `pick` without installing immediately.
- `-Yes` — skip the install confirmation prompt inside `pick`.
- `-NoGitHubLists` — skip GraphQL Star List updates for faster local runs.
- `-Force` — force re-sync of all approved repos in `sync`.

---

## Optional: Bind a Dedicated Antigravity Chat & Daily Schedule

```powershell
# 1. Find your conversation ID
agy conversations list

# 2. Bind it to agy-stars
agy-stars set-chat <conversation-id>

# 3. Preview what sync would do and what prompt it would send
agy-stars sync -DryRun

# 4. Schedule a daily background scan + sync at 09:30
agy-stars schedule -DailyAt "09:30"
```

When `sync` updates at least one approved repo and `chatId` is set, it runs:

```powershell
agy --conversation <id> --model gemini-helium-medium --mode accept-edits -p "Use agy-fast (batch_search, apply_edits, run_checks) FIRST for all reads, edits, and checks. ..."
```

---

## Security & Privacy

- **Zero stored tokens:** Reads GitHub credentials at runtime from `$env:GITHUB_TOKEN` or `gh auth token` only. `star-sync-state.json` never stores tokens.
- **Input validation:** Every `owner/repo` is validated against `^[A-Za-z0-9._-]+/[A-Za-z0-9._-]+$` before constructing URLs or invoking external commands.
- **No `Invoke-Expression`:** External commands are invoked directly with array arguments.
- **Safe `skills.json` hygiene:** Preserves default excludes (`design-taste-frontend`, `remotion-best-practices`, `video-use`) and never globally excludes `reverse-engineer-anything`.

---

## Troubleshooting

- **`No pending skills/plugins to review` right after running `pick`:**
  Unchecked items were marked `skipped` (for example, if you ran an older terminal window before reloading, or ticked **"Mark unchecked as Skipped"**). Run:
  ```powershell
  agy-stars pick -IncludeSkipped
  # or move them all back to your inbox:
  agy-stars reopen
  ```
- **Terminal still uses an older version after updating:**
  Open a new terminal, or reload in the current one:
  ```powershell
  . "$env:USERPROFILE\.gemini\config\agy-stars.ps1"
  ```
- **GitHub Star Lists ask for permission:**
  Run `gh auth refresh -s user` once.

---

## Files

- `AgyStars.bat` — Double-click launcher that opens the local interactive dashboard in your browser.
- `app/` — Zero-dependency Node.js loopback server (`core.mjs`, `server.mjs`) and dashboard UI (`index.html`, `styles.css`, `client.js`).
- `agy-stars.ps1` — PowerShell CLI companion (installed to `%USERPROFILE%\.gemini\config\agy-stars.ps1`).
- `install.ps1` — Installs the app + CLI and idempotently wires PowerShell 5.1 & 7 profiles.
- Local state file (created automatically at runtime, gitignored): `%USERPROFILE%\.gemini\config\star-sync-state.json`.
