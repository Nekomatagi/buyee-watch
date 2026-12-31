# Installs an update when the console's Install button asks for it (v0.7.45). Runs every minute as the
# Windows task "Buyee Watch update" (set up once with remote-update.cmd). Most runs only leave a "seen"
# time for the console and stop. When data\update-request.json is there:
#   install   the same steps as install-update.cmd (snapshot, copy, restart), then a check that the
#             new version answers. If it does not within 3 minutes, back to the snapshot by itself.
#   rollback  back to the snapshot taken before the version you have now (code only; data stays).
#   public-links  (v0.7.48) runs public-links.ps1 again, so new public paths (like /ext) go online.
# Progress: data\update-status.json (the console shows it). Log: logs\update-runner.log.
# Once a day it also deletes old copies of the database (v0.7.66, Clear-OldCopies in common.ps1).
# What it did last is in data\old-copies.txt.
# Every 15 minutes it checks that the public address still exists, and puts it back if not (v0.7.66,
# Repair-PublicAddress in common.ps1). The last result is in data\public-address.txt.
$ErrorActionPreference = "Stop"
. "$PSScriptRoot\common.ps1"
$data = Join-Path $Root "data"
$reqFile = Join-Path $data "update-request.json"
New-Item -ItemType Directory -Force -Path $data | Out-Null
[IO.File]::WriteAllText((Join-Path $data "update-runner-seen.txt"), (Get-Date).ToUniversalTime().ToString("o"))

# Once a day: old copies go. The date is written first, so a problem is tried again tomorrow, not every minute,
# and nothing here can ever stop an install.
try {
  $mark = Join-Path $data "old-copies.txt"
  $today = Stamp "yyyy-MM-dd"
  $last = if (Test-Path -LiteralPath $mark) { "$(Get-Content -LiteralPath $mark -Raw)" } else { "" }
  if (-not $last.StartsWith($today)) {
    [IO.File]::WriteAllText($mark, "$today started")
    $set = Get-SnapSettings
    if ($set.folder -and (Test-Path -LiteralPath $set.folder)) {
      $gone = Clear-OldCopies $set
      [IO.File]::WriteAllText($mark, "$today ok, cleaned $gone")
    } else { [IO.File]::WriteAllText($mark, "$today no snapshot folder") }
  }
} catch { try { [IO.File]::WriteAllText($mark, "$today failed: $($_.Exception.Message)") } catch { } }

# Every 15 minutes: is the public address still there? Not while an install is waiting.
if ((Get-Date).Minute % 15 -eq 5 -and -not (Test-Path -LiteralPath $reqFile)) {
  $said = try { Repair-PublicAddress } catch { "could not check: $($_.Exception.Message)" }
  try { [IO.File]::WriteAllText((Join-Path $data "public-address.txt"), (Stamp "yyyy-MM-dd HH:mm") + " " + $said) } catch { }
}

if (-not (Test-Path -LiteralPath $reqFile)) { exit 0 }

$req = Get-Content -LiteralPath $reqFile -Raw | ConvertFrom-Json
Remove-Item -LiteralPath $reqFile -Force   # take it first, so a problem never repeats every minute
$log = Join-Path $Root "logs\update-runner.log"
New-Item -ItemType Directory -Force -Path (Split-Path -Parent $log) | Out-Null
Start-Transcript -LiteralPath $log -Append | Out-Null

# Who runs this, and how the server's start task is set up (v0.7.47, to understand "Access is denied").
function Note-Who {
  try {
    $me = [Security.Principal.WindowsIdentity]::GetCurrent().Name
    $t = Get-ScheduledTask -TaskName "Buyee Watch server" -ErrorAction Stop
    Write-Host ("Runs as $me. Start task: user " + $t.Principal.UserId + ", logon " + $t.Principal.LogonType + ", level " + $t.Principal.RunLevel)
  } catch { Write-Host "Start task not readable: $($_.Exception.Message)" }
}
function Version-Now { (Get-Content -LiteralPath (Join-Path $Root "package.json") -Raw | ConvertFrom-Json).version }
Note-Who
$old = Version-Now
$started = (Get-Date).ToUniversalTime().ToString("o")
try {
  # A request that waited over 30 minutes (the PC was off, or this task was not set up yet) is not run.
  $age = ((Get-Date).ToUniversalTime() - [datetime]::Parse("$($req.at)").ToUniversalTime()).TotalMinutes
  if ($age -gt 30) {
    Set-UpdateStatus 'failed' ("Not done: it was asked " + [int]$age + " minutes ago, which is too long. Press the button again.") @{ action = "$($req.action)"; started = $started; from = $old; to = '' }
    exit 0
  }
  if ($req.action -eq 'install') {
    Write-Host "Install asked at $($req.at) (v$old now)"
    Set-UpdateStatus 'running' 'Starting' @{ action = 'install'; requested = "$($req.at)"; started = $started; from = $old; to = "$($req.to)"; step = 0 }
    & "$PSScriptRoot\install-update.ps1" -Unattended | Out-Null
    $code = $LASTEXITCODE
    if ($code -eq 3 -or $code -eq 1) { exit 0 }   # nothing waiting, or stopped before any change (status says why)
    $new = Version-Now
    if (Wait-Version $new) {
      Set-UpdateStatus 'done' "Installed v$new. The server is up." @{ to = $new }
    } else {
      $st = Get-Content -LiteralPath (Join-Path $data "update-status.json") -Raw | ConvertFrom-Json
      Set-UpdateStatus 'running' "v$new did not answer, so going back to v$old" @{ step = 4 }
      $ok = Go-Back $st.snapshot "v$new did not answer"
      if ($ok) { Set-UpdateStatus 'rolled-back' "v$new did not start, so the server went back to v$old by itself. Nothing was lost. Tell Claude." }
      else { Set-UpdateStatus 'failed' "v$new did not start and going back did not work either. The watchdog keeps trying; tell Claude." }
    }
  } elseif ($req.action -eq 'public-links') {
    Set-UpdateStatus 'running' 'Putting the public paths online' @{ action = 'public-links'; requested = "$($req.at)"; started = $started; from = $old; to = $old; step = 1 }
    & "$PSScriptRoot\public-links.ps1" -NoPrompt | Out-Null
    if ($LASTEXITCODE -eq 0 -or $LASTEXITCODE -eq $null) { Set-UpdateStatus 'done' 'Public paths are online (/alerts, /ext and /home).' }
    else { Set-UpdateStatus 'failed' "public-links stopped (code $LASTEXITCODE). Tailscale may ask to allow Funnel; tell Claude." }
  } elseif ($req.action -eq 'rollback') {
    $snap = Get-Snapshots (Get-SnapSettings).folder | Where-Object { $_.Name -like "*_before-$old" } | Select-Object -First 1
    if (-not $snap) { Set-UpdateStatus 'failed' "No snapshot from before v$old was found, so nothing was changed." @{ action = 'rollback'; started = $started; from = $old; to = '' }; exit 0 }
    Set-UpdateStatus 'running' "Going back to before v$old" @{ action = 'rollback'; requested = "$($req.at)"; started = $started; from = $old; to = ''; step = 1; snapshot = $snap.Name }
    $ok = Go-Back $snap.Name 'asked from the console'
    $now = Version-Now
    if ($ok) { Set-UpdateStatus 'done' "Back to v$now. The server is up." @{ to = $now } }
    else { Set-UpdateStatus 'failed' "Went back to v$now but the server is not answering yet. The watchdog keeps trying; tell Claude." @{ to = $now } }
  }
} catch {
  Set-UpdateStatus 'failed' ("Stopped: " + $_.Exception.Message)
} finally {
  Stop-Transcript | Out-Null
}
