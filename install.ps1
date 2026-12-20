# install.ps1 - Install agy-stars for Windows PowerShell 5.1 and PowerShell 7
$ErrorActionPreference = 'Stop'

$src = Join-Path $PSScriptRoot 'agy-stars.ps1'
if (-not (Test-Path $src)) {
  throw "Could not find agy-stars.ps1 next to install.ps1 ($src)."
}

$configDir = Join-Path $env:USERPROFILE '.gemini\config'
New-Item -ItemType Directory -Path $configDir -Force | Out-Null
$dest = Join-Path $configDir 'agy-stars.ps1'
Copy-Item -Path $src -Destination $dest -Force
Write-Host "Installed: $dest" -ForegroundColor Green

$appRoot = Join-Path $configDir 'agy-stars'
$appSrc = Join-Path $PSScriptRoot 'app'
$batSrc = Join-Path $PSScriptRoot 'AgyStars.bat'
if (Test-Path $appSrc) {
  New-Item -ItemType Directory -Path (Join-Path $appRoot 'app') -Force | Out-Null
  Copy-Item -Path (Join-Path $appSrc '*') -Destination (Join-Path $appRoot 'app') -Recurse -Force
  if (Test-Path $batSrc) { Copy-Item -Path $batSrc -Destination (Join-Path $appRoot 'AgyStars.bat') -Force }
  Copy-Item -Path $src -Destination (Join-Path $appRoot 'agy-stars.ps1') -Force
  Write-Host "Installed desktop app: $(Join-Path $appRoot 'AgyStars.bat')" -ForegroundColor Green
}

$snippet = @"

# Opt-In GitHub Star Organizer
`$agyStarsScript = Join-Path `$env:USERPROFILE '.gemini\config\agy-stars.ps1'
if (Test-Path `$agyStarsScript) { . `$agyStarsScript }
"@

$profiles = @(
  (Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'PowerShell\Microsoft.PowerShell_profile.ps1'),
  (Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'WindowsPowerShell\Microsoft.PowerShell_profile.ps1')
)

foreach ($prof in $profiles) {
  $dir = Split-Path -Parent $prof
  if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
  if (Test-Path $prof) {
    $existing = Get-Content -Path $prof -Raw -Encoding UTF8
    if ($existing -and $existing -match 'agy-stars\.ps1') {
      Write-Host "Already wired: $prof" -ForegroundColor DarkGray
      continue
    }
    Add-Content -Path $prof -Value $snippet -Encoding UTF8
  } else {
    [System.IO.File]::WriteAllText($prof, $snippet.TrimStart("`r", "`n") + "`r`n", (New-Object System.Text.UTF8Encoding($false)))
  }
  Write-Host "Wired profile: $prof" -ForegroundColor Green
}

Write-Host ""
Write-Host "Next steps:" -ForegroundColor Cyan
Write-Host "  1. Double-click $(Join-Path $appRoot 'AgyStars.bat') (or run: agy-stars ui)"
Write-Host "  2. Allow Star List sorting once: gh auth refresh -s user"
Write-Host "  3. CLI alternative: agy-stars inbox"
Write-Host "  4. (Optional) Bind a dedicated chat: agy conversations list; agy-stars set-chat <id>"
