# Installs an update that Claude put in the "update" folder, the safe way:
#   1. a snapshot first (code + database), so rollback.cmd can always go back
#   2. the new files are copied over the server folder
#   3. the server restarts
#   4. a check that the new version answers; if not within 3 minutes, back to the snapshot by itself
#      (the PC double-click too since v0.7.61, like the console's Install button)
# Needs admin once (Yes on the Windows prompt), like restart-server.cmd.
# Run: double-click install-update.cmd
# From the console's Install button (v0.7.45): -Unattended. No questions, progress goes to
# data\update-status.json. Exit 0 = installed and answering, 2 = installed but not answering,
# 3 = nothing waiting, 1 = stopped before anything changed.
param([switch]$Elevated, [switch]$Unattended)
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

# Nothing waiting: say so in green, with the version and what changed recently (v0.7.17).
function Show-Version {
  $cur = (Get-Content -LiteralPath (Join-Path $Root "package.json") -Raw | ConvertFrom-Json).version
  $last = Get-ChildItem -LiteralPath (Join-Path $Root "updates-installed") -Directory -ErrorAction SilentlyContinue |
    Sort-Object LastWriteTime -Descending | Select-Object -First 1
  Write-Host ""
  Write-Host "  You have the latest version: Buyee Watch v$cur" -ForegroundColor Green
  if ($last) { Write-Host ("  Installed " + $last.LastWriteTime.ToString("d MMM yyyy, HH:mm")) -ForegroundColor Gray }
  Write-Host "  No update is waiting."
  $log = Join-Path $Root "CHANGELOG.md"
  if (Test-Path -LiteralPath $log) {
    Write-Host ""
    Write-Host "  Version log (full list: CHANGELOG.md)" -ForegroundColor Cyan
    $n = 0
    foreach ($line in (Get-Content -LiteralPath $log -Encoding UTF8)) {
      if ($line -match '^## ') {
        $n++
        if ($n -gt 4) { break }
        Write-Host ""
        Write-Host ("  " + $line.Substring(3)) -ForegroundColor White
        continue
      }
      # Full detail for the version you have; just the title for the 3 before it.
      if ($n -eq 1 -and $line -match '^- ') {
        $t = $line -replace '\*\*', '' -replace '`', ''
        if ($t.Length -gt 112) { $t = $t.Substring(0, 109) + '...' }
        Write-Host ("    " + $t) -ForegroundColor Gray
      }
    }
  }
  Write-Host ""
}

try {
  $files = @(Get-ChildItem -LiteralPath $update -Recurse -File -ErrorAction SilentlyContinue)
  if ($files.Count -eq 0) {
    if ($Unattended) { Set-UpdateStatus 'nothing' 'No update was waiting.'; exit 3 }
    Show-Version
    Read-Host "Press Enter to close" | Out-Null
    exit
  }
  $old = (Get-Content -LiteralPath (Join-Path $Root "package.json") -Raw | ConvertFrom-Json).version
  # Files without a new version number still install (as a fix to the version you have).
  $new = $old
  if (Test-Path -LiteralPath (Join-Path $update "package.json")) {
    $new = (Get-Content -LiteralPath (Join-Path $update "package.json") -Raw | ConvertFrom-Json).version
  }
  Write-Host ""
  Write-Host "Installing Buyee Watch v$new (now v$old)" -ForegroundColor Cyan
  Write-Host ""

  # 1. Snapshot first.
  Write-Host "1/4  Snapshot..."
  if ($Unattended) { Set-UpdateStatus 'running' '1 of 3: Saving a snapshot' @{ step = 1; from = $old; to = $new } }
  & "$PSScriptRoot\snapshot.ps1" -NoPrompt -Label ("before-" + $new)
  $last = Get-Snapshots (Get-SnapSettings).folder | Select-Object -First 1
  if (-not $last -or -not (Test-Path -LiteralPath (Join-Path $last.FullName "db.zip"))) {
    if ($Unattended) { throw "The snapshot has no database, so nothing was installed." }
    if ((Read-Host "The database was NOT saved in the snapshot. Install anyway? [y/N]") -ne 'y') { throw "Stopped before installing. Nothing was changed." }
  }

  # 2. Copy the new files in (only the files in the update folder change).
  Write-Host ""
  Write-Host "2/4  Copying the new files..."
  if ($Unattended) { Set-UpdateStatus 'running' '2 of 3: Copying the new files' @{ step = 2; snapshot = $last.Name } }
  & robocopy.exe $update $Root /E /NFL /NDL /NJH /NJS /NP | Out-Null
  if ($LASTEXITCODE -ge 8) { throw "Copying failed (robocopy code $LASTEXITCODE). If the server misbehaves, run rollback.cmd." }
  $done = Join-Path $Root ("updates-installed\v" + $new + "_" + (Stamp "yyyyMMdd-HHmmss"))
  New-Item -ItemType Directory -Force -Path (Split-Path -Parent $done) | Out-Null
  Move-Item -LiteralPath $update -Destination $done
  Write-Host "     Done. (A copy is kept in updates-installed.)" -ForegroundColor Green

  # 3. Restart and check (restart.ps1 waits for "Press Enter to close").
  Write-Host ""
  Write-Host "3/4  Restarting the server..."
  if ($Unattended) {
    Set-UpdateStatus 'running' '3 of 3: Restarting the server' @{ step = 3 }
    & "$PSScriptRoot\restart.ps1" -Elevated -NoWait
    exit $LASTEXITCODE
  }
  & "$PSScriptRoot\restart.ps1" -Elevated -NoWait | Out-Null

  # 4. Check that the new version really answers; if not, back to the snapshot by itself (v0.7.61).
  Write-Host ""
  Write-Host "4/4  Checking that v$new answers (up to 3 minutes)..."
  if (Wait-Version $new) {
    Write-Host ""
    Write-Host "  Installed v$new. The server is up." -ForegroundColor Green
  } else {
    Write-Host "     v$new did not answer, so going back to v$old..." -ForegroundColor Yellow
    if (Go-Back $last.Name "v$new did not answer") {
      Write-Host ""
      Write-Host "  v$new did not start, so the server went back to v$old by itself. Nothing was lost. Tell Claude." -ForegroundColor Yellow
    } else {
      Write-Host ""
      Write-Host "  v$new did not start and going back did not work either. The watchdog keeps trying; tell Claude." -ForegroundColor Red
    }
  }
  Write-Host ""
  Read-Host "Press Enter to close" | Out-Null
} catch {
  Write-Host ("Stopped: " + $_.Exception.Message) -ForegroundColor Red
  if ($Unattended) { Set-UpdateStatus 'failed' ("Stopped: " + $_.Exception.Message); exit 1 }
  Write-Host ""
  Read-Host "Press Enter to close" | Out-Null
}
