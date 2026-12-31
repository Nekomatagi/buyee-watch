# Restarts the watch server (reads .env and the code again). Run: double-click restart-server.cmd
#
# The always-on task starts the server "before sign-in", in its own Windows session. A normal
# window may not stop it ("Access is denied"), so this asks for admin (one Yes on the Windows
# prompt), stops the server, and starts it again through the same task, so it keeps running
# before sign-in.
param([switch]$Elevated, [switch]$NoWait)
$ErrorActionPreference = "Stop"
. "$PSScriptRoot\common.ps1"
$TaskServer = "Buyee Watch server"
$ports = 8090, 1880

$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) {
  try {
    Start-Process powershell -Verb RunAs -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$PSCommandPath`" -Elevated"
    Write-Host "Continuing in the admin window."
  } catch {
    Write-Host "Admin was not given, so the server was not restarted." -ForegroundColor Yellow
  }
  exit
}

function Listening { foreach ($port in $ports) { Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue } }
function Health {
  foreach ($u in "http://127.0.0.1:8090/api/health", "http://127.0.0.1:1880/") {
    try { Invoke-WebRequest -Uri $u -UseBasicParsing -TimeoutSec 5 | Out-Null }
    catch { if (-not $_.Exception.Response) { return $false } }
  }
  return $true
}

try {
  # 1. Stop: whatever holds the server's ports, plus anything left running from D:\buyee-watch.
  Write-Host "Stopping the server..."
  & "$PSScriptRoot\stop.ps1" | Out-Null
  foreach ($c in @(Listening)) {
    & taskkill.exe /F /PID $c.OwningProcess | Out-Null
    Write-Host "  Stopped process $($c.OwningProcess) (port $($c.LocalPort))"
  }
  for ($i = 0; $i -lt 15 -and @(Listening).Count; $i++) { Start-Sleep -Seconds 1 }
  if (@(Listening).Count) { throw "The ports are still in use. Restart Windows instead." }

  # 2. Start: through the always-on task if there is one, so it runs before sign-in again.
  # From the console's Install button the update task (SYSTEM) asks. On 5 Dec Windows answered
  # "Access is denied" to SYSTEM for that task, so (v0.7.48) it then makes its own copy of the start
  # task for the same Windows user and runs that, and last it starts the server itself (as the
  # watchdog does). Each way gets 40 seconds to answer.
  Write-Host "Starting the server..."
  $up = $false
  function Try-Way([string]$name, [scriptblock]$do) {
    try { & $do | Out-Null; Write-Host "  Started by: $name" }
    catch { Write-Host "  $name did not work: $($_.Exception.Message)" -ForegroundColor Yellow; return $false }
    for ($i = 0; $i -lt 8; $i++) { Start-Sleep -Seconds 5; if (Health) { return $true } }
    Write-Host "  $name did not answer within 40 s." -ForegroundColor Yellow
    return $false
  }
  $task = Get-ScheduledTask -TaskName $TaskServer -ErrorAction SilentlyContinue
  if ($task) {
    $up = Try-Way 'the start task' { Start-ScheduledTask -TaskName $TaskServer -ErrorAction Stop }
    if (-not $up -and $task.Principal.UserId) {
      $up = Try-Way 'a copy of the start task' {
        $helper = "Buyee Watch start (update)"
        $pr = New-ScheduledTaskPrincipal -UserId $task.Principal.UserId -LogonType $task.Principal.LogonType -RunLevel Limited
        $set = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Seconds 0)
        Register-ScheduledTask -TaskName $helper -Action $task.Actions -Principal $pr -Settings $set -Force -ErrorAction Stop | Out-Null
        Start-ScheduledTask -TaskName $helper -ErrorAction Stop
      }
    }
  }
  if (-not $up) {
    $up = Try-Way 'starting it directly' { & "$PSScriptRoot\start.ps1" | Out-Null }
  }

  # 3. Check.
  for ($i = 0; $i -lt 4 -and -not $up; $i++) { Start-Sleep -Seconds 5; $up = Health }
  if ($up) { Write-Host "The server is up again." -ForegroundColor Green }
  else { Write-Host "Not answering yet. Wait a minute; if it still is not up, send Claude a screenshot." -ForegroundColor Yellow }
} catch {
  Write-Host ("Stopped: " + $_.Exception.Message) -ForegroundColor Red
  $up = $false
}
# From the console's Install button (v0.7.45): no window to close; tell the caller if it is up.
if ($NoWait) { if ($up) { exit 0 } else { exit 2 } }
Write-Host ""
Read-Host "Press Enter to close" | Out-Null
