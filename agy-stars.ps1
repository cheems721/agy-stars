# agy-stars.ps1 - Local Opt-In GitHub Star Organizer for Antigravity (PS 5.1 + PS 7)
# Requires zero external modules. Never stores GitHub tokens on disk.

$script:AgyStarsConfigDir  = Join-Path $env:USERPROFILE '.gemini\config'
$script:AgyStarsStatePath  = Join-Path $script:AgyStarsConfigDir 'star-sync-state.json'
$script:AgyStarsSkillsJson = Join-Path $script:AgyStarsConfigDir 'skills.json'
$script:AgyStarsPs7Profile = Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'PowerShell\Microsoft.PowerShell_profile.ps1'
$script:AgyStarsTaskName   = 'Antigravity-Star-Sync'
$script:AgyStarsDefaultUser  = 'cheems721'
$script:AgyStarsDefaultGuide = Join-Path $env:USERPROFILE '.gemini\antigravity\scratch\antigravity-orchestration-guide'
$script:AgyStarsCorePlugins  = @('agy-fast', 'context7', 'gdocs', 'gdrive', 'browse', 'impeccable')
$script:AgyStarsKeepExcludes = @('design-taste-frontend', 'remotion-best-practices', 'video-use')
$script:AgyStarsRepoRegex    = '^[A-Za-z0-9._-]+/[A-Za-z0-9._-]+$'
$script:AgyStarsPromptPrefix = 'Use agy-fast (batch_search, apply_edits, run_checks) FIRST for all reads, edits, and checks.'
$script:AgyStarsManagedLists = [ordered]@{
  'Antigravity - Installed'    = 'Approved & installed Antigravity plugins/skills'
  'Antigravity - Skills Inbox' = 'Starred AI skills/plugins pending review in agy-stars'
  'Antigravity - Reference'    = 'Reference apps, routers, and non-skill starred repos'
  'Antigravity - Skipped'      = 'Skipped starred repos (bookmark only)'
}
$script:AgyStarsKnownPluginMap = @{
  'google/elephant-goldfish-model' = 'egm'
  'ink-q/agy-fast'                 = 'agy-fast'
  'hkuds/cli-anything'             = 'cli-anything'
  'upstash/context7'               = 'context7'
}
$script:AgyStarsKnownSkillMap = @{
  'morluto/rea'         = 'reverse-engineer-anything'
  'googleworkspace/cli' = 'gws-shared'
}

function ConvertTo-AgyIsoUtc {
  param($Value)
  if ($null -eq $Value) { return $null }
  if ($Value -is [DateTimeOffset]) { return $Value.UtcDateTime.ToString('yyyy-MM-ddTHH:mm:ssZ') }
  if ($Value -is [DateTime]) {
    if ($Value.Kind -eq [DateTimeKind]::Unspecified) {
      return [DateTime]::SpecifyKind($Value, [DateTimeKind]::Utc).ToString('yyyy-MM-ddTHH:mm:ssZ')
    }
    return $Value.ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ')
  }
  $s = ([string]$Value).Trim()
  if (-not $s) { return $null }
  $dto = [DateTimeOffset]::MinValue
  if ([DateTimeOffset]::TryParse($s, [System.Globalization.CultureInfo]::InvariantCulture, [System.Globalization.DateTimeStyles]::AssumeUniversal, [ref]$dto)) {
    return $dto.UtcDateTime.ToString('yyyy-MM-ddTHH:mm:ssZ')
  }
  return $null
}

function New-AgyStarsEntry {
  param(
    [string]$Decision, [bool]$AutoSync, [string]$InstallMethod,
    [string]$PluginId = $null, [string]$SkillName = $null, [string]$Bundle = 'standalone',
    [string[]]$DetectedKinds = @(), [string]$PushedAt = $null, [string]$LastSyncedPushedAt = $null,
    [bool]$Seeded = $false, [string]$Description = '', [string]$Repo = '',
    [string]$NodeId = $null, [string]$InstalledInAgy = '', [bool]$IsSkillOrPlugin = $false,
    [string]$CustomList = '', [bool]$StarredOnGitHub = $true
  )
  return [ordered]@{
    decision           = $Decision
    autoSync           = $AutoSync
    installMethod      = $InstallMethod
    pluginId           = $PluginId
    skillName          = $SkillName
    bundle             = $Bundle
    detectedKinds      = @($DetectedKinds)
    pushedAt           = $PushedAt
    lastSyncedPushedAt = $LastSyncedPushedAt
    seeded             = $Seeded
    description        = $Description
    htmlUrl            = if ($Repo) { "https://github.com/$Repo" } else { '' }
    nodeId             = $NodeId
    installedInAgy     = $InstalledInAgy
    isSkillOrPlugin    = $IsSkillOrPlugin
    customList         = $CustomList
    starredOnGitHub    = $StarredOnGitHub
  }
}

function New-AgyStarsDefaultState {
  $repos = [ordered]@{}
  $plugins = @(
    @('obra/superpowers','superpowers','superpowers'),
    @('mattpocock/skills','mattpocock-skills','mattpocock'),
    @('affaan-m/ECC','ecc','ecc'),
    @('addyosmani/agent-skills','agent-skills','review'),
    @('blader/humanizer','humanizer','growth'),
    @('coreyhaines31/marketingskills','marketing-skills','growth'),
    @('nextlevelbuilder/ui-ux-pro-max-skill','ui-ux-pro-max','ui-alt'),
    @('DietrichGebert/ponytail','ponytail','superpowers'),
    @('pbakaus/impeccable','impeccable','core'),
    @('Graphify-Labs/graphify','graphify','review'),
    @('nexu-io/open-design','open-design','ui-alt'),
    @('career-ops-hq/career-ops','career-ops','career'),
    @('heygen-com/hyperframes','hyperframes','media'),
    @('thedotmack/claude-mem','claude-mem','mem'),
    @('mvanhorn/last30days-skill','last30days-skill','growth'),
    @('Jakeschincariol/instagram-agent-skill','instagram-agent','growth'),
    @('heydamir/unslop','unslop','web-ui'),
    @('HKUDS/CLI-Anything','cli-anything','cli-gen')
  )
  foreach ($p in $plugins) {
    $repos[$p[0]] = New-AgyStarsEntry -Decision 'approved' -AutoSync $true -InstallMethod 'agy-plugin' -PluginId $p[1] -Bundle $p[2] -Seeded $true -Repo $p[0]
  }
  $specials = @(
    @('INK-Q/agy-fast','agy-fast','agy-fast',$null,'core'),
    @('tt-a1i/archify','skills-archify',$null,'archify','standalone'),
    @('Leonxlnx/taste-skill','skills-all',$null,'design-taste-frontend','standalone'),
    @('remotion-dev/remotion','skills-single',$null,'remotion-best-practices','standalone'),
    @('Panniantong/Agent-Reach','pip-agent-reach',$null,'agent-reach','standalone'),
    @('browser-use/video-use','raw-video-use',$null,'video-use','standalone')
  )
  foreach ($s in $specials) {
    $repos[$s[0]] = New-AgyStarsEntry -Decision 'approved' -AutoSync $true -InstallMethod $s[1] -PluginId $s[2] -SkillName $s[3] -Bundle $s[4] -Seeded $true -Repo $s[0]
  }
  $refs = @('THU-MAIC/OpenMAIC','magnitudedev/magnitude','HKUDS/Vibe-Trading','tashfeenahmed/freellmapi','cheaper-inference/OmniRoute')
  foreach ($r in $refs) {
    $repos[$r] = New-AgyStarsEntry -Decision 'reference' -AutoSync $false -InstallMethod 'reference' -Bundle 'reference' -Seeded $true -Repo $r
  }
  return [ordered]@{
    version     = 1
    githubUser  = $script:AgyStarsDefaultUser
    chatId      = ''
    guidePath   = $script:AgyStarsDefaultGuide
    lastScanUtc = $null
    lastSyncUtc = $null
    repos       = $repos
  }
}

function Write-AgyStarsUtf8 {
  param([string]$Path, [string]$Text)
  $dir = Split-Path -Parent $Path
  if ($dir -and -not (Test-Path $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
  [System.IO.File]::WriteAllText($Path, $Text, (New-Object System.Text.UTF8Encoding($false)))
}

function Read-AgyStarsState {
  if (-not (Test-Path $script:AgyStarsStatePath)) {
    $st = New-AgyStarsDefaultState
    Save-AgyStarsState $st
    return $st
  }
  $raw = Get-Content -Path $script:AgyStarsStatePath -Raw -Encoding UTF8 | ConvertFrom-Json
  $repos = [ordered]@{}
  if ($null -ne $raw.repos) {
    foreach ($prop in $raw.repos.PSObject.Properties) {
      $v = $prop.Value
      $kinds = @()
      if ($null -ne $v.detectedKinds) { $kinds = @($v.detectedKinds) }
      $repos[$prop.Name] = [ordered]@{
        decision           = [string]$v.decision
        autoSync           = [bool]$v.autoSync
        installMethod      = [string]$v.installMethod
        pluginId           = $v.pluginId
        skillName          = $v.skillName
        bundle             = [string]$v.bundle
        detectedKinds      = $kinds
        pushedAt           = (ConvertTo-AgyIsoUtc $v.pushedAt)
        lastSyncedPushedAt = (ConvertTo-AgyIsoUtc $v.lastSyncedPushedAt)
        seeded             = [bool]$v.seeded
        description        = [string]$v.description
        htmlUrl            = [string]$v.htmlUrl
        nodeId             = if ($v.PSObject.Properties['nodeId']) { $v.nodeId } else { $null }
        installedInAgy     = if ($v.PSObject.Properties['installedInAgy'] -and $v.installedInAgy) { [string]$v.installedInAgy } else { '' }
        isSkillOrPlugin    = if ($v.PSObject.Properties['isSkillOrPlugin']) { [bool]$v.isSkillOrPlugin } else { ($kinds.Count -gt 0 -or [string]$v.installMethod -ne 'reference') }
        customList         = if ($v.PSObject.Properties['customList'] -and $v.customList) { [string]$v.customList } else { '' }
        starredOnGitHub    = if ($v.PSObject.Properties['starredOnGitHub']) { [bool]$v.starredOnGitHub } else { ([bool]$v.nodeId -or -not [bool]$v.seeded) }
        starredAt          = if ($v.PSObject.Properties['starredAt']) { (ConvertTo-AgyIsoUtc $v.starredAt) } else { $null }
        stargazerCount     = if ($v.PSObject.Properties['stargazerCount']) { [int]$v.stargazerCount } else { 0 }
        language           = if ($v.PSObject.Properties['language'] -and $v.language) { [string]$v.language } else { '' }
        githubLists        = if ($v.PSObject.Properties['githubLists'] -and $null -ne $v.githubLists) { @($v.githubLists) } else { @() }
      }
    }
  }
  $customBundles = [ordered]@{}
  if ($raw.PSObject.Properties['customBundles'] -and $null -ne $raw.customBundles) {
    foreach ($bp in $raw.customBundles.PSObject.Properties) {
      $customBundles[$bp.Name] = @($bp.Value | ForEach-Object { [string]$_ })
    }
  }
  return [ordered]@{
    version       = if ($raw.version) { [int]$raw.version } else { 2 }
    githubUser    = if ($raw.githubUser) { [string]$raw.githubUser } else { $script:AgyStarsDefaultUser }
    chatId        = if ($raw.chatId) { [string]$raw.chatId } else { '' }
    guidePath     = if ($raw.guidePath) { [string]$raw.guidePath } else { $script:AgyStarsDefaultGuide }
    lastScanUtc   = $raw.lastScanUtc
    lastSyncUtc   = $raw.lastSyncUtc
    customBundles = $customBundles
    repos         = $repos
  }
}

function Save-AgyStarsState {
  param($State)
  Write-AgyStarsUtf8 -Path $script:AgyStarsStatePath -Text ($State | ConvertTo-Json -Depth 10)
}

function Find-AgyStarsKey {
  param($Repos, [string]$Name)
  foreach ($k in $Repos.Keys) {
    if ([string]::Equals($k, $Name, [System.StringComparison]::OrdinalIgnoreCase)) { return $k }
  }
  return $null
}

function Get-AgyStarsHeaders {
  $headers = @{ 'User-Agent' = 'agy-stars-ps'; 'Accept' = 'application/vnd.github+json' }
  $token = $env:GITHUB_TOKEN
  if (-not $token -and (Get-Command gh -ErrorAction SilentlyContinue)) {
    $t = (& gh auth token 2>$null)
    if ($LASTEXITCODE -eq 0 -and $t) { $token = ($t | Select-Object -First 1).Trim() }
  }
  if ($token) { $headers['Authorization'] = "Bearer $token" }
  return $headers
}

function Get-AgyStarsMarkersFromNames {
  param([string[]]$Names)
  $markers = @()
  foreach ($m in @('plugin.json','.claude-plugin','.antigravity-plugin','SKILL.md','skills','hooks.json','mcp.json','mcp_config.json')) {
    if ($Names -contains $m) { $markers += $m }
  }
  return $markers
}

function Get-AgyStarsRepoMarkers {
  param([string]$Repo, $Headers)
  try {
    $items = Invoke-RestMethod -Uri "https://api.github.com/repos/$Repo/contents" -Headers $Headers -TimeoutSec 15
    $names = @($items | ForEach-Object { [string]$_.name })
    return @(Get-AgyStarsMarkersFromNames -Names $names)
  } catch { return @() }
}

function Get-AgyStarsMethodFromMarkers {
  param([string[]]$Markers)
  foreach ($m in @('plugin.json','.claude-plugin','.antigravity-plugin','hooks.json','mcp.json','mcp_config.json')) {
    if ($Markers -contains $m) { return 'agy-plugin' }
  }
  foreach ($m in @('SKILL.md','skills')) {
    if ($Markers -contains $m) { return 'npx-skills' }
  }
  return 'reference'
}

function Ensure-AgyStarsSkillsJson {
  $exclude = New-Object System.Collections.Generic.List[string]
  $obj = $null
  if (Test-Path $script:AgyStarsSkillsJson) {
    try { $obj = Get-Content -Path $script:AgyStarsSkillsJson -Raw -Encoding UTF8 | ConvertFrom-Json } catch { $obj = $null }
  }
  if ($obj -and $null -ne $obj.exclude) {
    foreach ($e in @($obj.exclude)) {
      $s = [string]$e
      if ($s -and $s -ne 'reverse-engineer-anything' -and -not $exclude.Contains($s)) { $exclude.Add($s) }
    }
  }
  foreach ($req in $script:AgyStarsKeepExcludes) {
    if (-not $exclude.Contains($req)) { $exclude.Add($req) }
  }
  $out = [ordered]@{}
  if ($obj) {
    foreach ($p in $obj.PSObject.Properties) {
      if ($p.Name -ne 'exclude') { $out[$p.Name] = $p.Value }
    }
  }
  $out['exclude'] = @($exclude)
  Write-AgyStarsUtf8 -Path $script:AgyStarsSkillsJson -Text ($out | ConvertTo-Json -Depth 6)
}

function Reset-AgyStarsCore {
  if (-not (Get-Command agy-bundle -ErrorAction SilentlyContinue) -and (Test-Path $script:AgyStarsPs7Profile)) {
    try { . $script:AgyStarsPs7Profile } catch { }
  }
  if (Get-Command agy-bundle -ErrorAction SilentlyContinue) {
    agy-bundle reset
    return
  }
  $enabled = @(foreach ($line in (& agy plugin list)) {
    if ($line -match '^-\s+(\S+)\s+\(enabled') { $Matches[1] }
  })
  foreach ($p in $enabled) {
    if ($script:AgyStarsCorePlugins -notcontains $p) { & agy plugin disable $p | Out-Null }
  }
  foreach ($p in $script:AgyStarsCorePlugins) {
    if ($enabled -notcontains $p) { & agy plugin enable $p | Out-Null }
  }
  $reaActive = & agy mcp list 2>$null | Where-Object { $_ -match '(^|\s)rea(\s|:|$)' -and $_ -notmatch 'disabled' }
  if ($reaActive) { & agy mcp disable rea | Out-Null }
  Write-Host "Reset to core: $($script:AgyStarsCorePlugins -join ', ')" -ForegroundColor Green
}

function Invoke-AgyStarsInstall {
  param([string]$Repo, $Entry, $Headers)
  if ($Repo -notmatch $script:AgyStarsRepoRegex) { Write-Warning "Invalid repo name: $Repo"; return $false }
  $method = $Entry.installMethod
  if ($method -eq 'agy-plugin') {
    $out = (& agy plugin install "https://github.com/$Repo" 2>&1 | Out-String)
    $code = $LASTEXITCODE
    if ($code -ne 0 -and $out -match 'Access is denied') {
      Start-Sleep -Seconds 2
      $out = (& agy plugin install "https://github.com/$Repo" 2>&1 | Out-String)
      $code = $LASTEXITCODE
    }
    if ($code -ne 0) { Write-Warning "agy plugin install failed for ${Repo}: $out" }
    return ($code -eq 0)
  }
  if ($method -eq 'agy-fast') {
    $updater = Join-Path $script:AgyStarsConfigDir 'plugins\agy-fast\scripts\install.mjs'
    if (Test-Path $updater) { & node $updater update } else { & npx -y agy-fast install }
    return ($LASTEXITCODE -eq 0)
  }
  if ($method -eq 'skills-archify') {
    & npx -y skills@latest add https://archify.si --skill archify --skill archify-pr --agent antigravity --global --copy --yes
    return ($LASTEXITCODE -eq 0)
  }
  if ($method -eq 'skills-all' -or $method -eq 'npx-skills') {
    & npx -y skills@latest add "https://github.com/$Repo" --skill "*" --agent antigravity --global --copy --yes
    return ($LASTEXITCODE -eq 0)
  }
  if ($method -eq 'skills-single') {
    & npx -y skills@latest add "https://github.com/$Repo" --skill ([string]$Entry.skillName) --agent antigravity --global --copy --yes
    return ($LASTEXITCODE -eq 0)
  }
  if ($method -eq 'pip-agent-reach') {
    & python -m pip install --user --upgrade "https://github.com/Panniantong/Agent-Reach/archive/main.zip"
    if ($LASTEXITCODE -ne 0) { return $false }
    $dest = Join-Path $script:AgyStarsConfigDir 'skills\agent-reach\SKILL.md'
    New-Item -ItemType Directory -Path (Split-Path -Parent $dest) -Force | Out-Null
    Invoke-WebRequest -Uri "https://raw.githubusercontent.com/$Repo/HEAD/agent_reach/skill/SKILL_en.md" -OutFile $dest -TimeoutSec 20
    return $true
  }
  if ($method -eq 'raw-video-use') {
    $vuDir = Join-Path $script:AgyStarsConfigDir 'skills\video-use'
    New-Item -ItemType Directory -Path (Join-Path $vuDir 'helpers') -Force | Out-Null
    Invoke-WebRequest -Uri "https://raw.githubusercontent.com/$Repo/HEAD/SKILL.md" -OutFile (Join-Path $vuDir 'SKILL.md') -TimeoutSec 20
    $helpers = Invoke-RestMethod -Uri "https://api.github.com/repos/$Repo/contents/helpers" -Headers $Headers -TimeoutSec 20
    foreach ($h in $helpers) {
      if ($h.type -eq 'file' -and $h.download_url) {
        Invoke-WebRequest -Uri $h.download_url -OutFile (Join-Path $vuDir ("helpers\" + $h.name)) -TimeoutSec 20
      }
    }
    return $true
  }
  Write-Warning "Skipping unsupported installMethod '$method' for $Repo"
  return $false
}

function Normalize-AgyRepoUrl {
  param([string]$Url)
  if (-not $Url) { return '' }
  $u = $Url.Trim()
  if ($u -match 'github\.com[:/]([A-Za-z0-9._-]+/[A-Za-z0-9._-]+?)(\.git)?([/?#].*)?$') {
    return $Matches[1].ToLowerInvariant()
  }
  return ''
}

function Get-AgyInstalledIndex {
  $pluginIds = @{}
  $repoToPlugin = @{}
  $skillNames = @{}
  foreach ($k in $script:AgyStarsKnownPluginMap.Keys) {
    $repoToPlugin[$k.ToLowerInvariant()] = $script:AgyStarsKnownPluginMap[$k]
  }
  $pluginsDir = Join-Path $script:AgyStarsConfigDir 'plugins'
  if (Test-Path $pluginsDir) {
    foreach ($d in (Get-ChildItem -Path $pluginsDir -Directory -ErrorAction SilentlyContinue)) {
      $id = $d.Name
      $pluginIds[$id.ToLowerInvariant()] = $id
      $repoNorm = ''
      $pj = Join-Path $d.FullName 'plugin.json'
      if (Test-Path $pj) {
        try {
          $meta = Get-Content -Path $pj -Raw -Encoding UTF8 | ConvertFrom-Json
          $cand = ''
          if ($meta.repository -is [string]) { $cand = $meta.repository }
          elseif ($meta.repository -and $meta.repository.url) { $cand = [string]$meta.repository.url }
          elseif ($meta.homepage) { $cand = [string]$meta.homepage }
          $repoNorm = Normalize-AgyRepoUrl $cand
        } catch { }
      }
      if (-not $repoNorm) {
        $gc = Join-Path $d.FullName '.git\config'
        if (Test-Path $gc) {
          $m = Select-String -Path $gc -Pattern 'url\s*=\s*(.+)' -ErrorAction SilentlyContinue | Select-Object -First 1
          if ($m) { $repoNorm = Normalize-AgyRepoUrl $m.Matches[0].Groups[1].Value }
        }
      }
      if ($repoNorm -and -not $repoToPlugin.ContainsKey($repoNorm)) { $repoToPlugin[$repoNorm] = $id }
    }
  }
  if (Get-Command agy -ErrorAction SilentlyContinue) {
    foreach ($line in (& agy plugin list 2>$null)) {
      if ($line -match '^-\s+(\S+)\s+\(') {
        $plugId = $Matches[1]
        if (-not $pluginIds.ContainsKey($plugId.ToLowerInvariant())) { $pluginIds[$plugId.ToLowerInvariant()] = $plugId }
      }
    }
  }
  $skillsDir = Join-Path $script:AgyStarsConfigDir 'skills'
  if (Test-Path $skillsDir) {
    foreach ($d in (Get-ChildItem -Path $skillsDir -Directory -ErrorAction SilentlyContinue)) {
      $skillNames[$d.Name.ToLowerInvariant()] = $d.Name
    }
  }
  return @{ PluginIds = $pluginIds; RepoToPlugin = $repoToPlugin; SkillNames = $skillNames }
}

function Resolve-AgyInstalledStatus {
  param([string]$Repo, $Entry, $Index)
  if (-not $Index) { return '' }
  $norm = $Repo.ToLowerInvariant()
  if ($Index.RepoToPlugin.ContainsKey($norm)) { return "plugin:$($Index.RepoToPlugin[$norm])" }
  if ($script:AgyStarsKnownSkillMap.ContainsKey($norm)) { return "skill:$($script:AgyStarsKnownSkillMap[$norm])" }
  if ($Entry -and $Entry.pluginId) {
    $pk = ([string]$Entry.pluginId).ToLowerInvariant()
    if ($Index.PluginIds.ContainsKey($pk)) { return "plugin:$($Index.PluginIds[$pk])" }
  }
  if ($Entry -and $Entry.skillName) {
    $sk = ([string]$Entry.skillName).ToLowerInvariant()
    if ($Index.SkillNames.ContainsKey($sk)) { return "skill:$($Index.SkillNames[$sk])" }
  }
  $allowShort = ($Entry -and (($Entry.detectedKinds -and @($Entry.detectedKinds).Count -gt 0) -or $Entry.isSkillOrPlugin -or $Entry.decision -eq 'approved'))
  if ($allowShort) {
    $short = ($Repo -split '/')[-1].ToLowerInvariant()
    if ($Index.PluginIds.ContainsKey($short)) { return "plugin:$($Index.PluginIds[$short])" }
    if ($Index.SkillNames.ContainsKey($short)) { return "skill:$($Index.SkillNames[$short])" }
  }
  return ''
}

function Get-AgyTargetListName {
  param($Entry)
  if ($Entry.customList) { return [string]$Entry.customList }
  if ($Entry.decision -eq 'skipped') { return 'Antigravity - Skipped' }
  if ($Entry.decision -eq 'reference') { return 'Antigravity - Reference' }
  if ($Entry.decision -eq 'approved' -or $Entry.installedInAgy) { return 'Antigravity - Installed' }
  if ($Entry.decision -eq 'pending' -and ($Entry.isSkillOrPlugin -or @($Entry.detectedKinds).Count -gt 0)) {
    return 'Antigravity - Skills Inbox'
  }
  return 'Antigravity - Reference'
}

function Invoke-AgyGraphQL {
  param([string]$Query, [hashtable]$Variables = @{}, $Headers)
  if (-not $Headers.ContainsKey('Authorization')) {
    return @{ Ok = $false; ScopeError = $true; Error = 'Missing GitHub auth token' }
  }
  $payload = @{ query = $Query; variables = $Variables } | ConvertTo-Json -Depth 10 -Compress
  try {
    $resp = Invoke-RestMethod -Method Post -Uri 'https://api.github.com/graphql' -Headers $Headers -ContentType 'application/json' -Body $payload -TimeoutSec 25
  } catch {
    $msg = [string]$_.Exception.Message
    $isScope = ($msg -match '403|401|Forbidden|Unauthorized|insufficient|scope')
    return @{ Ok = $false; ScopeError = $isScope; Error = $msg }
  }
  if ($resp.errors -and @($resp.errors).Count -gt 0) {
    $msgs = @($resp.errors | ForEach-Object { [string]$_.message }) -join '; '
    $types = @($resp.errors | ForEach-Object { [string]$_.type }) -join ','
    $isScope = ($types -match 'INSUFFICIENT_SCOPES|FORBIDDEN' -or $msgs -match 'Resource not accessible|insufficient|scope|permission')
    return @{ Ok = $false; ScopeError = $isScope; Error = $msgs }
  }
  return @{ Ok = $true; ScopeError = $false; Data = $resp.data }
}

function Sync-AgyGitHubLists {
  param($State, $Headers, [switch]$DryRun)
  $qLists = 'query { viewer { lists(first: 50) { nodes { id name items(first: 100) { nodes { ... on Repository { id nameWithOwner } } } } } } }'
  $res = Invoke-AgyGraphQL -Query $qLists -Headers $Headers
  if (-not $res.Ok) {
    if ($res.ScopeError) {
      Write-Host "GitHub Star Lists need the 'user' permission once. Run: gh auth refresh -s user" -ForegroundColor Yellow
    } else {
      Write-Warning "GitHub Star Lists query failed: $($res.Error)"
    }
    return
  }
  $listIdByName = @{}
  $managedIds = @{}
  $repoLists = @{}
  foreach ($node in @($res.Data.viewer.lists.nodes)) {
    if ($node -and $node.name) {
      $lName = [string]$node.name
      $lid = [string]$node.id
      $listIdByName[$lName] = $lid
      $isManaged = $script:AgyStarsManagedLists.Contains($lName)
      if ($isManaged) { $managedIds[$lid] = $lName }
      if ($node.items -and $node.items.nodes) {
        foreach ($it in @($node.items.nodes)) {
          if ($it -and $it.nameWithOwner) {
            $rn = ([string]$it.nameWithOwner).ToLowerInvariant()
            if (-not $repoLists.ContainsKey($rn)) { $repoLists[$rn] = @() }
            $repoLists[$rn] += @{ Id = $lid; Name = $lName; IsManaged = $isManaged }
          }
        }
      }
    }
  }
  foreach ($mName in $script:AgyStarsManagedLists.Keys) {
    if (-not $listIdByName.ContainsKey($mName)) {
      if ($DryRun) {
        Write-Host "[DRY-RUN] Would create GitHub Star List: $mName" -ForegroundColor DarkGray
      } else {
        $mutCreate = 'mutation($name: String!, $desc: String!) { createUserList(input: { name: $name, description: $desc, isPrivate: false }) { list { id name } } }'
        $cr = Invoke-AgyGraphQL -Query $mutCreate -Variables @{ name = $mName; desc = [string]$script:AgyStarsManagedLists[$mName] } -Headers $Headers
        if (-not $cr.Ok) {
          if ($cr.ScopeError) {
            Write-Host "GitHub Star Lists need the 'user' permission once. Run: gh auth refresh -s user" -ForegroundColor Yellow
          } else {
            Write-Warning "Failed to create Star List '$mName': $($cr.Error)"
          }
          return
        }
        $nid = [string]$cr.Data.createUserList.list.id
        $listIdByName[$mName] = $nid
        $managedIds[$nid] = $mName
        Write-Host "Created GitHub Star List: $mName" -ForegroundColor Green
      }
    }
  }
  foreach ($rv in $State.repos.Values) {
    if ($rv.customList -and -not $listIdByName.ContainsKey([string]$rv.customList)) {
      $cName = [string]$rv.customList
      if ($DryRun) {
        Write-Host "[DRY-RUN] Would create custom GitHub Star List: $cName" -ForegroundColor DarkGray
      } else {
        $mutCreate = 'mutation($name: String!, $desc: String!) { createUserList(input: { name: $name, description: $desc, isPrivate: false }) { list { id name } } }'
        $cr = Invoke-AgyGraphQL -Query $mutCreate -Variables @{ name = $cName; desc = 'Custom list managed via agy-stars' } -Headers $Headers
        if ($cr.Ok) {
          $listIdByName[$cName] = [string]$cr.Data.createUserList.list.id
          Write-Host "Created custom GitHub Star List: $cName" -ForegroundColor Green
        }
      }
    }
  }
  $cursor = $null
  $moved = 0
  $pages = 0
  $qStars = 'query($after: String) { viewer { starredRepositories(first: 100, after: $after) { pageInfo { hasNextPage endCursor } nodes { id nameWithOwner } } } }'
  while ($pages -lt 20) {
    $vars = @{}
    if ($cursor) { $vars['after'] = $cursor }
    $sr = Invoke-AgyGraphQL -Query $qStars -Variables $vars -Headers $Headers
    if (-not $sr.Ok) { Write-Warning "Starred repositories GraphQL read failed: $($sr.Error)"; return }
    $conn = $sr.Data.viewer.starredRepositories
    foreach ($repoNode in @($conn.nodes)) {
      $full = [string]$repoNode.nameWithOwner
      $key = Find-AgyStarsKey -Repos $State.repos -Name $full
      if (-not $key) { continue }
      $entry = $State.repos[$key]
      $entry.nodeId = [string]$repoNode.id
      $targetName = Get-AgyTargetListName $entry
      $curManaged = @()
      $curAll = @()
      $keepIds = @()
      $rn = $full.ToLowerInvariant()
      if ($repoLists.ContainsKey($rn)) {
        foreach ($ln in $repoLists[$rn]) {
          $curAll += $ln.Name
          if ($ln.IsManaged) { $curManaged += $ln.Name } else { $keepIds += $ln.Id }
        }
      }
      if ($entry.customList) {
        if ($curAll -contains [string]$entry.customList) { continue }
      } elseif ($curManaged.Count -eq 1 -and $curManaged[0] -eq $targetName) {
        continue
      }
      if ($DryRun) {
        Write-Host "[DRY-RUN] Would place $key -> [$targetName]" -ForegroundColor DarkGray
        $moved++
      } else {
        $targetId = $listIdByName[$targetName]
        if (-not $targetId) { continue }
        $newIds = @($keepIds) + @($targetId)
        $mutUpd = 'mutation($itemId: ID!, $listIds: [ID!]!) { updateUserListsForItem(input: { itemId: $itemId, listIds: $listIds }) { item { __typename } } }'
        $ur = Invoke-AgyGraphQL -Query $mutUpd -Variables @{ itemId = [string]$repoNode.id; listIds = $newIds } -Headers $Headers
        if (-not $ur.Ok) {
          if ($ur.ScopeError) {
            Write-Host "GitHub Star Lists need the 'user' permission once. Run: gh auth refresh -s user" -ForegroundColor Yellow
            return
          }
          Write-Warning "Failed to update lists for ${key}: $($ur.Error)"
        } else {
          $moved++
        }
      }
    }
    if (-not $conn.pageInfo.hasNextPage) { break }
    $cursor = [string]$conn.pageInfo.endCursor
    $pages++
  }
  if ($DryRun) {
    Write-Host "[DRY-RUN] GitHub Star Lists: $moved repo(s) would be updated." -ForegroundColor Cyan
  } else {
    Write-Host "GitHub Star Lists synced: $moved repo(s) updated." -ForegroundColor Green
  }
}

function Show-AgyStarsCheckboxPicker {
  param([object[]]$Rows)
  Add-Type -AssemblyName System.Windows.Forms
  Add-Type -AssemblyName System.Drawing
  [System.Windows.Forms.Application]::EnableVisualStyles()

  $ui = @{
    IsPopulating = $false
    AllRows      = @($Rows)
    Checked      = (New-Object 'System.Collections.Generic.HashSet[string]' ([System.StringComparer]::OrdinalIgnoreCase))
  }

  $form = New-Object System.Windows.Forms.Form
  $form.Text = 'agy-stars - Check the skills you want to APPROVE & INSTALL'
  $form.Size = New-Object System.Drawing.Size(1050, 620)
  $form.MinimumSize = New-Object System.Drawing.Size(760, 420)
  $form.StartPosition = 'CenterScreen'
  $form.TopMost = $false

  $topPanel = New-Object System.Windows.Forms.Panel
  $topPanel.Dock = 'Top'
  $topPanel.Height = 42
  $topPanel.Padding = New-Object System.Windows.Forms.Padding(10, 9, 10, 6)

  $lblFilter = New-Object System.Windows.Forms.Label
  $lblFilter.Text = 'Filter:'
  $lblFilter.AutoSize = $true
  $lblFilter.Location = New-Object System.Drawing.Point(10, 12)

  $txtFilter = New-Object System.Windows.Forms.TextBox
  $txtFilter.Location = New-Object System.Drawing.Point(56, 9)
  $txtFilter.Width = 420
  $txtFilter.Anchor = 'Top, Left, Right'

  $lblCount = New-Object System.Windows.Forms.Label
  $lblCount.AutoSize = $false
  $lblCount.TextAlign = 'MiddleRight'
  $lblCount.Location = New-Object System.Drawing.Point(490, 9)
  $lblCount.Size = New-Object System.Drawing.Size(530, 22)
  $lblCount.Anchor = 'Top, Right'

  $topPanel.Controls.AddRange(@($lblFilter, $txtFilter, $lblCount))

  $lv = New-Object System.Windows.Forms.ListView
  $lv.Dock = 'Fill'
  $lv.View = 'Details'
  $lv.CheckBoxes = $true
  $lv.FullRowSelect = $true
  $lv.GridLines = $true
  $lv.HideSelection = $false
  [void]$lv.Columns.Add('Repo', 250)
  [void]$lv.Columns.Add('In Antigravity', 140)
  [void]$lv.Columns.Add('Method', 95)
  [void]$lv.Columns.Add('Detected', 140)
  [void]$lv.Columns.Add('Description', 380)

  $botPanel = New-Object System.Windows.Forms.Panel
  $botPanel.Dock = 'Bottom'
  $botPanel.Height = 48

  $btnSelectAll = New-Object System.Windows.Forms.Button
  $btnSelectAll.Text = 'Select Visible'
  $btnSelectAll.Location = New-Object System.Drawing.Point(10, 10)
  $btnSelectAll.Size = New-Object System.Drawing.Size(110, 28)

  $btnClearAll = New-Object System.Windows.Forms.Button
  $btnClearAll.Text = 'Clear Visible'
  $btnClearAll.Location = New-Object System.Drawing.Point(128, 10)
  $btnClearAll.Size = New-Object System.Drawing.Size(110, 28)

  $chkSkipUnchecked = New-Object System.Windows.Forms.CheckBox
  $chkSkipUnchecked.Text = 'Mark unchecked as Skipped'
  $chkSkipUnchecked.AutoSize = $true
  $chkSkipUnchecked.Checked = $false
  $chkSkipUnchecked.Location = New-Object System.Drawing.Point(254, 14)

  $btnOk = New-Object System.Windows.Forms.Button
  $btnOk.Text = 'Approve & Install'
  $btnOk.Location = New-Object System.Drawing.Point(880, 10)
  $btnOk.Size = New-Object System.Drawing.Size(140, 28)
  $btnOk.Anchor = 'Top, Right'
  $btnOk.DialogResult = [System.Windows.Forms.DialogResult]::OK

  $btnCancel = New-Object System.Windows.Forms.Button
  $btnCancel.Text = 'Cancel'
  $btnCancel.Location = New-Object System.Drawing.Point(782, 10)
  $btnCancel.Size = New-Object System.Drawing.Size(90, 28)
  $btnCancel.Anchor = 'Top, Right'
  $btnCancel.DialogResult = [System.Windows.Forms.DialogResult]::Cancel

  $botPanel.Controls.AddRange(@($btnSelectAll, $btnClearAll, $chkSkipUnchecked, $btnCancel, $btnOk))

  $updateCount = {
    $lblCount.Text = ("Checked: {0} | Visible: {1} / {2} total" -f $ui.Checked.Count, $lv.Items.Count, $ui.AllRows.Count)
  }

  $populate = {
    $ui.IsPopulating = $true
    $lv.BeginUpdate()
    $lv.Items.Clear()
    $q = $txtFilter.Text.Trim().ToLowerInvariant()
    foreach ($r in $ui.AllRows) {
      if ($q) {
        $hay = ("$($r.Repo) $($r.AlreadyInAntigravity) $($r.Method) $($r.Detected) $($r.Description)").ToLowerInvariant()
        if ($hay -notlike "*$q*") { continue }
      }
      $item = New-Object System.Windows.Forms.ListViewItem([string]$r.Repo)
      [void]$item.SubItems.Add([string]$r.AlreadyInAntigravity)
      [void]$item.SubItems.Add([string]$r.Method)
      [void]$item.SubItems.Add([string]$r.Detected)
      [void]$item.SubItems.Add([string]$r.Description)
      $item.Checked = $ui.Checked.Contains([string]$r.Repo)
      [void]$lv.Items.Add($item)
    }
    $lv.EndUpdate()
    $ui.IsPopulating = $false
    & $updateCount
  }

  $lv.Add_ItemChecked({
    param($s, $e)
    if ($ui.IsPopulating) { return }
    $repoName = [string]$e.Item.Text
    if ($e.Item.Checked) { [void]$ui.Checked.Add($repoName) } else { [void]$ui.Checked.Remove($repoName) }
    & $updateCount
  })

  $txtFilter.Add_TextChanged({ & $populate })

  $btnSelectAll.Add_Click({
    $ui.IsPopulating = $true
    foreach ($it in $lv.Items) {
      $it.Checked = $true
      [void]$ui.Checked.Add([string]$it.Text)
    }
    $ui.IsPopulating = $false
    & $updateCount
  })

  $btnClearAll.Add_Click({
    $ui.IsPopulating = $true
    foreach ($it in $lv.Items) {
      $it.Checked = $false
      [void]$ui.Checked.Remove([string]$it.Text)
    }
    $ui.IsPopulating = $false
    & $updateCount
  })

  $form.Controls.AddRange(@($lv, $topPanel, $botPanel))
  $form.AcceptButton = $btnOk
  $form.CancelButton = $btnCancel
  $form.Add_Shown({ $form.Activate(); $txtFilter.Focus() })

  & $populate
  $dr = $form.ShowDialog()
  $selected = @($ui.Checked)
  $skipUnchecked = [bool]$chkSkipUnchecked.Checked
  $form.Dispose()
  return @{
    Canceled      = ($dr -ne [System.Windows.Forms.DialogResult]::OK)
    Selected      = $selected
    SkipUnchecked = $skipUnchecked
  }
}

function Show-AgyStarsCounts {
  param($State)
  $approved = 0; $pendingSkills = 0; $pendingOther = 0; $skipped = 0; $ref = 0; $starred = 0; $localOnly = 0
  foreach ($v in $State.repos.Values) {
    if ($v.starredOnGitHub -ne $false) { $starred++ } else { $localOnly++ }
    switch ($v.decision) {
      'approved'  { $approved++ }
      'pending'   { if ($v.isSkillOrPlugin -or @($v.detectedKinds).Count -gt 0) { $pendingSkills++ } else { $pendingOther++ } }
      'skipped'   { $skipped++ }
      'reference' { $ref++ }
    }
  }
  $localPart = if ($localOnly -gt 0) { " | Local-only: $localOnly" } else { '' }
  Write-Host ("GitHub Stars: {0}{1} | Approved: {2} | Pending Skills: {3} | Pending Other: {4} | Skipped: {5} | Reference: {6}" -f $starred, $localPart, $approved, $pendingSkills, $pendingOther, $skipped, $ref) -ForegroundColor Cyan
}

function agy-stars {
  param(
    [Parameter(Position = 0)]
    [ValidateSet('ui','app','scan','pick','inbox','lists','reopen','approve','skip','sync','status','set-chat','set-guide','schedule','unschedule','help')]
    [string]$Action = 'status',
    [Parameter(Position = 1)]
    [string]$Target,
    [switch]$DryRun,
    [switch]$CliPicker,
    [switch]$Force,
    [switch]$NoInstall,
    [switch]$Yes,
    [switch]$NoGitHubLists,
    [switch]$AllPending,
    [switch]$IncludeSkipped,
    [string]$DailyAt = '09:30'
  )
  $state = Read-AgyStarsState
  $headers = Get-AgyStarsHeaders

  switch ($Action) {
    'help' {
      Write-Host "agy-stars commands:" -ForegroundColor Cyan
      Write-Host "  ui | app                 Launch the interactive web dashboard in your browser"
      Write-Host "  inbox [-CliPicker] [-Yes] Scan stars, group GitHub lists, pick & install right away"
      Write-Host "  scan [-DryRun]           Fetch cheems721 stars, check Antigravity, group GitHub lists"
      Write-Host "  pick [-CliPicker] [-Yes] [-IncludeSkipped] Pick pending skills, install immediately, update lists"
      Write-Host "  reopen [-NoGitHubLists]  Move skipped skills/plugins back to pending inbox"
      Write-Host "  lists [-DryRun]          Sync starred repos into GitHub Star Lists"
      Write-Host "  approve <owner/repo>     Approve a repo for autoSync"
      Write-Host "  skip <owner/repo>        Mark a repo skipped (bookmark-only)"
      Write-Host "  sync [-DryRun] [-Force]  Sync approved repos with new pushed_at, reset core, notify chat"
      Write-Host "  status                   Show counts, chatId, guidePath, and scheduled task status"
      Write-Host "  set-chat <id>            Bind dedicated Antigravity plugins conversation ID"
      Write-Host "  set-guide <path>         Set local orchestration guide repo path"
      Write-Host "  schedule [-DailyAt HH:mm] / unschedule"
    }
    'ui' {
      $srv = Join-Path $script:AgyStarsConfigDir 'agy-stars\app\server.mjs'
      if (-not (Test-Path $srv)) { Write-Error "AgyStars app not found at $srv. Re-run install.ps1."; return }
      Start-Process -FilePath 'node' -ArgumentList @("`"$srv`"", '--open') -WindowStyle Hidden
      Write-Host "Launched AgyStars dashboard." -ForegroundColor Green
    }
    'app' {
      agy-stars ui
    }
    'status' {
      Write-Host "User      : $($state.githubUser)"
      Write-Host "State     : $script:AgyStarsStatePath"
      Write-Host "Chat ID   : $(if ($state.chatId) { $state.chatId } else { '(not set - run: agy conversations list)' })"
      Write-Host "Guide     : $($state.guidePath)"
      Write-Host "Last scan : $(if ($state.lastScanUtc) { $state.lastScanUtc } else { '(never)' })"
      Write-Host "Last sync : $(if ($state.lastSyncUtc) { $state.lastSyncUtc } else { '(never)' })"
      $task = Get-ScheduledTask -TaskName $script:AgyStarsTaskName -ErrorAction SilentlyContinue
      Write-Host "Schedule  : $(if ($task) { $task.State } else { 'not scheduled' })"
      Show-AgyStarsCounts $state
    }
    'set-chat' {
      if (-not $Target) { Write-Error "Usage: agy-stars set-chat <conversation-id>"; return }
      $state.chatId = $Target.Trim()
      Save-AgyStarsState $state
      Write-Host "Bound dedicated chatId: $($state.chatId)" -ForegroundColor Green
    }
    'set-guide' {
      if (-not $Target) { Write-Error "Usage: agy-stars set-guide <path>"; return }
      $state.guidePath = $Target.Trim()
      Save-AgyStarsState $state
      Write-Host "Set guidePath: $($state.guidePath)" -ForegroundColor Green
    }
    'lists' {
      Sync-AgyGitHubLists -State $state -Headers $headers -DryRun:$DryRun
      if (-not $DryRun) { Save-AgyStarsState $state }
    }
    'reopen' {
      $reopened = 0
      foreach ($k in @($state.repos.Keys)) {
        $v = $state.repos[$k]
        $isSkill = ($v.isSkillOrPlugin -or @($v.detectedKinds).Count -gt 0)
        if ($v.decision -eq 'skipped' -and $isSkill) {
          $v.decision = 'pending'
          $v.autoSync = $false
          $reopened++
        }
      }
      Save-AgyStarsState $state
      Write-Host "Reopened $reopened skipped skill/plugin repo(s) back to pending inbox." -ForegroundColor Green
      Show-AgyStarsCounts $state
      if ($reopened -gt 0 -and -not $NoGitHubLists) {
        Sync-AgyGitHubLists -State $state -Headers $headers
        Save-AgyStarsState $state
      }
    }
    'inbox' {
      agy-stars scan -DryRun:$DryRun -NoGitHubLists:$NoGitHubLists
      if ($DryRun) { return }
      $refreshed = Read-AgyStarsState
      $hasPending = $false
      foreach ($v in $refreshed.repos.Values) {
        if ($v.decision -eq 'pending' -and ($AllPending -or $v.isSkillOrPlugin -or @($v.detectedKinds).Count -gt 0)) { $hasPending = $true; break }
      }
      if ($hasPending) {
        agy-stars pick -CliPicker:$CliPicker -Yes:$Yes -NoGitHubLists:$NoGitHubLists -AllPending:$AllPending
      } else {
        Write-Host "Inbox is clear - no pending skills/plugins to review." -ForegroundColor Green
      }
    }
    'scan' {
      $installedIdx = Get-AgyInstalledIndex
      $newPendingSkills = @()
      $seenKeys = New-Object 'System.Collections.Generic.HashSet[string]' ([System.StringComparer]::OrdinalIgnoreCase)
      $removed = 0
      $cursor = $null
      $page = 0
      $fetched = 0
      $qScan = 'query($after: String) { viewer { starredRepositories(first: 50, after: $after) { totalCount pageInfo { hasNextPage endCursor } nodes { id nameWithOwner description pushedAt url object(expression: "HEAD:") { ... on Tree { entries { name } } } } } } }'
      while ($page -lt 20) {
        $vars = @{}
        if ($cursor) { $vars['after'] = $cursor }
        $sr = Invoke-AgyGraphQL -Query $qScan -Variables $vars -Headers $headers
        if (-not $sr.Ok) {
          Write-Warning "GraphQL scan failed: $($sr.Error)"
          return
        }
        $conn = $sr.Data.viewer.starredRepositories
        $nodes = @($conn.nodes)
        if ($nodes.Count -eq 0) { break }
        $fetched += $nodes.Count
        foreach ($item in $nodes) {
          $full = [string]$item.nameWithOwner
          if (-not $full -or $full -notmatch $script:AgyStarsRepoRegex) { continue }
          [void]$seenKeys.Add($full)
          $desc = if ($item.description) { [string]$item.description } else { '' }
          $pushed = if ($item.pushedAt) { [string]$item.pushedAt } else { $null }
          $html = if ($item.url) { [string]$item.url } else { "https://github.com/$full" }
          $nodeId = if ($item.id) { [string]$item.id } else { $null }
          $entryNames = @()
          if ($item.object -and $item.object.entries) {
            $entryNames = @($item.object.entries | ForEach-Object { [string]$_.name })
          }
          $markers = @(Get-AgyStarsMarkersFromNames -Names $entryNames)
          $inferredMethod = Get-AgyStarsMethodFromMarkers -Markers $markers
          $existingKey = Find-AgyStarsKey -Repos $state.repos -Name $full
          if ($existingKey) {
            $e = $state.repos[$existingKey]
            $e.pushedAt = $pushed
            if ($desc) { $e.description = $desc }
            $e.htmlUrl = $html
            if ($nodeId) { $e.nodeId = $nodeId }
            if ($markers.Count -gt 0) { $e.detectedKinds = $markers }
            if ($e.seeded -and -not $e.lastSyncedPushedAt -and $pushed) {
              $e.lastSyncedPushedAt = $pushed
            }
            $e.installedInAgy = Resolve-AgyInstalledStatus -Repo $existingKey -Entry $e -Index $installedIdx
            if ($e.installedInAgy -or $e.installMethod -ne 'reference' -or @($e.detectedKinds).Count -gt 0) {
              $e.isSkillOrPlugin = $true
            }
            $e.starredOnGitHub = $true
          } else {
            $inAgy = Resolve-AgyInstalledStatus -Repo $full -Entry $null -Index $installedIdx
            $isSkill = ($markers.Count -gt 0 -or $inferredMethod -ne 'reference' -or [bool]$inAgy)
            $entry = New-AgyStarsEntry -Decision 'pending' -AutoSync $false -InstallMethod $inferredMethod -Bundle 'standalone' -DetectedKinds $markers -PushedAt $pushed -Seeded $false -Description $desc -Repo $full -NodeId $nodeId -InstalledInAgy $inAgy -IsSkillOrPlugin $isSkill
            $state.repos[$full] = $entry
            if ($isSkill) {
              $newPendingSkills += [PSCustomObject]@{
                Repo          = $full
                InAntigravity = if ($inAgy) { $inAgy } else { 'No' }
                Method        = $inferredMethod
                Detected      = ($markers -join ',')
                TargetList    = Get-AgyTargetListName $entry
              }
            }
          }
        }
        if (-not $conn.pageInfo.hasNextPage) { break }
        $cursor = [string]$conn.pageInfo.endCursor
        $page++
      }
      foreach ($rk in @($state.repos.Keys)) {
        $re = $state.repos[$rk]
        $re.installedInAgy = Resolve-AgyInstalledStatus -Repo $rk -Entry $re -Index $installedIdx
        if (-not $seenKeys.Contains($rk)) {
          if ($re.installedInAgy -or $re.decision -eq 'approved') {
            $re.starredOnGitHub = $false
            $re.nodeId = $null
          } else {
            $state.repos.Remove($rk)
            $removed++
          }
        }
      }
      if (-not $NoGitHubLists) {
        Sync-AgyGitHubLists -State $state -Headers $headers -DryRun:$DryRun
      }
      if (-not $DryRun) {
        $state.lastScanUtc = [DateTime]::UtcNow.ToString('o')
        Save-AgyStarsState $state
      }
      $rmNote = if ($removed -gt 0) { " ($removed unstarred removed)" } else { '' }
      Write-Host "Scanned $fetched starred repo(s) for $($state.githubUser)$rmNote." -ForegroundColor Green
      Show-AgyStarsCounts $state
      if ($newPendingSkills.Count -gt 0) {
        Write-Host "Newly discovered skills/plugins in pending inbox (autoSync=false):" -ForegroundColor Yellow
        $newPendingSkills | Format-Table -AutoSize
      }
    }
    'pick' {
      $installedIdx = Get-AgyInstalledIndex
      $rows = @(foreach ($k in $state.repos.Keys) {
        $v = $state.repos[$k]
        $v.installedInAgy = Resolve-AgyInstalledStatus -Repo $k -Entry $v -Index $installedIdx
        $isSkill = ($v.isSkillOrPlugin -or @($v.detectedKinds).Count -gt 0)
        $include = ($v.decision -eq 'pending' -or ($IncludeSkipped -and $v.decision -eq 'skipped'))
        if ($include -and ($AllPending -or $isSkill)) {
          [PSCustomObject]@{
            Repo                 = $k
            IsSkill              = if ($isSkill) { 'Yes' } else { 'No' }
            AlreadyInAntigravity = if ($v.installedInAgy) { $v.installedInAgy } else { 'No' }
            Method               = $v.installMethod
            Detected             = ($v.detectedKinds -join ',')
            Description          = $v.description
          }
        }
      })
      if ($rows.Count -eq 0) { Write-Host "No pending skills/plugins to review (use -AllPending to see all stars)." -ForegroundColor Green; return }
      $selectedNames = @()
      $skipUnchecked = $true
      if ($CliPicker) {
        for ($i = 0; $i -lt $rows.Count; $i++) {
          $r = $rows[$i]
          Write-Host ("[{0}] {1} | skill={2} | inAgy={3} | {4} - {5}" -f ($i + 1), $r.Repo, $r.IsSkill, $r.AlreadyInAntigravity, $r.Method, $r.Description)
        }
        $ans = Read-Host "Enter comma-separated numbers to APPROVE & INSTALL (blank = skip all, q = cancel)"
        if ($ans -and $ans.Trim().ToLower() -eq 'q') { Write-Host "Canceled - no changes made."; return }
        if ($ans) {
          foreach ($tok in ($ans -split ',')) {
            $idx = 0
            if ([int]::TryParse($tok.Trim(), [ref]$idx) -and $idx -ge 1 -and $idx -le $rows.Count) {
              $selectedNames += $rows[$idx - 1].Repo
            }
          }
        }
      } else {
        try {
          $res = Show-AgyStarsCheckboxPicker -Rows $rows
          if ($res.Canceled) { Write-Host "Canceled - no changes made." -ForegroundColor Yellow; return }
          $selectedNames = @($res.Selected)
          $skipUnchecked = [bool]$res.SkipUnchecked
        } catch {
          Write-Warning "Checkbox dialog unavailable ($($_.Exception.Message)); falling back to numbered CLI picker."
          agy-stars pick -CliPicker -NoInstall:$NoInstall -Yes:$Yes -NoGitHubLists:$NoGitHubLists -AllPending:$AllPending -IncludeSkipped:$IncludeSkipped
          return
        }
      }
      $toInstall = @()
      $skippedNow = 0
      $leftPending = 0
      foreach ($r in $rows) {
        $e = $state.repos[$r.Repo]
        if ($selectedNames -contains $r.Repo) {
          $e.decision = 'approved'; $e.autoSync = $true; $e.lastSyncedPushedAt = $null
          if ($e.installMethod -eq 'reference') { $e.installMethod = 'agy-plugin' }
          if ($e.installedInAgy) {
            Write-Host "Already installed in Antigravity ($($e.installedInAgy)) - marked approved for future updates: $($r.Repo)" -ForegroundColor Cyan
          } else {
            $toInstall += $r.Repo
          }
        } elseif ($skipUnchecked) {
          $e.decision = 'skipped'; $e.autoSync = $false
          $skippedNow++
        } else {
          $e.decision = 'pending'; $e.autoSync = $false
          $leftPending++
        }
      }
      Save-AgyStarsState $state
      Write-Host "Approved: $($selectedNames.Count) | Skipped: $skippedNow | Kept in inbox: $leftPending" -ForegroundColor Green
      if ($toInstall.Count -gt 0 -and -not $NoInstall) {
        $doInstall = [bool]$Yes
        if (-not $doInstall) {
          $confirm = Read-Host "Install $($toInstall.Count) newly approved repo(s) now? [Y/n]"
          $doInstall = (-not $confirm -or $confirm.Trim().ToLower() -match '^y')
        }
        if ($doInstall) {
          $installedNow = @()
          foreach ($ik in $toInstall) {
            $ie = $state.repos[$ik]
            Write-Host "Installing $ik via $($ie.installMethod)..." -ForegroundColor Cyan
            if (Invoke-AgyStarsInstall -Repo $ik -Entry $ie -Headers $headers) {
              $ie.lastSyncedPushedAt = $ie.pushedAt
              $installedNow += $ik
            }
          }
          if ($installedNow.Count -gt 0) {
            Reset-AgyStarsCore
            Ensure-AgyStarsSkillsJson
            $postIdx = Get-AgyInstalledIndex
            foreach ($ik in $installedNow) {
              $state.repos[$ik].installedInAgy = Resolve-AgyInstalledStatus -Repo $ik -Entry $state.repos[$ik] -Index $postIdx
            }
            $state.lastSyncUtc = [DateTime]::UtcNow.ToString('o')
            Save-AgyStarsState $state
            Write-Host "Installed now: $($installedNow -join ', ')" -ForegroundColor Green
          }
        }
      }
      if (-not $NoGitHubLists) {
        Sync-AgyGitHubLists -State $state -Headers $headers
        Save-AgyStarsState $state
      }
    }
    'approve' {
      if (-not $Target -or $Target -notmatch $script:AgyStarsRepoRegex) { Write-Error "Usage: agy-stars approve <owner/repo>"; return }
      $k = Find-AgyStarsKey -Repos $state.repos -Name $Target
      if (-not $k) {
        $markers = @(Get-AgyStarsRepoMarkers -Repo $Target -Headers $headers)
        $method = Get-AgyStarsMethodFromMarkers -Markers $markers
        if ($method -eq 'reference') { $method = 'agy-plugin' }
        $state.repos[$Target] = New-AgyStarsEntry -Decision 'approved' -AutoSync $true -InstallMethod $method -Bundle 'standalone' -DetectedKinds $markers -Seeded $false -Repo $Target
        $k = $Target
      } else {
        $e = $state.repos[$k]
        $e.decision = 'approved'; $e.autoSync = $true; $e.lastSyncedPushedAt = $null
        if ($e.installMethod -eq 'reference') { $e.installMethod = 'agy-plugin' }
      }
      Save-AgyStarsState $state
      Write-Host "Approved $k (autoSync=true, method=$($state.repos[$k].installMethod))." -ForegroundColor Green
    }
    'skip' {
      if (-not $Target -or $Target -notmatch $script:AgyStarsRepoRegex) { Write-Error "Usage: agy-stars skip <owner/repo>"; return }
      $k = Find-AgyStarsKey -Repos $state.repos -Name $Target
      if (-not $k) {
        $state.repos[$Target] = New-AgyStarsEntry -Decision 'skipped' -AutoSync $false -InstallMethod 'reference' -Bundle 'standalone' -Seeded $false -Repo $Target
        $k = $Target
      } else {
        $state.repos[$k].decision = 'skipped'
        $state.repos[$k].autoSync = $false
      }
      Save-AgyStarsState $state
      Write-Host "Skipped $k (autoSync=false)." -ForegroundColor Yellow
    }
    'sync' {
      $due = @()
      $pendingCount = 0
      foreach ($k in $state.repos.Keys) {
        $e = $state.repos[$k]
        if ($e.decision -eq 'pending') { $pendingCount++ }
        if ($e.autoSync -eq $true -and $e.installMethod -ne 'reference') {
          $pIso = ConvertTo-AgyIsoUtc $e.pushedAt
          $sIso = ConvertTo-AgyIsoUtc $e.lastSyncedPushedAt
          $changed = $Force -or ($pIso -and $sIso -and $pIso -gt $sIso) -or ((-not $e.seeded) -and (-not $sIso) -and $pIso)
          if ($changed) { $due += $k }
        }
      }
      $updated = @()
      if ($due.Count -eq 0) {
        Write-Host "All approved autoSync repos are up to date." -ForegroundColor Green
      } else {
        foreach ($k in $due) {
          $e = $state.repos[$k]
          if ($DryRun) {
            Write-Host ("[DRY-RUN] Would update {0} via {1} ({2} -> {3})" -f $k, $e.installMethod, $e.lastSyncedPushedAt, $e.pushedAt) -ForegroundColor Cyan
            $updated += $k
          } else {
            Write-Host "Updating $k via $($e.installMethod)..." -ForegroundColor Cyan
            if (Invoke-AgyStarsInstall -Repo $k -Entry $e -Headers $headers) {
              $e.lastSyncedPushedAt = ConvertTo-AgyIsoUtc $e.pushedAt
              $updated += $k
            }
          }
        }
      }
      if ($DryRun) {
        Write-Host "[DRY-RUN] Would run agy-bundle reset to core ($($script:AgyStarsCorePlugins -join ', '))" -ForegroundColor DarkGray
        Write-Host "[DRY-RUN] Would preserve skills.json excludes: $($script:AgyStarsKeepExcludes -join ', ') (never excluding reverse-engineer-anything)" -ForegroundColor DarkGray
      } else {
        Reset-AgyStarsCore
        Ensure-AgyStarsSkillsJson
        $state.lastSyncUtc = [DateTime]::UtcNow.ToString('o')
        Save-AgyStarsState $state
      }
      $updatedText = if ($updated.Count -gt 0) { $updated -join ', ' } else { 'none' }
      $prompt = "$($script:AgyStarsPromptPrefix) agy-stars sync summary: updated=[$updatedText]; pending=$pendingCount; guidePath=$($state.guidePath). Review updates and update README.md only if needed."
      if ($DryRun) {
        if ($state.chatId) {
          Write-Host "[DRY-RUN] Would notify chat: agy --conversation $($state.chatId) --model gemini-helium-medium --mode accept-edits -p `"$prompt`"" -ForegroundColor DarkGray
        } else {
          Write-Host "[DRY-RUN] chatId not set. Bind with: agy conversations list; agy-stars set-chat <id>" -ForegroundColor Yellow
          Write-Host "[DRY-RUN] Prompt preview: $prompt" -ForegroundColor DarkGray
        }
      } elseif ($updated.Count -gt 0 -and $state.chatId) {
        $agyArgs = @('--conversation', $state.chatId, '--model', 'gemini-helium-medium', '--mode', 'accept-edits', '-p', $prompt)
        & agy @agyArgs
      }
    }
    'schedule' {
      $exe = (Get-Command pwsh -ErrorAction SilentlyContinue)
      $shellExe = if ($exe) { $exe.Source } else { (Get-Command powershell.exe).Source }
      $cmd = ". '$env:USERPROFILE\.gemini\config\agy-stars.ps1'; agy-stars scan; agy-stars sync"
      $act = New-ScheduledTaskAction -Execute $shellExe -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -Command `"$cmd`""
      $trg = New-ScheduledTaskTrigger -Daily -At $DailyAt
      $set = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
      Register-ScheduledTask -TaskName $script:AgyStarsTaskName -Action $act -Trigger $trg -Settings $set -Force | Out-Null
      Write-Host "Scheduled task '$script:AgyStarsTaskName' daily at $DailyAt using $shellExe." -ForegroundColor Green
    }
    'unschedule' {
      Unregister-ScheduledTask -TaskName $script:AgyStarsTaskName -Confirm:$false -ErrorAction SilentlyContinue
      Write-Host "Removed scheduled task '$script:AgyStarsTaskName' (if it existed)." -ForegroundColor Yellow
    }
  }
}
