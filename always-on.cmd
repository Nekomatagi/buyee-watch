@echo off
rem Makes this PC a 24/7 server: no sleep, starts with Windows, watchdog, quiet update hours. Asks for admin.
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0windows\always-on.ps1"
echo.
pause
