# Installs an update that Claude put in the "update" folder, the safe way:
#   1. a snapshot first (code + database), so rollback.cmd can always go back
#   2. the new files are copied over the server folder
#   3. the server restarts and is checked
# Needs admin once (Yes on the Windows prompt), like restart-server.cmd.
# Run: double-click install-update.cmd
param([switch]$Elevated)
$ErrorActionPreference = "Stop"
. "$PSScriptRoot\common.ps1"

$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) {
  try {
    Start-Process powershell -Verb RunAs -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$PSCommandPath`" -Elevated"
    Write-Host "Continuing in the admin window."
  } catch {
    Write-Host "Admin was not given, so nothing was installed." -ForegroundColor Yellow
  }
  exit
}

$update = Join-Path $Root "update"
try {
  if (-not (Test-Path -LiteralPath (Join-Path $update "package.json"))) { throw "No update is waiting (the update folder is empty)." }
  $old = (Get-Content -LiteralPath (Join-Path $Root "package.json") -Raw | ConvertFrom-Json).version
  $new = (Get-Content -LiteralPath (Join-Path $update "package.json") -Raw | ConvertFrom-Json).version
  Write-Host ""
  Write-Host "Installing Buyee Watch v$new (now v$old)" -ForegroundColor Cyan
  Write-Host ""

  # 1. Snapshot first.
  Write-Host "1/3  Snapshot..."
  & "$PSScriptRoot\snapshot.ps1" -NoPrompt -Label ("before-" + $new)
  $last = Get-Snapshots (Get-SnapSettings).folder | Select-Object -First 1
  if (-not $last -or -not (Test-Path -LiteralPath (Join-Path $last.FullName "db.zip"))) {
    if ((Read-Host "The database was NOT saved in the snapshot. Install anyway? [y/N]") -ne 'y') { throw "Stopped before installing. Nothing was changed." }
  }

  # 2. Copy the new files in (only the files in the update folder change).
  Write-Host ""
  Write-Host "2/3  Copying the new files..."
  & robocopy.exe $update $Root /E /NFL /NDL /NJH /NJS /NP | Out-Null
  if ($LASTEXITCODE -ge 8) { throw "Copying failed (robocopy code $LASTEXITCODE). If the server misbehaves, run rollback.cmd." }
  $done = Join-Path $Root ("updates-installed\v" + $new + "_" + (Stamp "yyyyMMdd-HHmmss"))
  New-Item -ItemType Directory -Force -Path (Split-Path -Parent $done) | Out-Null
  Move-Item -LiteralPath $update -Destination $done
  Write-Host "     Done. (A copy is kept in updates-installed.)" -ForegroundColor Green

  # 3. Restart and check (restart.ps1 waits for "Press Enter to close").
  Write-Host ""
  Write-Host "3/3  Restarting the server..."
  & "$PSScriptRoot\restart.ps1" -Elevated
} catch {
  Write-Host ("Stopped: " + $_.Exception.Message) -ForegroundColor Red
  Write-Host ""
  Read-Host "Press Enter to close" | Out-Null
}
