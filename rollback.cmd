@echo off
rem Puts the server back to an earlier snapshot. Lists them and asks which one.
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0windows\rollback.ps1"
echo.
pause
