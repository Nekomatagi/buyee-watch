# Runs every 5 minutes (task "Buyee Watch watchdog", made by always-on.cmd).
# If PocketBase or Node-RED stops answering, it restarts the server.
# It writes a line in logs\watchdog.txt only when it acts.
$ErrorActionPreference = "Stop"
. "$PSScriptRoot\common.ps1"
$log = Join-Path $Logs "watchdog.txt"

function Note([string]$text) {
  New-Item -ItemType Directory -Force -Path $Logs | Out-Null
  Add-Content -LiteralPath $log -Encoding UTF8 -Value ((Stamp "yyyy-MM-dd HH:mm:ss") + "  " + $text)
}
function Alive([string]$url) {
  try { Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 10 | Out-Null; return $true }
  catch { return [bool]$_.Exception.Response }   # any HTTP answer means it is running
}
function Check { [pscustomobject]@{ pb = (Alive "http://127.0.0.1:8090/api/health"); nr = (Alive "http://127.0.0.1:1880/") } }

# Right after Windows starts, the start task is still starting the server: leave it alone.
$up = (Get-Date) - (Get-CimInstance Win32_OperatingSystem).LastBootUpTime
if ($up.TotalMinutes -lt 5) { exit 0 }

# An install from the console is restarting the server (v0.7.45): leave it alone.
try {
  $u = Get-Content -LiteralPath (Join-Path $Root "data\update-status.json") -Raw -ErrorAction Stop | ConvertFrom-Json
  if ($u.state -eq 'running' -and ((Get-Date).ToUniversalTime() - [datetime]::Parse($u.at).ToUniversalTime()).TotalMinutes -lt 15) { exit 0 }
} catch { }

$s = Check
if ($s.pb -and $s.nr) { exit 0 }
Start-Sleep -Seconds 30
$s = Check
if ($s.pb -and $s.nr) { exit 0 }

$down = @()
if (-not $s.pb) { $down += "PocketBase" }
if (-not $s.nr) { $down += "Node-RED" }
Note ("Not answering: " + ($down -join " + ") + ". Restarting the server.")
try {
  & "$PSScriptRoot\stop.ps1" | Out-Null
  Start-Sleep -Seconds 3
  & "$PSScriptRoot\start.ps1" | Out-Null
  Start-Sleep -Seconds 30
  $s = Check
  if ($s.pb -and $s.nr) { Note "Back up." }
  else { Note "Still not answering (PocketBase=$($s.pb), Node-RED=$($s.nr)). Trying again in 5 minutes." }
} catch {
  Note ("Restart failed: " + $_.Exception.Message)
}

# Keep the newest 1000 lines.
$lines = @(Get-Content -LiteralPath $log -Encoding UTF8)
if ($lines.Count -gt 1000) { Set-Content -LiteralPath $log -Encoding UTF8 -Value $lines[-1000..-1] }
