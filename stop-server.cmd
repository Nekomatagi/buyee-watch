@echo off
rem Stops the watch server (PocketBase + Node-RED). Data is kept.
rem With always-on set up, the watchdog starts it again within 5 minutes.
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0windows\stop.ps1"
echo.
pause
