# One time, at home: lets the console's Install button install updates (v0.7.45).
# Adds the Windows task "Buyee Watch update". It runs every minute as SYSTEM (no window, no password)
# and does nothing unless the console asked for an install or a rollback. Needs admin once.
# Run: double-click remote-update.cmd       Remove: remote-update.cmd undo
param([switch]$Undo)
$ErrorActionPreference = "Stop"
. "$PSScriptRoot\common.ps1"
$Task = "Buyee Watch update"

$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) {
  $a = "-NoProfile -ExecutionPolicy Bypass -File `"$PSCommandPath`""
  if ($Undo) { $a += " -Undo" }
  try { Start-Process powershell -Verb RunAs -ArgumentList $a; Write-Host "Continuing in the admin window." }
  catch { Write-Host "Admin was not given, so nothing was changed." -ForegroundColor Yellow }
  exit
}

try {
  if ($Undo) {
    Unregister-ScheduledTask -TaskName $Task -Confirm:$false -ErrorAction SilentlyContinue
    Write-Host "Removed. The console's Install button no longer works; install-update.cmd still does." -ForegroundColor Green
  } else {
    $runner = Join-Path $PSScriptRoot "update-runner.ps1"
    $action = New-ScheduledTaskAction -Execute "powershell.exe" -Argument "-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$runner`""
    $every = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 1)
    $boot = New-ScheduledTaskTrigger -AtStartup
    $pr = New-ScheduledTaskPrincipal -UserId "SYSTEM" -LogonType ServiceAccount -RunLevel Highest
    $set = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 30)
    Register-ScheduledTask -TaskName $Task -Action $action -Trigger @($every, $boot) -Principal $pr -Settings $set -Force | Out-Null
    Start-ScheduledTask -TaskName $Task
    Write-Host ""
    Write-Host "  Ready. Updates can now be installed from the console (also on your phone)." -ForegroundColor Green
    Write-Host "  Console: Server health > Updates. It says 'Install from the phone: ready' within a minute."
    Write-Host "  install-update.cmd still works as before."
  }
} catch {
  Write-Host ("Stopped: " + $_.Exception.Message) -ForegroundColor Red
}
Write-Host ""
Read-Host "Press Enter to close" | Out-Null
