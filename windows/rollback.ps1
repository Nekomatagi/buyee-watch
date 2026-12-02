# Puts the watch server back to an earlier snapshot (made by snapshot.cmd).
# It first snapshots the current state, so a rollback can itself be undone.
# Run: double-click rollback.cmd
$ErrorActionPreference = "Stop"
. "$PSScriptRoot\common.ps1"
Load-Env
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem

$set = Get-SnapSettings
$snaps = Get-Snapshots $set.folder
if ($snaps.Count -eq 0) { Write-Host "No snapshots yet. Run snapshot.cmd first."; exit 1 }
Write-Host "Snapshots in $($set.folder) (newest first):"
for ($i = 0; $i -lt $snaps.Count; $i++) {
  $has = if (Test-Path -LiteralPath (Join-Path $snaps[$i].FullName "db.zip")) { "code + database" } else { "code only" }
  Write-Host ("  [{0}] {1}   ({2})" -f ($i + 1), $snaps[$i].Name, $has)
}
$pick = Read-Host "Number to go back to (Enter = cancel)"
if (-not $pick) { Write-Host "Cancelled."; exit 0 }
$n = 0
if (-not [int]::TryParse($pick, [ref]$n) -or $n -lt 1 -or $n -gt $snaps.Count) { Write-Host "Not a number from the list. Cancelled."; exit 1 }
$snap = $snaps[$n - 1]
$dbZip = Join-Path $snap.FullName "db.zip"
$withDb = $false
if (Test-Path -LiteralPath $dbZip) {
  $withDb = (Read-Host "Also put the database back to that moment? Say y if the version you leave changed the database. Newer data is set aside, not deleted. [y/N]") -eq 'y'
}

Write-Host "Saving the current state first..."
& "$PSScriptRoot\snapshot.ps1" -Label "before-rollback" -NoPrompt
& "$PSScriptRoot\stop.ps1"
Start-Sleep -Seconds 3

# The snapshot/rollback tools themselves always stay at their newest version.
$keep = '^(snapshot\.cmd|rollback\.cmd|windows\\snapshot\.ps1|windows\\rollback\.ps1|windows\\common\.ps1)$'
$inSnap = @{}
$zip = [System.IO.Compression.ZipFile]::OpenRead((Join-Path $snap.FullName "code.zip"))
try {
  foreach ($e in $zip.Entries) {
    if (-not $e.Name) { continue }
    $rel = $e.FullName.Replace('/', '\')
    $inSnap[$rel.ToLower()] = $true
    if ($rel -match $keep) { continue }
    $target = Join-Path $Root $rel
    New-Item -ItemType Directory -Force -Path (Split-Path -Parent $target) | Out-Null
    [System.IO.Compression.ZipFileExtensions]::ExtractToFile($e, $target, $true)
  }
} finally { $zip.Dispose() }
foreach ($f in Get-CodeFiles) {
  if ($f.Rel -match $keep) { continue }
  if (-not $inSnap.ContainsKey($f.Rel.ToLower())) {
    Remove-Item -LiteralPath $f.Full -Force
    Write-Host "Removed (newer than the snapshot): $($f.Rel)"
  }
}
Write-Host "Code is back to $($snap.Name)" -ForegroundColor Green

if ($withDb) {
  $aside = $PbData + "-set-aside-" + (Stamp "yyyyMMdd-HHmmss")
  Move-Item -LiteralPath $PbData -Destination $aside
  New-Item -ItemType Directory -Force -Path $PbData | Out-Null
  [System.IO.Compression.ZipFile]::ExtractToDirectory($dbZip, $PbData)
  $oldBackups = Join-Path $aside "backups"
  if (Test-Path -LiteralPath $oldBackups) { Copy-Item -LiteralPath $oldBackups -Destination (Join-Path $PbData "backups") -Recurse -Force }
  Write-Host "Database is back to $($snap.Name). The newer one is kept in $aside" -ForegroundColor Green
}
& "$PSScriptRoot\start.ps1"
