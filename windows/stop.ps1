# Stops the watch server (PocketBase + Node-RED). Data is kept.
# Run:  powershell -ExecutionPolicy Bypass -File D:\buyee-watch\windows\stop.ps1
#
# Finds them two ways: by the ports they listen on (8090, 1880) and by their path.
# The ports matter: the always-on task starts the server "before sign-in", in another
# Windows session, and from your window Windows hides those processes' paths.
$ports = 8090, 1880
$ids = @()
foreach ($port in $ports) {
  $ids += Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess
}
foreach ($name in "pocketbase.exe", "node.exe") {
  $ids += Get-CimInstance Win32_Process -Filter "Name='$name'" |
    Where-Object { $_.CommandLine -like "*buyee-watch*" -or $_.ExecutablePath -like "*buyee-watch*" } |
    Select-Object -ExpandProperty ProcessId
}
foreach ($id in ($ids | Where-Object { $_ -gt 0 } | Sort-Object -Unique)) {
  try {
    $p = Get-Process -Id $id -ErrorAction Stop
    Stop-Process -Id $id -Force -ErrorAction Stop
    Write-Host "Stopped $($p.ProcessName) ($id)"
  } catch {
    Write-Host "Could not stop process $($id): $($_.Exception.Message)" -ForegroundColor Yellow
  }
}

# Wait until both ports are free (up to 15 s), so start.ps1 does not hit "port in use".
$busy = $null
for ($i = 0; $i -lt 15; $i++) {
  $busy = foreach ($port in $ports) { Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue }
  if (-not $busy) { break }
  Start-Sleep -Seconds 1
}
if ($busy) {
  Write-Host ("Still in use: port " + (($busy.LocalPort | Sort-Object -Unique) -join ', ') + ". Restart Windows, or ask Claude.") -ForegroundColor Red
}
