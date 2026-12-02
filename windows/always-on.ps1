# Makes this PC a 24/7 server for Buyee Watch. Asks for admin.
# What it changes (each one is saved first, so always-on-undo.cmd can put it back):
#   1. Power: the power button and sleep key only turn off the screen; Sleep is hidden from the Start menu;
#      sleep, hibernate and disk sleep stay "never".
#   2. The server starts when Windows starts, even before anyone signs in (task "Buyee Watch server").
#   3. A watchdog checks the server every 5 minutes and restarts it if needed (task "Buyee Watch watchdog").
#   4. Windows Update restarts only between 01:00 and 07:00 (active hours 07:00 to 01:00).
# Run: double-click always-on.cmd    Undo: double-click always-on-undo.cmd
param([switch]$Undo, [string]$User = "")
$ErrorActionPreference = "Stop"
. "$PSScriptRoot\common.ps1"
if (-not $User) { $User = "$env:USERDOMAIN\$env:USERNAME" }

$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) {
  $a = "-NoProfile -ExecutionPolicy Bypass -File `"$PSCommandPath`" -User `"$User`""
  if ($Undo) { $a += " -Undo" }
  try { Start-Process powershell -Verb RunAs -ArgumentList $a; Write-Host "Continuing in the admin window." }
  catch { Write-Host "Admin was not given, so nothing was changed." -ForegroundColor Yellow }
  exit
}

# From here on, any error is shown and the window waits, instead of closing.
trap { Write-Host ""; Write-Host "Stopped: $($_.Exception.Message)" -ForegroundColor Red; Write-Host "Nothing after this step was changed. Send Claude a screenshot."; try { Stop-Transcript | Out-Null } catch { }; Read-Host "Press Enter to close" | Out-Null; exit 1 }
# A copy of everything this window shows, so it can be checked later: logs\always-on.txt
try { Start-Transcript -LiteralPath (Join-Path $Logs "always-on.txt") -Force | Out-Null } catch { }

Load-Env
$data = if ($env:DATA_DIR) { $env:DATA_DIR } else { Join-Path $Root "data" }
$undoFile = Join-Path $data "always-on-undo.json"
$undoTask = Join-Path $data "always-on-undo-task.xml"
$TaskServer = "Buyee Watch server"
$TaskDog = "Buyee Watch watchdog"
$Power = @(
  @{ sub = "SUB_BUTTONS"; set = "PBUTTONACTION"; value = 4; what = "Power button: turn off the screen" },
  @{ sub = "SUB_BUTTONS"; set = "SBUTTONACTION"; value = 4; what = "Sleep key: turn off the screen" },
  @{ sub = "SUB_SLEEP"; set = "STANDBYIDLE"; value = 0; what = "Sleep: never" },
  @{ sub = "SUB_SLEEP"; set = "HIBERNATEIDLE"; value = 0; what = "Hibernate: never" },
  @{ sub = "SUB_DISK"; set = "DISKIDLE"; value = 0; what = "Disk sleep: never" }
)
$FlyoutKey = "HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Explorer\FlyoutMenuSettings"
$WuKey = "HKLM:\SOFTWARE\Microsoft\WindowsUpdate\UX\Settings"
$Reg = @(
  @{ key = $FlyoutKey; name = "ShowSleepOption"; value = 0 },
  @{ key = $WuKey; name = "ActiveHoursStart"; value = 7 },
  @{ key = $WuKey; name = "ActiveHoursEnd"; value = 1 },
  @{ key = $WuKey; name = "SmartActiveHoursState"; value = 0 }
)

function Get-PowerValue($sub, $set) {
  $out = (cmd /c "powercfg /query SCHEME_CURRENT $sub $set 2>nul") -join "`n"
  $hex = @([regex]::Matches($out, '0x[0-9a-fA-F]{8}') | ForEach-Object { $_.Value })
  if ($hex.Count -lt 2) { return $null }
  @{ ac = [Convert]::ToInt32($hex[-2], 16); dc = [Convert]::ToInt32($hex[-1], 16) }   # the last two are AC and DC
}
function Set-PowerValue($sub, $set, $ac, $dc) {
  cmd /c "powercfg /setacvalueindex SCHEME_CURRENT $sub $set $ac" | Out-Null
  $ok = $LASTEXITCODE -eq 0
  cmd /c "powercfg /setdcvalueindex SCHEME_CURRENT $sub $set $dc" | Out-Null
  $ok
}
function Get-Reg($key, $name) {
  try { (Get-ItemProperty -LiteralPath $key -Name $name -ErrorAction Stop).$name } catch { $null }
}
function Set-Reg($key, $name, $value) {
  if (-not (Test-Path -LiteralPath $key)) { New-Item -Path $key -Force | Out-Null }
  New-ItemProperty -LiteralPath $key -Name $name -Value $value -PropertyType DWord -Force | Out-Null
}
# "Before sign-in" mode (S4U) needs no password. Some Windows accounts refuse it: then the task
# starts at sign-in only, and the window says so.
function Register-Task($name, $action, $triggers, $settings) {
  try {
    $pr = New-ScheduledTaskPrincipal -UserId $User -LogonType S4U -RunLevel Limited
    Register-ScheduledTask -TaskName $name -Action $action -Trigger $triggers -Principal $pr -Settings $settings -Force -ErrorAction Stop | Out-Null
    return $true
  } catch {
    $pr = New-ScheduledTaskPrincipal -UserId $User -LogonType Interactive -RunLevel Limited
    Register-ScheduledTask -TaskName $name -Action $action -Trigger $triggers -Principal $pr -Settings $settings -Force | Out-Null
    Write-Host "  Windows refused 'before sign-in' for this account, so it runs after sign-in only." -ForegroundColor Yellow
    return $false
  }
}
function Done { Write-Host ""; try { Stop-Transcript | Out-Null } catch { }; Read-Host "Press Enter to close" | Out-Null; exit }

# ---------------- Undo ----------------
if ($Undo) {
  Write-Host "Buyee Watch: putting the PC settings back" -ForegroundColor Cyan
  if (-not (Test-Path -LiteralPath $undoFile)) { Write-Host "Nothing to undo: always-on.cmd has not been run."; Done }
  $u = Get-Content -LiteralPath $undoFile -Raw | ConvertFrom-Json
  foreach ($p in $u.power.PSObject.Properties) {
    $sub, $set = $p.Name.Split('|')
    Set-PowerValue $sub $set $p.Value.ac $p.Value.dc | Out-Null
  }
  cmd /c "powercfg /setactive SCHEME_CURRENT" | Out-Null
  Write-Host "  Power settings: back"
  foreach ($r in $u.reg) {
    if ($null -eq $r.old) { Remove-ItemProperty -LiteralPath $r.key -Name $r.name -ErrorAction SilentlyContinue }
    else { Set-Reg $r.key $r.name ([int]$r.old) }
  }
  Write-Host "  Start menu Sleep and Windows Update hours: back"
  Unregister-ScheduledTask -TaskName $TaskDog -Confirm:$false -ErrorAction SilentlyContinue
  Unregister-ScheduledTask -TaskName $TaskServer -Confirm:$false -ErrorAction SilentlyContinue
  if ($u.hadTask -and (Test-Path -LiteralPath $undoTask)) {
    Register-ScheduledTask -TaskName $TaskServer -Xml (Get-Content -LiteralPath $undoTask -Raw) | Out-Null
    Write-Host "  Start task: back to start at sign-in"
  } else { Write-Host "  Start task and watchdog: removed" }
  Move-Item -LiteralPath $undoFile -Destination ($undoFile -replace '\.json$', ("-used-" + (Stamp "yyyyMMdd-HHmmss") + ".json"))
  Write-Host "Done. Everything is as it was before always-on.cmd." -ForegroundColor Green
  Done
}

# ---------------- Always on ----------------
Write-Host "Buyee Watch: making this PC a 24/7 server" -ForegroundColor Cyan
Write-Host "1/5 Snapshot first, so everything can be rolled back"
& "$PSScriptRoot\snapshot.ps1" -Label "before-always-on" -NoPrompt

# Save the current settings once (running this again must not overwrite the originals).
if (-not (Test-Path -LiteralPath $undoFile)) {
  $u = [ordered]@{ made = (Stamp "yyyy-MM-dd HH:mm:ss"); user = $User; power = [ordered]@{}; reg = @(); hadTask = $false }
  foreach ($p in $Power) { $v = Get-PowerValue $p.sub $p.set; if ($v) { $u.power["$($p.sub)|$($p.set)"] = $v } }
  $u.reg = @($Reg | ForEach-Object { [ordered]@{ key = $_.key; name = $_.name; old = (Get-Reg $_.key $_.name) } })
  if (Get-ScheduledTask -TaskName $TaskServer -ErrorAction SilentlyContinue) {
    $u.hadTask = $true
    Export-ScheduledTask -TaskName $TaskServer | Set-Content -LiteralPath $undoTask -Encoding Unicode
  }
  New-Item -ItemType Directory -Force -Path $data | Out-Null
  $u | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath $undoFile -Encoding UTF8
}

Write-Host "2/5 Power"
foreach ($p in $Power) {
  if (Set-PowerValue $p.sub $p.set $p.value $p.value) { Write-Host "  $($p.what)" }
  else { Write-Host "  Could not set: $($p.what)" -ForegroundColor Yellow }
}
cmd /c "powercfg /setactive SCHEME_CURRENT" | Out-Null
Set-Reg $FlyoutKey "ShowSleepOption" 0
Write-Host "  Sleep hidden from the Start menu"

Write-Host "3/5 Start with Windows, even before sign-in"
$start = Join-Path $PSScriptRoot "start.ps1"
$action = New-ScheduledTaskAction -Execute "powershell.exe" -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$start`""
$atBoot = New-ScheduledTaskTrigger -AtStartup
$atBoot.Delay = "PT1M"
$atSignIn = New-ScheduledTaskTrigger -AtLogOn -User $User
$atSignIn.Delay = "PT1M"
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Seconds 0)
Register-Task $TaskServer $action @($atBoot, $atSignIn) $settings | Out-Null
Write-Host "  Task `"$TaskServer`": 1 minute after Windows starts (and after sign-in, harmless)"

Write-Host "4/5 Watchdog every 5 minutes"
$dog = Join-Path $PSScriptRoot "watchdog.ps1"
$dAction = New-ScheduledTaskAction -Execute "powershell.exe" -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$dog`""
$dTrigger = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(2) -RepetitionInterval (New-TimeSpan -Minutes 5)
$dSettings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 10)
Register-Task $TaskDog $dAction @($dTrigger) $dSettings | Out-Null
Write-Host "  Task `"$TaskDog`": restarts the server if it stops answering (logs\watchdog.txt)"

Write-Host "5/5 Windows Update"
foreach ($r in $Reg | Where-Object { $_.key -eq $WuKey }) { Set-Reg $r.key $r.name $r.value }
Write-Host "  Restarts only between 01:00 and 07:00 (active hours 07:00 to 01:00)"

Write-Host ""
Write-Host "Done. This PC is now a 24/7 server. Undo: always-on-undo.cmd" -ForegroundColor Green
Write-Host "Last step is yours, in the BIOS: AC BACK = Always On, SVM Mode = Enabled."
Done
