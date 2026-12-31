# Shared settings for the Windows scripts. Do not run this file by itself.
$Root = Split-Path -Parent $PSScriptRoot
$PbVersion = "0.43.0"
$PbDir = Join-Path $Root "bin\pocketbase"
$PbExe = Join-Path $PbDir "pocketbase.exe"
$NrApp = Join-Path $Root "bin\node-red"
$NrJs = Join-Path $NrApp "node_modules\node-red\red.js"
$NrUserDir = Join-Path $Root "node-red\data"
$Logs = Join-Path $Root "logs"

function Load-Env {
  $envFile = Join-Path $Root ".env"
  if (-not (Test-Path $envFile)) { throw "No .env file in $Root. Copy .env.example to .env and fill it in." }
  foreach ($line in Get-Content $envFile) {
    $t = $line.Trim()
    if ($t -eq "" -or $t.StartsWith("#") -or -not $t.Contains("=")) { continue }
    $i = $t.IndexOf("=")
    $k = $t.Substring(0, $i).Trim()
    $v = $t.Substring($i + 1).Trim()
    Set-Item -Path "Env:$k" -Value $v
  }
  if (-not $env:PB_ADMIN_EMAIL -or -not $env:PB_ADMIN_PASSWORD) { throw "Fill in PB_ADMIN_EMAIL and PB_ADMIN_PASSWORD in .env first." }
  $data = if ($env:DATA_DIR) { $env:DATA_DIR } else { Join-Path $Root "data" }
  $script:PbData = Join-Path $data "pocketbase"
  # Windows mode: everything talks over this PC only.
  $env:PB_URL = "http://127.0.0.1:8090"
  $env:OLLAMA_URL = "http://127.0.0.1:11434"
  $env:NODE_RED_HOST = "127.0.0.1"
}

# Keeps the console logs of the previous run in logs\old (they used to be overwritten at every start).
# A log still in use by a running program cannot be moved; it is simply left where it is.
function Keep-OldLogs {
  $old = Join-Path $Logs "old"
  New-Item -ItemType Directory -Force -Path $old | Out-Null
  $stamp = Get-Date -Format "yyyyMMdd-HHmmss"
  foreach ($f in Get-ChildItem -Path $Logs -Filter "*.log" -File -ErrorAction SilentlyContinue) {
    if ($f.Length -gt 0) {
      $dest = Join-Path $old ("{0}-{1}.log" -f $f.BaseName, $stamp)
      Move-Item -LiteralPath $f.FullName -Destination $dest -Force -ErrorAction SilentlyContinue
    }
  }
  # Keep the newest 60 old files.
  Get-ChildItem -Path $old -Filter "*.log" -File -ErrorAction SilentlyContinue |
    Sort-Object LastWriteTime -Descending | Select-Object -Skip 60 |
    Remove-Item -Force -ErrorAction SilentlyContinue
}

# The server's own code files (what a snapshot keeps): no programs, logs, data, secrets or snapshots.
$CodeSkip = '(^|\\)node_modules(\\|$)|(^|\\)\.git(\\|$)|^\.env$|client_secret[^\\]*\.json$|^node-red\\data\\(\.config|\.flows|package)|\.backup$'
function Get-CodeFiles {
  foreach ($top in Get-ChildItem -LiteralPath $Root -Force) {
    if ($top.PSIsContainer -and (@('bin', 'logs', 'data', 'snapshots', '.git', 'update', 'updates-installed') -contains $top.Name)) { continue }
    $files = if ($top.PSIsContainer) { Get-ChildItem -LiteralPath $top.FullName -Recurse -File -Force } else { @($top) }
    foreach ($f in $files) {
      $rel = $f.FullName.Substring($Root.Length + 1)
      if ($rel -notmatch $CodeSkip) { [pscustomobject]@{ Full = $f.FullName; Rel = $rel } }
    }
  }
}

# Date text that is always the normal calendar (Thai Windows settings could give the year 2569).
function Stamp([string]$fmt) { (Get-Date).ToString($fmt, [Globalization.CultureInfo]::InvariantCulture) }

# --- Snapshots: the folder is picked automatically and remembered in data\snapshot-settings.json ---
function Get-SnapSettings {
  $data = if ($env:DATA_DIR) { $env:DATA_DIR } else { Join-Path $Root "data" }
  $s = [pscustomobject]@{ folder = ""; why = ""; keepDays = 60; file = (Join-Path $data "snapshot-settings.json") }
  if (Test-Path -LiteralPath $s.file) {
    $j = Get-Content -LiteralPath $s.file -Raw | ConvertFrom-Json
    if ($j.folder) { $s.folder = $j.folder; $s.why = $j.why }
    if ($j.keepDays -gt 0) { $s.keepDays = [int]$j.keepDays }
  }
  $s
}
function Save-SnapSettings($s) {
  New-Item -ItemType Directory -Force -Path (Split-Path -Parent $s.file) | Out-Null
  [ordered]@{ folder = $s.folder; why = $s.why; keepDays = $s.keepDays } | ConvertTo-Json | Set-Content -LiteralPath $s.file -Encoding UTF8
}
# The best place for snapshots: a different internal disk from the server, so one broken disk can't take both.
# Prefers a disk that is not the Windows disk, then the most free space. Never a USB disk (it can be unplugged).
# No other disk: <server drive>:\buyee-watch-snapshots (same disk, but outside the server folder).
function Find-BestSnapFolder {
  $letter = $Root.Substring(0, 1).ToUpper()
  try {
    $serverDisk = (Get-Partition -DriveLetter $letter -ErrorAction Stop).DiskNumber
    $best = Get-Volume -ErrorAction Stop |
      Where-Object { $_.DriveLetter -and "$($_.DriveLetter)" -ne $letter -and "$($_.DriveType)" -eq 'Fixed' -and $_.FileSystem -eq 'NTFS' -and $_.SizeRemaining -gt 10GB } |
      ForEach-Object {
        $part = Get-Partition -DriveLetter $_.DriveLetter -ErrorAction SilentlyContinue
        if ($part -and $part.DiskNumber -ne $serverDisk) {
          $disk = Get-Disk -Number $part.DiskNumber -ErrorAction SilentlyContinue
          if ($disk -and "$($disk.BusType)" -ne 'USB') {
            [pscustomobject]@{ Letter = "$($_.DriveLetter)"; Free = $_.SizeRemaining; Windows = [bool]$disk.IsBoot }
          }
        }
      } |
      Sort-Object -Property @{ Expression = 'Windows'; Ascending = $true }, @{ Expression = 'Free'; Descending = $true } |
      Select-Object -First 1
    if ($best) {
      $what = if ($best.Windows) { "the Windows disk" } else { "a separate disk" }
      return [pscustomobject]@{ folder = "$($best.Letter):\buyee-watch-snapshots"; why = ("{0}, {1:N0} GB free" -f $what, ($best.Free / 1GB)) }
    }
  } catch { }
  [pscustomobject]@{ folder = (Join-Path (Split-Path -Parent $Root) "buyee-watch-snapshots"); why = "same disk as the server (no other internal disk found), outside the server folder" }
}
# Snapshot folders, newest first (their names start with the date).
function Get-Snapshots([string]$folder) {
  if (-not $folder) { return @() }
  @(Get-ChildItem -LiteralPath $folder -Directory -ErrorAction SilentlyContinue |
    Where-Object { Test-Path -LiteralPath (Join-Path $_.FullName "code.zip") } |
    Sort-Object Name -Descending)
}
function Get-SnapTime($dir) {
  $t = [datetime]::MinValue
  $head = $dir.Name.Substring(0, [Math]::Min(17, $dir.Name.Length))
  if ([datetime]::TryParseExact($head, "yyyy-MM-dd_HHmmss", [Globalization.CultureInfo]::InvariantCulture, [Globalization.DateTimeStyles]::None, [ref]$t)) { return $t }
  $dir.CreationTime
}
# Old copies go by themselves (v0.7.66). The privacy page says backups are deleted after 60 days, but only a
# snapshot made by hand cleaned up, never an install. Older than keepDays: the whole snapshot goes. The newest 3
# keep their code, so Roll back always works, but their database copy goes too. The same for a database that a
# rollback set aside in the data folder. Gives back how many were cleaned.
function Clear-OldCopies($set) {
  $cut = (Get-Date).AddDays(-$set.keepDays)
  $n = 0; $gone = 0
  foreach ($s in Get-Snapshots $set.folder) {
    $n++
    if ((Get-SnapTime $s) -ge $cut) { continue }
    if ($n -gt 3) { Remove-Item -LiteralPath $s.FullName -Recurse -Force; $gone++; continue }
    $db = Join-Path $s.FullName "db.zip"
    if (Test-Path -LiteralPath $db) { Remove-Item -LiteralPath $db -Force; $gone++ }
  }
  $data = if ($env:DATA_DIR) { $env:DATA_DIR } else { Join-Path $Root "data" }
  $aside = "pocketbase-set-aside-"
  foreach ($d in @(Get-ChildItem -LiteralPath $data -Directory -ErrorAction SilentlyContinue | Where-Object { $_.Name.StartsWith($aside) })) {
    $t = [datetime]::MinValue
    if (-not [datetime]::TryParseExact($d.Name.Substring($aside.Length), "yyyyMMdd-HHmmss", [Globalization.CultureInfo]::InvariantCulture, [Globalization.DateTimeStyles]::None, [ref]$t)) { continue }
    if ($t -lt $cut) { Remove-Item -LiteralPath $d.FullName -Recurse -Force; $gone++ }
  }
  $hist = Join-Path $set.folder "history.log"
  if (Test-Path -LiteralPath $hist) {
    $from = $cut.ToString("yyyy-MM-dd", [Globalization.CultureInfo]::InvariantCulture)
    $all = @(Get-Content -LiteralPath $hist -Encoding UTF8)
    $keep = @($all | Where-Object { $_.Length -lt 10 -or $_.Substring(0, 10) -ge $from })
    if ($keep.Count -ne $all.Count) { Set-Content -LiteralPath $hist -Value $keep -Encoding UTF8 }
  }
  $gone
}
# The public address heals itself (v0.7.66). After a PC restart its name can be missing from public DNS while all
# looks fine on this PC (22 and 25 Dec 2026): nobody could sign in and the buttons in emails opened nothing.
# So ask a public DNS service, never this PC. Only when Funnel is on: if it was switched off, it stays off.
# Gives back one line for data\public-address.txt.
function Repair-PublicAddress([string]$DnsUrl = "https://dns.google/resolve") {
  $exe = (Get-Command tailscale -ErrorAction SilentlyContinue).Source
  if (-not $exe) { $exe = "C:\Program Files\Tailscale\tailscale.exe" }
  if (-not (Test-Path -LiteralPath $exe)) { return "Tailscale is not installed" }
  $st = & $exe status --json 2>$null | ConvertFrom-Json
  if (-not $st -or $st.BackendState -ne "Running") { return "Tailscale is not connected" }
  $name = "$($st.Self.DNSName)".TrimEnd(".")
  $cfg = & $exe serve status --json 2>$null | ConvertFrom-Json
  $on = $false
  if ($cfg -and $cfg.AllowFunnel) { foreach ($p in $cfg.AllowFunnel.PSObject.Properties) { if ($p.Name -eq "${name}:443" -and $p.Value) { $on = $true } } }
  if (-not $name -or -not $on) { return "Funnel is off, nothing to do" }
  [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
  $dns = Invoke-RestMethod -Uri "${DnsUrl}?name=$name&type=A&edns_client_subnet=0.0.0.0/0" -TimeoutSec 15 -UseBasicParsing
  if ($dns.Status -eq 0 -and $dns.Answer) { return "ok" }
  if ($dns.Status -ne 0 -and $dns.Status -ne 3) { return "public DNS has a problem ($($dns.Status)), nothing changed" }
  & "$PSScriptRoot\public-links.ps1" -NoPrompt | Out-Null
  if ($LASTEXITCODE) { return "missing, and putting it back failed (code $LASTEXITCODE)" }
  "was missing, put back"
}
# A folder inside the server folder could be wiped by a rollback, so only its own "snapshots" folder is allowed there.
function Test-SnapFolderOk([string]$path) {
  try { $full = [IO.Path]::GetFullPath($path).TrimEnd('\') } catch { return $false }
  $r = $Root.TrimEnd('\')
  if ($full -eq (Join-Path $r "snapshots")) { return $true }
  -not ($full -eq $r -or $full.StartsWith($r + '\', [StringComparison]::OrdinalIgnoreCase))
}

# Progress of an install started from the console (v0.7.45): data\update-status.json, read by the console card.
function Set-UpdateStatus([string]$State, [string]$Message, [hashtable]$More = @{}) {
  $f = Join-Path $Root "data\update-status.json"
  $o = [ordered]@{ state = $State; message = $Message; at = (Get-Date).ToUniversalTime().ToString("o") }
  if ($State -ne 'running' -or -not $More.ContainsKey('started')) {
    try {
      $old = Get-Content -LiteralPath $f -Raw -ErrorAction Stop | ConvertFrom-Json
      foreach ($k in 'action', 'from', 'to', 'started', 'requested', 'snapshot') { if ($old.$k -and -not $More.ContainsKey($k)) { $o[$k] = $old.$k } }
    } catch { }
  }
  foreach ($k in $More.Keys) { $o[$k] = $More[$k] }
  New-Item -ItemType Directory -Force -Path (Split-Path -Parent $f) | Out-Null
  [IO.File]::WriteAllText($f, ($o | ConvertTo-Json), (New-Object Text.UTF8Encoding $false))
}

# The new code is really running when the console's own update card answers with the new version.
# Asks every 10 s for up to 3 minutes. Used by the phone button (update-runner) and the PC double-click (v0.7.61).
function Wait-Version([string]$want) {
  for ($i = 0; $i -lt 18; $i++) {
    try {
      $r = Invoke-RestMethod -Uri "http://127.0.0.1:1880/monitor/update" -TimeoutSec 8
      if ($r.version -eq $want) { return $true }
    } catch { }
    Start-Sleep -Seconds 10
  }
  return $false
}
# Back to a snapshot (code only; the database stays) and start again. True = the server answers.
function Go-Back([string]$snapName, [string]$why) {
  Write-Host "Going back to $snapName ($why)"
  & "$PSScriptRoot\rollback.ps1" -Pick $snapName -NoPrompt -NoStart | Out-Null
  & "$PSScriptRoot\restart.ps1" -Elevated -NoWait | Out-Null
  return ($LASTEXITCODE -eq 0)
}
