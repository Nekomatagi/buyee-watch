# Starts PocketBase, Ollama and Node-RED in the background. Safe to run again: it only starts what is missing.
# Also run by the start task and the watchdog (always-on.cmd), maybe before anyone signs in.
# Run:  powershell -ExecutionPolicy Bypass -File D:\buyee-watch\windows\start.ps1
$ErrorActionPreference = "Stop"
. "$PSScriptRoot\common.ps1"
Load-Env
New-Item -ItemType Directory -Force -Path $Logs, $PbData | Out-Null
Keep-OldLogs
$migrations = Join-Path $Root "pocketbase\pb_migrations"

function Running($name) { [bool](Get-CimInstance Win32_Process -Filter "Name='$name'" -ErrorAction SilentlyContinue | Where-Object { $_.CommandLine -like "*buyee-watch*" -or $_.ExecutablePath -like "*buyee-watch*" }) }

# PocketBase: create/update the admin login, then serve.
if (-not (Running "pocketbase.exe")) {
  & $PbExe superuser upsert $env:PB_ADMIN_EMAIL $env:PB_ADMIN_PASSWORD "--dir=$PbData" "--migrationsDir=$migrations" | Out-Null
  Start-Process -FilePath $PbExe -WindowStyle Hidden `
    -ArgumentList "serve", "--http=127.0.0.1:8090", "--dir=$PbData", "--migrationsDir=$migrations" `
    -RedirectStandardOutput (Join-Path $Logs "pocketbase.log") -RedirectStandardError (Join-Path $Logs "pocketbase-error.log")
  Write-Host "PocketBase started: http://127.0.0.1:8090/_/"
} else { Write-Host "PocketBase already running." }

# Ollama (local AI for summaries): start it if it isn't running. Optional: the server works without it.
try {
  if (-not (Get-Process -Name "ollama*" -ErrorAction SilentlyContinue)) {
    $ollama = (Get-Command "ollama" -ErrorAction SilentlyContinue).Source
    if (-not $ollama -and $env:LOCALAPPDATA) {
      $p = Join-Path $env:LOCALAPPDATA "Programs\Ollama\ollama.exe"
      if (Test-Path -LiteralPath $p) { $ollama = $p }
    }
    if ($ollama) { Start-Process -FilePath $ollama -ArgumentList "serve" -WindowStyle Hidden; Write-Host "Ollama started." }
    else { Write-Host "Ollama not found: AI summaries wait until it runs." -ForegroundColor Yellow }
  }
} catch { Write-Host "Ollama did not start: $($_.Exception.Message)" -ForegroundColor Yellow }

# Node-RED: the flows (collector + alerts).
Start-Sleep -Seconds 3
if (-not (Running "node.exe")) {
  $node = (Get-Command "node" -ErrorAction SilentlyContinue).Source
  if (-not $node) { $node = Join-Path $env:ProgramFiles "nodejs\node.exe" }
  Start-Process -FilePath $node -WindowStyle Hidden `
    -ArgumentList "`"$NrJs`"", "--userDir", "`"$NrUserDir`"", "--port", "1880" `
    -RedirectStandardOutput (Join-Path $Logs "node-red.log") -RedirectStandardError (Join-Path $Logs "node-red-error.log")
  Write-Host "Node-RED started: http://127.0.0.1:1880"
} else { Write-Host "Node-RED already running." }

Write-Host "Logs are in $Logs" -ForegroundColor Green
