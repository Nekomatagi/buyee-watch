# Saves a snapshot of the watch server, so it can be rolled back later.
# Each snapshot is one folder holding:
#   code.zip  the server's code (no .env, keys, logs or programs)
#   db.zip    the database (a PocketBase backup, taken while the server runs)
#   pc\       your PC settings (power plan, sleep, startup task) - read only, nothing is changed
# Snapshots are kept 60 days (the newest 3 are always kept). history.log lists every snapshot.
# Optional at the end: a Windows restore point (asks for admin).
# Run: double-click snapshot.cmd
# The folder is picked automatically: another internal disk if there is one. To change it, edit data\snapshot-settings.json.
param([string]$Label = "", [switch]$NoPrompt)
$ErrorActionPreference = "Stop"
. "$PSScriptRoot\common.ps1"
Load-Env
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem

# 0. Where to keep it: picked once (see Find-BestSnapFolder), then remembered.
$set = Get-SnapSettings
$reachable = $false
if ($set.folder -and (Test-SnapFolderOk $set.folder)) {
  try { New-Item -ItemType Directory -Force -Path $set.folder | Out-Null; $reachable = $true } catch { }
}
if (-not $reachable) {
  if ($set.folder) { Write-Host "Can't use $($set.folder) any more, so picking a new place." -ForegroundColor Yellow }
  $pick = Find-BestSnapFolder
  $set.folder = $pick.folder
  $set.why = $pick.why
  Save-SnapSettings $set
  New-Item -ItemType Directory -Force -Path $set.folder | Out-Null
}
Write-Host "Snapshots are kept in: $($set.folder)   ($($set.why); kept $($set.keepDays) days)"
try {
  $drive = New-Object System.IO.DriveInfo ([IO.Path]::GetPathRoot([IO.Path]::GetFullPath($set.folder)))
  Write-Host ("Free space there: {0:N1} GB" -f ($drive.AvailableFreeSpace / 1GB))
} catch { }

$version = (Get-Content -LiteralPath (Join-Path $Root "package.json") -Raw | ConvertFrom-Json).version
$suffix = if ($Label) { "_" + $Label } else { "" }
$name = ((Stamp "yyyy-MM-dd_HHmmss") + "_v" + $version + $suffix) -replace '[^A-Za-z0-9_.-]', '-'
$snapPath = Join-Path $set.folder $name
New-Item -ItemType Directory -Force -Path $snapPath | Out-Null
$report = @()

# 1. Code
$zip = [System.IO.Compression.ZipFile]::Open((Join-Path $snapPath "code.zip"), [System.IO.Compression.ZipArchiveMode]::Create)
$count = 0
try {
  foreach ($f in Get-CodeFiles) {
    [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $f.Full, $f.Rel.Replace('\', '/')) | Out-Null
    $count++
  }
} finally { $zip.Dispose() }
Write-Host "Code saved: $count files" -ForegroundColor Green
$report += "code $count files"

# 2. Database. PocketBase makes the backup in its own folder; it is then moved into the snapshot.
#    (PocketBase names must be lower case: a-z 0-9 _ -)
$dbName = (($name -replace '[^A-Za-z0-9_-]', '-').ToLower()) + "-db.zip"
try {
  $body = @{ identity = $env:PB_ADMIN_EMAIL; password = $env:PB_ADMIN_PASSWORD } | ConvertTo-Json
  $login = Invoke-RestMethod -Method Post -Uri "$env:PB_URL/api/collections/_superusers/auth-with-password" -ContentType "application/json" -Body $body
  Invoke-RestMethod -Method Post -Uri "$env:PB_URL/api/backups" -Headers @{ Authorization = $login.token } -ContentType "application/json" -Body (@{ name = $dbName } | ConvertTo-Json) | Out-Null
  $made = Join-Path $PbData ("backups\" + $dbName)
  for ($i = 0; $i -lt 60 -and -not (Test-Path -LiteralPath $made); $i++) { Start-Sleep -Milliseconds 500 }
  Copy-Item -LiteralPath $made -Destination (Join-Path $snapPath "db.zip")
  # Let PocketBase delete its own copy too (this also removes its small .attrs file).
  try { Invoke-RestMethod -Method Delete -Uri "$env:PB_URL/api/backups/$dbName" -Headers @{ Authorization = $login.token } | Out-Null } catch { }
  Write-Host "Database saved" -ForegroundColor Green
  $report += "database ok"
} catch {
  Write-Host "Database NOT saved. Is the server running? $($_.Exception.Message)" -ForegroundColor Yellow
  $report += "database NOT saved"
}

# 3. PC settings, so the 24/7 changes can be undone later. Read-only: nothing is changed.
$pcDir = Join-Path $snapPath "pc"
try {
  $ErrorActionPreference = "Continue"
  New-Item -ItemType Directory -Force -Path $pcDir | Out-Null
  $active = cmd /c "powercfg /getactivescheme 2>nul"
  $guid = [regex]::Match("$active", '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}').Value
  "$active" | Out-File (Join-Path $pcDir "power-plan-active.txt") -Encoding utf8
  if ($guid) { cmd /c "powercfg /export `"$pcDir\power-plan.pow`" $guid >nul 2>nul" }
  cmd /c "powercfg /query SCHEME_CURRENT SUB_SLEEP 2>nul" | Out-File (Join-Path $pcDir "sleep-settings.txt") -Encoding utf8
  cmd /c "powercfg /query SCHEME_CURRENT SUB_BUTTONS 2>nul" | Out-File (Join-Path $pcDir "power-buttons.txt") -Encoding utf8
  cmd /c "schtasks /query /tn `"Buyee Watch server`" /xml 2>nul" | Out-File (Join-Path $pcDir "startup-task.xml") -Encoding unicode
  Write-Host "PC settings saved" -ForegroundColor Green
  $report += "PC settings ok"
} catch {
  Write-Host "PC settings NOT saved: $($_.Exception.Message)" -ForegroundColor Yellow
  $report += "PC settings NOT saved"
} finally { $ErrorActionPreference = "Stop" }

# 4. Optional Windows restore point (Windows allows about one per day).
if (-not $NoPrompt) {
  if ((Read-Host "Also make a Windows restore point? It asks for admin. [y/N]") -eq 'y') {
    # Windows allows one restore point a day; it then only gives a warning, so check for that.
    $cmd = @'
try {
  Checkpoint-Computer -Description 'Buyee Watch __SNAP__' -RestorePointType MODIFY_SETTINGS -WarningVariable w -WarningAction SilentlyContinue -ErrorAction Stop
  if ($w) {
    $last = Get-ComputerRestorePoint | Sort-Object SequenceNumber | Select-Object -Last 1
    $when = 'earlier today'
    if ($last) { $when = [Management.ManagementDateTimeConverter]::ToDateTime($last.CreationTime).ToString('d MMM HH:mm', [Globalization.CultureInfo]::InvariantCulture) + ' (' + $last.Description + ')' }
    Write-Host ('Not made: Windows allows one restore point a day and already has one from ' + $when + '. That one still protects you.') -ForegroundColor Yellow
  } else {
    Write-Host 'Windows restore point made.' -ForegroundColor Green
  }
} catch {
  Write-Host ('Not made: ' + $_.Exception.Message) -ForegroundColor Yellow
}
Read-Host 'Press Enter to close'
'@
    $cmd = $cmd.Replace('__SNAP__', $name)
    $enc = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($cmd))
    try { Start-Process powershell -Verb RunAs -Wait -ArgumentList "-NoProfile -EncodedCommand $enc"; $report += "restore point asked" }
    catch { Write-Host "Windows restore point skipped (admin was not given)." -ForegroundColor Yellow }
  }
}

# 5. History, then clean up: remove snapshots older than keepDays (never the newest 3).
$hist = Join-Path $set.folder "history.log"
Add-Content -LiteralPath $hist -Encoding UTF8 -Value ("{0}  {1}  {2}" -f (Stamp "yyyy-MM-dd HH:mm:ss"), $name, ($report -join " | "))
if (-not $NoPrompt) {
  $cut = (Get-Date).AddDays(-$set.keepDays)
  $n = 0; $removed = 0
  foreach ($s in Get-Snapshots $set.folder) {
    $n++
    if ($n -le 3) { continue }
    if ((Get-SnapTime $s) -lt $cut) { Remove-Item -LiteralPath $s.FullName -Recurse -Force; $removed++ }
  }
  $from = $cut.ToString("yyyy-MM-dd", [Globalization.CultureInfo]::InvariantCulture)
  $lines = @(Get-Content -LiteralPath $hist -Encoding UTF8 | Where-Object { $_.Length -lt 10 -or $_.Substring(0, 10) -ge $from })
  Set-Content -LiteralPath $hist -Value $lines -Encoding UTF8
  if ($removed) { Write-Host "Removed $removed snapshots older than $($set.keepDays) days." }
}
Write-Host ""
Write-Host "Snapshot saved: $snapPath" -ForegroundColor Green
