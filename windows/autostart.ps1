# Makes the watch server start by itself when you sign in to Windows.
# Run once:  powershell -ExecutionPolicy Bypass -File D:\buyee-watch\windows\autostart.ps1
# Remove later:  Unregister-ScheduledTask -TaskName "Buyee Watch server" -Confirm:$false
$start = Join-Path $PSScriptRoot "start.ps1"
$action = New-ScheduledTaskAction -Execute "powershell.exe" -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$start`""
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$trigger.Delay = "PT1M"   # wait 1 minute after sign-in
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Seconds 0)
Register-ScheduledTask -TaskName "Buyee Watch server" -Action $action -Trigger $trigger -Settings $settings -Force | Out-Null
Write-Host "Done: the watch server starts 1 minute after you sign in to Windows." -ForegroundColor Green
