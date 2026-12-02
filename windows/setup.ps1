# One-time setup for running the watch server on Windows (no Docker).
# Run in PowerShell:  powershell -ExecutionPolicy Bypass -File D:\buyee-watch\windows\setup.ps1
$ErrorActionPreference = "Stop"
. "$PSScriptRoot\common.ps1"

function Have($cmd) { [bool](Get-Command $cmd -ErrorAction SilentlyContinue) }

Write-Host "1/4 Node.js" -ForegroundColor Cyan
if (-not (Have node)) {
  Write-Host "Installing Node.js LTS with winget..."
  winget install --id OpenJS.NodeJS.LTS -e --accept-source-agreements --accept-package-agreements
  Write-Host "Node.js installed. Close this window, open a NEW PowerShell, and run setup.ps1 again." -ForegroundColor Yellow
  exit 0
}
Write-Host ("Node.js " + (node --version))

Write-Host "2/4 PocketBase $PbVersion" -ForegroundColor Cyan
if (-not (Test-Path $PbExe)) {
  New-Item -ItemType Directory -Force -Path $PbDir | Out-Null
  $zip = Join-Path $env:TEMP "pocketbase.zip"
  $url = "https://ganigeorgiev.com/meta/pocketbase/pocketbase/download/v$PbVersion/pocketbase_${PbVersion}_windows_amd64.zip"
  Invoke-WebRequest -Uri $url -OutFile $zip -UseBasicParsing
  Expand-Archive -Path $zip -DestinationPath $PbDir -Force
  Remove-Item $zip
}
Write-Host "PocketBase ready: $PbExe"

Write-Host "3/4 Node-RED" -ForegroundColor Cyan
if (-not (Test-Path $NrJs)) {
  New-Item -ItemType Directory -Force -Path $NrApp | Out-Null
  npm install --prefix "$NrApp" --no-audit --no-fund node-red@5
}
Write-Host "Node-RED ready."

Write-Host "4/4 Ollama + summary model" -ForegroundColor Cyan
if (-not (Have ollama)) {
  Write-Host "Installing Ollama with winget..."
  winget install --id Ollama.Ollama -e --accept-source-agreements --accept-package-agreements
  Write-Host "Ollama installed. Close this window, open a NEW PowerShell, and run setup.ps1 again." -ForegroundColor Yellow
  exit 0
}
Load-Env
$model = if ($env:OLLAMA_MODEL) { $env:OLLAMA_MODEL } else { "qwen2.5:1.5b" }
ollama pull $model

New-Item -ItemType Directory -Force -Path $Logs | Out-Null
Write-Host ""
Write-Host "Setup done. Next:  powershell -ExecutionPolicy Bypass -File $PSScriptRoot\start.ps1" -ForegroundColor Green
