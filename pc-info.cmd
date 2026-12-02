@echo off
rem Saves a short summary of this PC (hardware, sleep settings, recent restarts) to logs\pc-info.txt
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0windows\pc-info.ps1"
echo.
pause
