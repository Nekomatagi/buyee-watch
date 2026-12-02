@echo off
rem Saves a snapshot (code + database) so the server can be rolled back later.
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0windows\snapshot.ps1"
echo.
pause
